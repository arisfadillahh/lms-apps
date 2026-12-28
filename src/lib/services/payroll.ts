import 'server-only';
import { payrollWorkPeriod } from '@/lib/payroll/workPeriod';
import * as dao from '@/lib/dao/payrollDao';
import { getSupabaseAdmin } from '@/lib/supabaseServer';
import { buildPayrollActivities, type AttendanceSource, type SessionSource, type ClassSource, type EnrollmentSource, type LeaveSource, type TrialSource, type AssessmentSource } from '@/lib/payroll/sources';
import { calculatePeriod, createPeriod, currentPeriod, effective, inPeriod, isActivityFeeCoveredBySalary, PayrollError, wibDate, resolveTeachingMode, type Activity, type PeriodRecord, type PeriodDocument } from '@/lib/payroll/model';
import { approvedRequestActivities, type ActivityRequest } from '@/lib/payroll/activityRequests';
import { attendanceAdmins } from './payrollNotifications';
import { calculateSynchronizedPeriod } from '@/lib/payroll/synchronizedPeriod';
import { usesLegacyPayrollArchive } from '@/lib/payroll/legacyImport';
import { canonicalMeetingCandidates, meetingFromActivity } from '@/lib/payroll/attendanceDetails';
import { STUDENT_ATTENDANCE_FROM } from '@/lib/payroll/attendancePolicy';

function attendanceFrom(period: PeriodDocument): string {
  return period.id >= '2026-11' ? period.starts_at : period.class_attendance_from ?? STUDENT_ATTENDANCE_FROM;
}

export async function calculatePayroll(record: PeriodRecord, now = new Date(), actor: string | null = null): Promise<PeriodRecord> {
  requireDraft(record);
  const next = await computePayroll(record.document, now, actor);
  return dao.commitPayrollPeriod(record, next, actor, 'CALCULATE');
}

export async function refreshCurrentPayrollAfterChange(effectiveFrom: string, now = new Date()): Promise<void> {
  const today = wibDate(now);
  if (effectiveFrom > today) return;
  try {
    const { settings, people } = await dao.getPayrollConfig();
    if (!settings.active_from || settings.active_from > today || !people.some(person => person.active)) return;
    const { year, month } = currentPeriod(now);
    const record = await dao.ensurePayrollPeriod(year, month);
    if (record.document.status === 'DRAFT') await calculatePayroll(record, now);
  } catch (error) {
    // The source change is already committed. The daily run can recover the draft.
    console.error('[Payroll] Pembaruan rekap setelah perubahan sumber gagal:', error);
  }
}

export async function refreshPayrollAfterSubstituteChange(sessionId: string, now = new Date()): Promise<void> {
  try {
    const { getSessionById } = await import('@/lib/dao/sessionsDao');
    const session = await getSessionById(sessionId);
    if (session && Date.parse(session.date_time) <= now.getTime()) {
      await refreshCurrentPayrollAfterChange(wibDate(session.date_time), now);
    }
  } catch (error) {
    console.error('[Payroll] Pemeriksaan sesi setelah perubahan izin gagal:', error);
  }
}

