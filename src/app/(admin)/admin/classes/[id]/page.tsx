import type { CSSProperties, ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CalendarDays } from 'lucide-react';

import {
  attendanceDao,
  classLessonsDao,
  classesDao,
  sessionsDao,
  usersDao,
  exkulCompetenciesDao,
  reportsDao,
} from '@/lib/dao';
import type { ClassLessonRecord } from '@/lib/dao/classLessonsDao';
import { computeLessonSchedule, formatLessonTitle } from '@/lib/services/lessonScheduler';
import { resolveBlockProgress } from '@/lib/services/classBlockProgress';
import { normalizeClassMeetingUrl } from '@/lib/classMeetingUrl';
import { isValidTransferTarget } from '@/lib/services/classTransferPolicy';
import { listCompletedExtraAttendance } from '@/lib/dao/extraClassDao';
import { getClassMotorTransportRules } from '@/lib/dao/payrollDao';
import { resolveClassTransportType } from '@/lib/payroll/transport';

import EnrollCoderForm from './EnrollCoderForm';
import CoderJourneyOverride from './CoderJourneyOverride';
import EkskulCompetencyEditor from './EkskulCompetencyEditor';
import RemoveCoderButton from './RemoveCoderButton';
import SetCoderStatusButton from './SetCoderStatusButton';
import SessionsTable from './SessionsTable';
import EditCoachForm from './EditCoachForm';
import ClassPayrollMode from './ClassPayrollMode';
import ClassMotorTransport from './ClassMotorTransport';
import AttendanceRecapTable from './AttendanceRecapTable';
import ChangeClassScheduleModal from './ChangeClassScheduleModal';
import EditClassLinkModal from './EditClassLinkModal';
import ClassLifecycleControl from './ClassLifecycleControl';
import TransferCoderButton from './TransferCoderButton';
import PublishEkskulMidtermReportButton from './PublishEkskulMidtermReportButton';

type ClassBlockRow = Awaited<ReturnType<typeof classesDao.getClassBlocks>>[number];
type BlockSummary = {
  block: ClassBlockRow;
  totalLessons: number;
  completedLessons: number;
  nextLessonTitle: string | null;
  lessons: ClassLessonRecord[];
};

type PageProps = {
  params: Promise<{ id: string }>;
};

const scheduleDayLabels: Record<string, string> = {
  MONDAY: 'Senin',
  TUESDAY: 'Selasa',
  WEDNESDAY: 'Rabu',
  THURSDAY: 'Kamis',
  FRIDAY: 'Jumat',
  SATURDAY: 'Sabtu',
  SUNDAY: 'Minggu',
};