export async function computePayroll(document: PeriodDocument, now: Date, actor: string | null, review?: ActivityRequest): Promise<PeriodDocument> {
  const config = await dao.getPayrollConfig();
  if (usesLegacyPayrollArchive(document)) {
    const meeting_catalog = await payrollMeetingCandidates(document, now);
    return calculateSynchronizedPeriod({ period: { ...document, meeting_catalog }, ...config, activities: [], now, includeRecurring: false });
  }
  if (!config.settings.active_from) throw new PayrollError('Atur tanggal mulai pencatatan gaji terlebih dahulu.');
  if (config.people.filter(p => p.active).length === 0) throw new PayrollError('Tambahkan coach/staf dan kontraknya terlebih dahulu.');
  const period = {
    ...document,
    class_attendance_from: attendanceFrom(document),
    meeting_catalog: [],
  };
  const built = await payrollSourceActivities(period, now);
  if (review) {
    built.activities = built.activities.filter(a => a.key !== `request:${review.id}`);
    built.activities.push(...approvedRequestActivities([review]));
  }
  const active = built.activities.filter(a => wibDate(a.date) >= config.settings.active_from!);
  for (const a of active) {
    const override = document.overrides[a.key];
    const profile = override?.profile_id ? config.people.find(p => p.id === override.profile_id) : config.people.find(p => p.user_id === a.user_id);
    const term = profile && effective(config.terms.filter(t => t.profile_id === profile.id), wibDate(a.date));
    if (term?.contract === 'FULLTIME' && !term.working_days?.length && a.fee_eligible!==false && a.details?.includes('Mode belum ditetapkan admin') && !override?.mode && override?.amount === undefined && !override?.excluded && !a.cancelled) built.warnings.push(`Pilih mode fulltime/mitra untuk ${a.label} (${wibDate(a.date)}) atau beri override beralasan.`);
  }
  const next = calculatePeriod({ period, people: config.people, terms: config.terms, cards: config.cards, activities: active, sourceWarnings: built.warnings, now });
  const eligiblePics = await attendanceAdmins();
  if (!eligiblePics.some(a => a.id === next.pic_id)) next.pic_id = eligiblePics.find(a => a.id === actor)?.id ?? eligiblePics[0]?.id ?? null;
  return next;
}

async function payrollSourceActivities(period: PeriodDocument, now: Date) {
  const [sessions, trials, assessments, requests] = await Promise.all([
    dao.payrollRows('sessions', 'id,class_id,date_time,status,substitute_coach_id,payroll_mode', { gte: ['date_time', period.starts_at], lt: ['date_time', period.ends_at] }),
    dao.payrollRows('trial_class_submissions', 'id,student_name,phone,trial_mode,status,coach_id,scheduled_at,duration_minutes'),
    dao.payrollRows('trial_assessments', 'id,trial_id,coach_id,status,submitted_at,invoice_id,payment_confirmed_at,coder_id'),
    dao.payrollRows('payroll_activity_requests', '*', { gte: ['activity_at', period.starts_at], lt: ['activity_at', period.ends_at] }),
  ]);
  const classIds = [...new Set(sessions.map(s => s.class_id as string))];
  const invoiceIds = [...new Set(assessments.map(a => a.invoice_id as string).filter(Boolean))];
  const [classes, enrollments, leaves, invoices, attendance, classMotorTransport] = await Promise.all([
    dao.payrollRows('classes', 'id,name,type,coach_id,delivery_mode,payroll_mode', { in: ['id', classIds] }),
    dao.payrollRows('enrollments', 'id,class_id,coder_id,enrolled_at,ended_at,status,users!inner(is_active)', { in: ['class_id', classIds] }),
    dao.payrollRows('coach_leave_requests', 'id,session_id,status,substitute_coach_id', { in: ['session_id', sessions.map(s => s.id as string)] }),
    dao.payrollRows('invoices', 'id,status', { in: ['id', invoiceIds] }),
    dao.payrollRows('attendance', 'session_id,coder_id,status', { in: ['session_id', sessions.map(s=>s.id as string)] }),
    dao.getClassMotorTransportRules(classIds),
  ]);
  const built = buildPayrollActivities({ period, sessions: sessions as unknown as SessionSource[], classes: classes as unknown as ClassSource[], enrollments: enrollments as unknown as EnrollmentSource[], leaves: leaves as unknown as LeaveSource[], trials: trials as unknown as TrialSource[], assessments: assessments as unknown as AssessmentSource[], invoices: invoices as { id: string; status: string }[], attendance:attendance as unknown as AttendanceSource[], attendanceRequiredFrom:attendanceFrom(period), classMotorTransport, now });
  return { activities: [...built.activities, ...approvedRequestActivities(requests as unknown as ActivityRequest[]).filter(a => inPeriod(a.date, period) && Date.parse(a.date) <= now.getTime())], warnings: built.warnings };
}