export default async function AdminClassDetailPage({ params }: PageProps) {
  const resolvedParams = await params;
  const rawId = resolvedParams.id ?? '';
  const classIdParam = decodeURIComponent(rawId).trim();

  if (!classIdParam || classIdParam === 'undefined' || classIdParam === 'null') {
    return renderInvalidClassId(classIdParam);
  }

  if (!isValidUuid(classIdParam)) {
    return renderInvalidClassId(classIdParam);
  }

  const klass = await classesDao.getClassById(classIdParam);
  if (!klass) {
    notFound();
  }



  if (klass.lifecycle_status === 'ACTIVE' && klass.type === 'EKSKUL' && (klass as { ekskul_lesson_plan_id?: string | null }).ekskul_lesson_plan_id) {
    const { syncEkskulClassesForPlan } = await import('@/lib/services/ekskulLessonPlanSync');
    await syncEkskulClassesForPlan((klass as { ekskul_lesson_plan_id: string }).ekskul_lesson_plan_id);
  } else if (klass.lifecycle_status === 'ACTIVE') {
    // Ensure future sessions exist (Rolling 12 sessions)
    await sessionsDao.ensureFutureSessions(classIdParam);
  }

  const [sessions, enrollments, coaches, coders, allClasses, motorRules] = await Promise.all([
    sessionsDao.listSessionsByClass(classIdParam),
    classesDao.listEnrollmentsByClass(classIdParam, { includeInactive: true }),
    usersDao.listUsersByRole('COACH'),
    usersDao.listUsersByRole('CODER'),
    classesDao.listClasses(),
    getClassMotorTransportRules(klass.delivery_mode === 'OFFLINE' ? [klass.id] : []),
  ]);

  const classBlocks = await classesDao.getClassBlocks(classIdParam);

  const blockSummaries: BlockSummary[] = await Promise.all(
    classBlocks.map(async (block) => {
      const classLessons = await classLessonsDao.listLessonsByClassBlock(block.id);
      const { sortedLessons, completedLessons, nextLesson } = resolveBlockProgress({
        lessons: classLessons,
        sessions,
      });

      return {
        block,
        totalLessons: sortedLessons.length,
        completedLessons,
        nextLessonTitle: nextLesson?.title ?? null,
        lessons: sortedLessons,
      };
    }),
  );

  const sortedBlocks = blockSummaries
    .slice()
    .sort((a, b) => new Date(a.block.start_date).getTime() - new Date(b.block.start_date).getTime());

  const lessonMap = new Map<string, { title: string; slideUrl: string | null }>();
  if (klass.type === 'EKSKUL') {
    const ekskulLessonSchedule = await computeLessonSchedule(
      classIdParam,
      klass.level_id,
      (klass as { ekskul_lesson_plan_id?: string | null }).ekskul_lesson_plan_id ?? null,
    );
    for (const [sessionId, slot] of ekskulLessonSchedule.entries()) {
      lessonMap.set(sessionId, {
        title: formatLessonTitle(slot),
        slideUrl: slot.lessonTemplate.slide_url ?? null,
      });
    }
  } else {
    for (const bs of blockSummaries) {
      // Count duplicate titles within this block to detect multi-part lessons
      const titleCounts = new Map<string, number>();
      bs.lessons.forEach(l => titleCounts.set(l.title, (titleCounts.get(l.title) || 0) + 1));

      const titleRunningCounts = new Map<string, number>();
      for (const lesson of bs.lessons) {
        const total = titleCounts.get(lesson.title) || 1;
        let displayTitle = lesson.title;
        if (total > 1) {
          const current = (titleRunningCounts.get(lesson.title) || 0) + 1;
          titleRunningCounts.set(lesson.title, current);
          displayTitle = `${lesson.title} (Part ${current})`;
        }
        if (lesson.session_id) {
          lessonMap.set(lesson.session_id, {
            title: displayTitle,
            slideUrl: lesson.slide_url ?? null,
          });
        }
      }
    }
  }

  const currentBlockSummary =
    sortedBlocks.find((entry) => entry.block.status === 'CURRENT') ??
    sortedBlocks[0] ??
    null;

  const nextBlockSummary =
    sortedBlocks
      .filter((entry) => entry.block.status === 'UPCOMING' && (!currentBlockSummary || entry.block.id !== currentBlockSummary.block.id))
      .sort((a, b) => new Date(a.block.start_date).getTime() - new Date(b.block.start_date).getTime())[0] ?? null;

  const coachMap = new Map(coaches.map((coach) => [coach.id, coach.full_name]));
  const coderMap = new Map(coders.map((coder) => [coder.id, coder.full_name]));
  const scheduleDayLabel = scheduleDayLabels[klass.schedule_day ?? ''] ?? klass.schedule_day ?? 'Belum diatur';
  const enrolledCoderIds = new Set(enrollments.map((enrollment) => enrollment.coder_id));
  const availableCoders = coders.filter((coder) => !enrolledCoderIds.has(coder.id));
  const transferTargets = allClasses
    .filter((candidate) => isValidTransferTarget(klass, candidate))
    .map((candidate) => ({ id: candidate.id, name: candidate.name, levelName: null }));
  const deliveryMode = klass.delivery_mode === 'OFFLINE' ? 'OFFLINE' : 'ONLINE';
  const configuredClassLink = deliveryMode === 'ONLINE' ? normalizeClassMeetingUrl(klass.zoom_link) : null;

  const competenciesMap =
    klass.type === 'EKSKUL'
      ? await exkulCompetenciesDao.listBySessionIds(sessions.map((session) => session.id))
      : {};

  const attendanceRecords = await attendanceDao.listAttendanceForSessions(sessions.map((s) => s.id));
  const [midtermReportCycle, completedExtra] = await Promise.all([
    klass.type === 'EKSKUL' ? reportsDao.getEkskulMidtermCycleForClass(classIdParam) : null,
    listCompletedExtraAttendance(attendanceRecords
      .filter(record => record.status === 'ABSENT' || record.status === 'EXCUSED')
      .map(record => record.id)),
  ]);

  return (
    <div style={pageContainerStyle}>
      {/* Background decoration */}
      <div style={{ position: 'fixed', top: 0, left: 0, width: '100%', height: '300px', background: 'linear-gradient(180deg, #f0f9ff 0%, rgba(255,255,255,0) 100%)', zIndex: -1 }} />

      <header style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginBottom: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
          <Link href="/admin/classes" style={{ textDecoration: 'none', color: '#64748b', fontSize: '0.9rem', fontWeight: 500 }}>
            ← Kembali ke Daftar Kelas
          </Link>
        </div>
        <h1 style={{ fontSize: '2rem', fontWeight: 800, color: '#1e293b', letterSpacing: '-0.02em', margin: 0 }}>{klass.name}</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <span style={{
            padding: '0.3rem 0.6rem',
            borderRadius: '6px',
            fontSize: '0.8rem',
            fontWeight: 600,
            background: klass.type === 'WEEKLY' ? '#eff6ff' : '#fdf4ff',
            color: klass.type === 'WEEKLY' ? '#3b82f6' : '#d946ef',
            border: klass.type === 'WEEKLY' ? '1px solid #dbeafe' : '1px solid #fae8ff'
          }}>
            {klass.type}
          </span>
          <span style={{ color: '#64748b', fontSize: '0.95rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span>•</span>
            Coach Utama: <strong style={{ color: '#334155' }}>{coachMap.get(klass.coach_id) ?? 'Unassigned'}</strong> <EditCoachForm classId={classIdParam} currentCoachId={klass.coach_id} coaches={coaches} />
            <span>•</span>
            Jadwal: {scheduleDayLabel}, {klass.schedule_time ?? 'Belum diatur'} WIB
          </span>
        </div>
        <ClassPayrollMode classId={klass.id} mode={klass.payroll_mode ?? null} />
      </header>

      <ClassMotorTransport
        classId={klass.id}
        coachId={klass.coach_id}
        coachName={coachMap.get(klass.coach_id) ?? 'coach utama'}
        deliveryMode={deliveryMode}
        transportType={resolveClassTransportType(motorRules.get(klass.id) ?? [], klass.coach_id, new Date().toISOString())}
      />

      <section style={scheduleCardStyle} aria-labelledby="class-lifecycle-title">
        <div style={scheduleCardContentStyle}>
          <p style={scheduleEyebrowStyle}>STATUS OPERASIONAL</p>
          <h2 id="class-lifecycle-title" style={scheduleTitleStyle}>
            {klass.lifecycle_status === 'ACTIVE' ? 'Kelas aktif' : klass.lifecycle_status === 'PAUSED' ? 'Kelas dijeda' : klass.lifecycle_status === 'ENDED' ? 'Kelas selesai' : 'Kelas ditiadakan'}
          </h2>
          <p style={scheduleDescriptionStyle}>Reminder WhatsApp, notifikasi PWA, dan aktivitas sesi hanya berjalan ketika kelas berstatus aktif. Menyelesaikan atau meniadakan kelas juga menutup enrollment dan sesi mendatang.</p>
        </div>
        {klass.archived_at ? <span className="badge badge-neutral">Diarsipkan</span> : (
          <ClassLifecycleControl classId={classIdParam} currentStatus={klass.lifecycle_status} />
        )}
      </section>

      <section style={scheduleCardStyle} aria-labelledby="recurring-schedule-title">
        <div style={scheduleCardContentStyle}>
          <p style={scheduleEyebrowStyle}>JADWAL BERULANG</p>
          <h2 id="recurring-schedule-title" style={scheduleTitleStyle}>Atur jadwal kelas ke depan</h2>
          <p style={scheduleValueStyle}>{scheduleDayLabel} · {klass.schedule_time ?? 'Belum diatur'} WIB</p>
          <p style={scheduleDescriptionStyle}>
            Ubah hari atau jam untuk seluruh sesi mendatang yang masih terjadwal. Sesi yang sudah selesai atau diliburkan tetap aman dan tidak ikut bergeser.
          </p>
        </div>
        <ChangeClassScheduleModal classId={classIdParam} currentDay={klass.schedule_day} currentTime={klass.schedule_time} />
      </section>

      <section style={scheduleCardStyle} aria-labelledby="class-link-title">
        <div style={scheduleCardContentStyle}>
          <p style={scheduleEyebrowStyle}>METODE & AKSES KELAS</p>
          <h2 id="class-link-title" style={scheduleTitleStyle}>
            {deliveryMode === 'OFFLINE' ? 'Offline / Tatap muka' : 'Online'}
          </h2>
          <p style={{ ...scheduleValueStyle, wordBreak: 'break-word' }}>
            {deliveryMode === 'OFFLINE'
              ? klass.location_name || 'Lokasi belum diatur'
              : configuredClassLink ?? 'Link belum diatur'}
          </p>
          {deliveryMode === 'OFFLINE' && klass.location_address ? (
            <p style={{ ...scheduleDescriptionStyle, marginBottom: 4 }}>{klass.location_address}</p>
          ) : null}
          {deliveryMode === 'OFFLINE' && klass.location_maps_url ? (
            <a href={klass.location_maps_url} target="_blank" rel="noreferrer" style={sectionLinkStyle}>Buka Google Maps →</a>
          ) : null}
          <p style={scheduleDescriptionStyle}>
            {klass.type === 'EKSKUL'
              ? `WhatsApp orang tua — kebijakan sekolah: ${klass.parent_whatsapp_enabled ? 'Diizinkan' : 'Diblokir'}, jadwal: ${klass.parent_whatsapp_class_reminder_enabled ? 'Aktif' : 'Mati'}, absen: ${klass.parent_whatsapp_absence_enabled ? 'Aktif' : 'Mati'}, makeup: ${klass.parent_whatsapp_makeup_enabled ? 'Aktif' : 'Mati'}, rapor: ${klass.parent_whatsapp_report_enabled ? 'Aktif' : 'Mati'}, event: ${klass.parent_whatsapp_event_enabled ? 'Aktif' : 'Mati'}. PWA dan notifikasi LMS tetap aktif.`
              : 'WhatsApp otomatis orang tua tetap aktif untuk program Weekly. PWA dan notifikasi LMS tetap aktif.'}
          </p>
        </div>
        <EditClassLinkModal
          classId={classIdParam}
          classType={klass.type}
          currentLink={klass.zoom_link}
          currentDeliveryMode={deliveryMode}
          currentLocationName={klass.location_name}
          currentLocationAddress={klass.location_address}
          currentLocationMapsUrl={klass.location_maps_url}
          currentParentWhatsappEnabled={klass.parent_whatsapp_enabled}
          currentParentWhatsappClassReminderEnabled={klass.parent_whatsapp_class_reminder_enabled}
          currentParentWhatsappAbsenceEnabled={klass.parent_whatsapp_absence_enabled}
          currentParentWhatsappMakeupEnabled={klass.parent_whatsapp_makeup_enabled}
          currentParentWhatsappReportEnabled={klass.parent_whatsapp_report_enabled}
          currentParentWhatsappEventEnabled={klass.parent_whatsapp_event_enabled}
        />
      </section>

      {klass.type === 'EKSKUL' ? (
        <section style={scheduleCardStyle} aria-labelledby="midterm-report-title">
          <div style={scheduleCardContentStyle}>
            <p style={scheduleEyebrowStyle}>RAPOR EKSKUL</p>
            <h2 id="midterm-report-title" style={scheduleTitleStyle}>Rapor Tengah Semester</h2>
            <p style={scheduleDescriptionStyle}>
              Buat draf rapor dari lesson yang sudah selesai sampai hari ini. Coach mereview dan mengajukan setiap rapor, lalu Admin menerbitkannya seperti alur rapor biasa. Rapor akhir semester otomatis tetap terpisah.
            </p>
          </div>
          <PublishEkskulMidtermReportButton classId={classIdParam} alreadyCreated={Boolean(midtermReportCycle)} />
        </section>
      ) : null}

      {klass.type === 'WEEKLY' ? (
        <section style={cardStyle}>
          <div style={sectionHeaderStyle}>
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#1e293b', margin: 0 }}>Kurikulum & Aktivitas</h2>
              <p style={{ color: '#64748b', fontSize: '0.9rem', marginTop: '0.25rem', lineHeight: '1.5' }}>
                Status Block saat ini dan yang akan datang. Lesson otomatis dipasangkan ke sesi.
              </p>
            </div>
            <Link href="/admin/curriculum" style={sectionLinkStyle}>
              Kelola Kurikulum Master →
            </Link>
          </div>

          <div style={blockSummaryGridStyle}>
            <BlockInfoCard
              label="BLOCK SAAT INI"
              summary={currentBlockSummary}
              emphasis
              action={null}
            />
            <BlockInfoCard
              label="BLOCK BERIKUTNYA"
              summary={nextBlockSummary}
              action={null}
            />
          </div>
        </section>
      ) : (
        <section style={cardStyle}>
          <div style={sectionHeaderStyle}>
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#1e293b', margin: 0 }}>Kompetensi Ekskul</h2>
              <p style={{ color: '#64748b', fontSize: '0.9rem', marginTop: '0.25rem' }}>
                Tetapkan kompetensi atau fokus kegiatan untuk setiap sesi ekskul.
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', padding: '1.5rem' }}>
            {sessions.length === 0 ? (
              <p style={{ color: '#94a3b8', fontStyle: 'italic', textAlign: 'center' }}>Belum ada sesi dijadwalkan.</p>
            ) : (
              sessions.map((sessionItem) => (
                <EkskulCompetencyEditor
                  key={sessionItem.id}
                  sessionId={sessionItem.id}
                  sessionDate={sessionItem.date_time}
                  initialCompetencies={
                    Array.isArray(competenciesMap[sessionItem.id]?.competencies)
                      ? (competenciesMap[sessionItem.id]?.competencies as unknown[])
                        .map((item) => String(item))
                      : []
                  }
                />
              ))
            )}
          </div>
        </section>
      )}

      {/* Enrollments Table */}
      <section style={cardStyle}>
        <div style={{ ...sectionHeaderStyle, flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#1e293b', margin: 0 }}>Daftar Coder</h2>
            <p style={{ color: '#64748b', fontSize: '0.9rem', marginTop: '0.25rem' }}>Siswa yang terdaftar.</p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.5rem' }}>
            <EnrollCoderForm classId={classIdParam} coders={availableCoders} />
          </div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead style={{ background: '#f8fafc', textAlign: 'left' }}>
              <tr>
                <th style={thStyle}>Nama Coder</th>
                <th style={thStyle}>Status</th>
                <th style={thStyle}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {enrollments.length === 0 ? (
                <tr>
                  <td colSpan={3} style={{ padding: '2rem', textAlign: 'center', color: '#94a3b8' }}>
                    Belum ada siswa terdaftar.
                  </td>
                </tr>
              ) : (
                enrollments.map((enrollment) => (
                  <tr key={enrollment.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={tdStyle}>
                      <span style={{ fontWeight: 600, color: '#1e293b' }}>{coderMap.get(enrollment.coder_id) ?? 'Unknown'}</span>
                      <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                        Sejak {enrollment.enrolled_at ? new Date(enrollment.enrolled_at).toLocaleDateString() : '—'}
                      </div>
                    </td>
                    <td style={tdStyle}>
                      {enrollment.status === 'ACTIVE' ? (
                        <span style={{ color: '#15803d', fontWeight: 600, fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#10b981' }} /> Active
                        </span>
                      ) : (
                        <span style={{ color: '#b45309', fontWeight: 600, fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#f59e0b' }} /> Inactive
                        </span>
                      )}
                    </td>
                    <td style={tdStyle}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <CoderJourneyOverride
                          classId={classIdParam}
                          coderId={enrollment.coder_id}
                          coderName={coderMap.get(enrollment.coder_id) ?? 'Unknown'}
                        />
                        {enrollment.status === 'ACTIVE' ? (
                          <>
                            <TransferCoderButton
                              classId={classIdParam}
                              coderId={enrollment.coder_id}
                              coderName={coderMap.get(enrollment.coder_id) ?? 'Unknown'}
                              targetClasses={transferTargets}
                            />
                            <SetCoderStatusButton classId={classIdParam} coderId={enrollment.coder_id} targetStatus="INACTIVE" />
                            <RemoveCoderButton classId={classIdParam} coderId={enrollment.coder_id} />
                          </>
                        ) : (
                          <>
                            <SetCoderStatusButton classId={classIdParam} coderId={enrollment.coder_id} targetStatus="ACTIVE" />
                            <RemoveCoderButton classId={classIdParam} coderId={enrollment.coder_id} />
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Sessions Table — full width */}
      <SessionsTable 
        classId={classIdParam}
        sessions={sessions} 
        coachMap={coachMap} 
        lessonMap={lessonMap} 
        showLessonLinks={klass.type === 'EKSKUL'}
        availableLessons={blockSummaries.flatMap((bs, bsIndex) => {
          const blockName = bs.block.block_name ?? `Block ${bsIndex + 1}`;
          const blockOrder = bs.block.block_order_index ?? bsIndex;
          // Count occurrences to label multi-part lessons
          const titleCounts = new Map<string, number>();
          bs.lessons.forEach(l => {
            titleCounts.set(l.title, (titleCounts.get(l.title) || 0) + 1);
          });
          
          const titleRunningCounts = new Map<string, number>();
          return bs.lessons.map(l => {
            const total = titleCounts.get(l.title) || 1;
            let displayTitle = l.title;
            
            if (total > 1) {
              const current = (titleRunningCounts.get(l.title) || 0) + 1;
              titleRunningCounts.set(l.title, current);
              displayTitle = `${l.title} (Part ${current})`;
            }
            
            return { id: l.id, title: displayTitle, order_index: l.order_index, blockName, blockOrder };
          });
        })}
      />

      <AttendanceRecapTable 
        sessions={sessions} 
        enrollments={enrollments} 
        coderMap={coderMap} 
        attendanceRecords={attendanceRecords}
        completedExtra={completedExtra}
      />
    </div>
  );
}

function renderInvalidClassId(value: string) {
  return (
    <div style={{ padding: '2rem', background: '#ffffff', borderRadius: '16px', border: '1px solid #e2e8f0', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', maxWidth: '600px', margin: '3rem auto', textAlign: 'center' }}>
      <h1 style={{ fontSize: '1.4rem', fontWeight: 700, marginBottom: '0.5rem', color: '#1e293b' }}>Kelas tidak ditemukan</h1>
      <p style={{ color: '#64748b' }}>
        Parameter ID kelas tidak valid (&quot;{value}&quot;). Silakan kembali ke daftar kelas.
      </p>
      <Link href="/admin/classes" style={{ display: 'inline-block', marginTop: '1.5rem', color: '#3b82f6', fontWeight: 600 }}>← Kembali ke Daftar Kelas</Link>
    </div>
  );
}

type BlockInfoCardProps = {
  label: string;
  summary: BlockSummary | null;
  emphasis?: boolean;
  action?: ReactNode;
};

function BlockInfoCard({ label, summary, emphasis, action }: BlockInfoCardProps) {
  if (!summary) {
    return (
      <div style={blockInfoCardStyle(emphasis)}>
        <p style={blockInfoLabelStyle}>{label}</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', margin: '0.5rem 0' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '8px', background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <span style={{ fontSize: '1.2rem', color: '#94a3b8' }}>?</span>
          </div>
          <div>
            <strong style={{ fontSize: '1rem', color: '#64748b' }}>Belum tersedia</strong>
          </div>
        </div>
        <p style={blockInfoMetaStyle}>Tambah block di kurikulum untuk mengaktifkan.</p>
      </div>
    );
  }

  const { block, totalLessons, completedLessons, nextLessonTitle } = summary;
  const nextLessonDescription =
    totalLessons === 0
      ? 'Belum ada lesson di block ini'
      : nextLessonTitle
        ? `Lesson berikutnya: ${nextLessonTitle}`
        : 'Semua lesson sudah selesai';

  return (
    <div style={blockInfoCardStyle(emphasis)} className={emphasis ? 'emphasis-card' : ''}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
        <div>
          <p style={blockInfoLabelStyle}>{label}</p>
          <div style={{ marginBottom: '0.25rem' }}>
            <strong style={{ fontSize: '1.2rem', color: '#1e293b', lineHeight: 1.2 }}>{block.block_name ?? 'Block'}</strong>
          </div>
          <p style={blockInfoMetaStyle}>
            {formatDate(block.start_date)} – {formatDate(block.end_date)}
          </p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', alignItems: 'flex-end' }}>
          {action}
          <span style={statusBadgeStyle(block.status)}>{block.status}</span>
        </div>
      </div>

      <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: emphasis ? '1px solid rgba(59, 130, 246, 0.1)' : '1px solid #f1f5f9' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
          <span style={{ fontSize: '0.85rem', color: '#64748b' }}>Progress:</span>
          <div style={{ height: '6px', flex: 1, background: '#f1f5f9', borderRadius: '99px', overflow: 'hidden' }}>
            <div style={{
              height: '100%',
              width: totalLessons > 0 ? `${(completedLessons / totalLessons) * 100}%` : '0%',
              background: emphasis ? '#3b82f6' : '#94a3b8',
              borderRadius: '99px'
            }} />
          </div>
          <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#334155' }}>{completedLessons}/{totalLessons}</span>
        </div>
        <p style={{ color: '#64748b', fontSize: '0.85rem', marginTop: '0.5rem', fontStyle: 'italic' }}>
          {nextLessonDescription}
        </p>
        {block.pitching_day_date && (
          <div style={{ marginTop: '0.5rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', background: '#fff7ed', color: '#c2410c', padding: '0.2rem 0.5rem', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 600 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <CalendarDays size={15} aria-hidden="true" />
              Pitching: {formatDate(block.pitching_day_date)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function isValidUuid(value: string): boolean {
  return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(value);
}

function formatDate(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

// Styles
const pageContainerStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '2rem',
  maxWidth: '1200px',
  width: '100%',
  margin: '0 auto',
  padding: '0 1.5rem 3rem',
};

const cardStyle: CSSProperties = {
  background: '#ffffff',
  borderRadius: '16px',
  border: '1px solid #e2e8f0',
  boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.05)',
  width: '100%',
  overflow: 'hidden',
};

const scheduleCardStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '1.25rem',
  flexWrap: 'wrap',
  padding: '1.1rem 1.25rem',
  marginBottom: '1.25rem',
  border: '1px solid #bfdbfe',
  borderRadius: '14px',
  background: 'linear-gradient(135deg, #eff6ff 0%, #ffffff 72%)',
  boxShadow: '0 8px 24px rgba(30, 64, 175, 0.07)',
};

const scheduleCardContentStyle: CSSProperties = { flex: '1 1 320px', minWidth: 0 };
const scheduleEyebrowStyle: CSSProperties = { margin: 0, color: '#2563eb', fontSize: '0.72rem', fontWeight: 800, letterSpacing: '0.08em' };
const scheduleTitleStyle: CSSProperties = { margin: '0.2rem 0 0', color: '#1e293b', fontSize: '1.05rem', fontWeight: 800 };
const scheduleValueStyle: CSSProperties = { margin: '0.35rem 0 0', color: '#1e3a8a', fontSize: '1rem', fontWeight: 750 };
const scheduleDescriptionStyle: CSSProperties = { maxWidth: '720px', margin: '0.35rem 0 0', color: '#64748b', fontSize: '0.82rem', lineHeight: 1.5 };

const sectionHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: '1rem',
  padding: '1.25rem 1.5rem',
  borderBottom: '1px solid #f1f5f9',
};

const sectionLinkStyle: CSSProperties = {
  color: '#3b82f6',
  fontWeight: 600,
  textDecoration: 'none',
  fontSize: '0.9rem',
  padding: '0.35rem 0.75rem',
  background: '#eff6ff',
  borderRadius: '8px',
  transition: 'background 0.2s',
};

const blockSummaryGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
  gap: '1.5rem',
  padding: '1.5rem',
};

const statusBadgeStyle = (status: string): CSSProperties => ({
  padding: '0.25rem 0.6rem',
  borderRadius: '6px',
  fontSize: '0.75rem',
  fontWeight: 700,
  color: status === 'COMPLETED' ? '#16a34a' : status === 'CURRENT' ? '#1d4ed8' : '#c2410c',
  background: status === 'COMPLETED' ? '#dcfce7' : status === 'CURRENT' ? '#dbeafe' : '#ffedd5',
  textTransform: 'uppercase',
  letterSpacing: '0.05em'
});

const blockInfoCardStyle = (emphasis?: boolean): CSSProperties => ({
  border: emphasis ? '1px solid #bfdbfe' : '1px solid #e2e8f0',
  borderRadius: '16px',
  padding: '1.25rem',
  background: emphasis ? '#eff6ff' : '#ffffff',
  boxShadow: emphasis ? '0 4px 6px -1px rgba(59, 130, 246, 0.1)' : 'none',
  display: 'flex',
  flexDirection: 'column',
  height: '100%'
});

const blockInfoLabelStyle: CSSProperties = {
  textTransform: 'uppercase',
  fontSize: '0.75rem',
  letterSpacing: '0.05em',
  color: '#64748b',
  fontWeight: 700,
  marginBottom: '0.5rem',
};

const blockInfoMetaStyle: CSSProperties = {
  fontSize: '0.85rem',
  color: '#64748b',
};

const thStyle: CSSProperties = {
  padding: '1rem',
  fontSize: '0.75rem',
  color: '#64748b',
  borderBottom: '1px solid #e2e8f0',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  fontWeight: 600,
};

const tdStyle: CSSProperties = {
  padding: '1rem',
  fontSize: '0.9rem',
  color: '#334155',
  borderBottom: '1px solid #f1f5f9',
  verticalAlign: 'middle',
};