export async function payrollMeetingCandidates(period: PeriodDocument, now = new Date(), activities?:Activity[]) {
  const archive = usesLegacyPayrollArchive(period);
  const [built,config] = await Promise.all([
    activities ? Promise.resolve({ activities }) : payrollSourceActivities(period, now),
    dao.getPayrollConfig(),
  ]);
  const catalog = new Map((archive ? period.meeting_catalog ?? [] : []).filter(m=>m.origin!=='SOURCE' || !period.class_attendance_from || Date.parse(m.date)<Date.parse(period.class_attendance_from)).map(m => [m.key,m]));
  for (const a of built.activities.filter(a => a.kind !== 'GOAL')) catalog.set(a.key,meetingFromActivity(a));
  return canonicalMeetingCandidates([...catalog.values()].filter(m => m.kind !== 'GOAL' && inPeriod(m.date,period) && Date.parse(m.date) <= now.getTime())).map(m => {
    const override = period.overrides[m.key];
    const person = override?.profile_id ? config.people.find(p => p.id === override.profile_id) : config.people.find(p => p.user_id === m.user_id);
    const term = person && effective(config.terms.filter(t => t.profile_id === person.id),wibDate(m.date));
    const feeEligible = person && term && !isActivityFeeCoveredBySalary(person.kind, term.contract, m.kind, resolveTeachingMode(term, m, override));
    return { ...m, fee_eligible: m.fee_eligible !== false && Boolean(feeEligible) };
  });
}

export async function payrollBootstrap(year?: number, month?: number) {
  const [config, periods, coaches, classes] = await Promise.all([
    dao.getPayrollConfig(), dao.listPayrollPeriods(),
    getSupabaseAdmin().from('users').select('id,full_name,username,parent_contact_phone,is_active').eq('role', 'COACH').order('full_name'),
    getSupabaseAdmin().from('classes').select('id,name,coach_id,type,delivery_mode,payroll_mode').order('name'),
  ]);
  if (coaches.error || classes.error) throw new PayrollError('Gagal membaca profil coach/kelas.', 500);
  const periodId = year && month ? `${year}-${String(month).padStart(2, '0')}` : payrollWorkPeriod(periods);
  const selected = periods.find(p => p.id === periodId);
  const requestPeriod = selected?.document ?? createPeriod(Number(periodId.slice(0, 4)), Number(periodId.slice(5)));
  const requests = await dao.payrollRows('payroll_activity_requests', '*', { gte: ['activity_at', requestPeriod.starts_at], lt: ['activity_at', requestPeriod.ends_at] });
  return { ...config, periodId, meetingCandidates: await payrollMeetingCandidates(requestPeriod), admins: await attendanceAdmins(), requests: requests as unknown as ActivityRequest[], periods: periods.map(p => ({ id: p.id, status: p.document.status, version: p.document.version })), selected: selected ?? null, coaches: coaches.data ?? [], classes: classes.data ?? [], audit: selected ? await dao.getPayrollAudit(selected.id) : [] };
}

export function requireDraft(record: PeriodRecord) {
  if (record.document.status !== 'DRAFT') throw new PayrollError('Buka revisi beralasan untuk mengubah periode final.', 409);
  if (Object.values(record.document.deliveries).some(d => d.status === 'SENDING')) throw new PayrollError('Ada pengiriman berlangsung.', 409);
}
export function requireReason(reason: string) {
  if (reason.trim().length < 5) throw new PayrollError('Alasan minimal 5 karakter wajib diisi.');
}
export function assertComponentDate(date: string, document: PeriodDocument) {
  if (!inPeriod(date, document)) throw new PayrollError('Tanggal aktivitas harus berada dalam periode yang dipilih.');
}
export { currentPeriod };
