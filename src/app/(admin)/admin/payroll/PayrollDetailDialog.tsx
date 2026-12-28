'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, CalendarDays, ChevronRight, FileText, Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { isPaid, wibDate, type ManualComponent, type PayrollLine, type PayrollMeeting, type PayrollPerson, type PeriodDocument, type Slip } from '@/lib/payroll/model';
import { dateWib, payrollSessionLabel, rupiah } from '@/lib/payroll/presentation';
import { activityDates, type Submission } from '@/lib/payroll/submissions';
import { RecipientSubmissions } from './PayrollSubmissions';
import PayrollCorrection from './PayrollCorrection';
import PayrollDetailSummary from './PayrollDetailSummary';
import styles from './PayrollAdmin.module.css';
import PayrollClassSessions from './PayrollClassSessions';
import ui from './PayrollClassSessions.module.css';
import { classKinds, classSessions, isClassLine, needsReview, type SessionScope } from '@/lib/payroll/classSessions';
import { attendanceStatusLabel } from '@/lib/payroll/studentAttendanceState';

type View = 'activities' | 'classes' | 'overview' | 'sessions' | 'component' | 'activity' | 'correction';
type Props = {
  submissions: Submission[]; receipt: (id: string) => void; reimbursementStatus: string;
  period: PeriodDocument; slip: Slip; people: PayrollPerson[]; meetingCandidates: PayrollMeeting[]; busy: boolean;
  error: string; message: string; previewOpen: boolean;
  close: () => void; clearFeedback: () => void;
  run: (action: string, extra: Record<string, unknown>, success?: string) => Promise<boolean>;
  preview: (slip: Slip, version?: number) => void;
  resend: (kind: 'RECAP' | 'SLIP', profileId: string) => Promise<void>;
};

export default function PayrollDetailDialog({ period, slip, submissions, receipt, reimbursementStatus, people, meetingCandidates, busy, error, message, previewOpen, close, clearFeedback, run, preview, resend }: Props) {
  const [view, setView] = useState<View>('overview');
  const [component, setComponent] = useState<ManualComponent | null>(null);
  const [correction, setCorrection] = useState<PayrollLine | null>(null);
  const [sessionFilter, setSessionFilter] = useState<SessionScope>(null);
  const [classKey, setClassKey] = useState<string | null>(null);
  const classes = useMemo(() => classSessions(period, slip), [period, slip]);
  const selected = classKey ? classes.find(row => row.line.key === classKey) : undefined;
  const classView = view === 'classes';
  const activityList = view === 'sessions' || view === 'activities';
  const [correctionBack, setCorrectionBack] = useState<View>('overview');
  const backButton = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null), alert = useRef<HTMLParagraphElement>(null);
  const componentButton = useRef<HTMLButtonElement>(null), activityButton = useRef<HTMLButtonElement>(null);
  const previousView = useRef<View>('overview');
  const dates = activityDates(period);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  const draft = period.status === 'DRAFT';
  const sessionLines = slip.lines.filter(line => !line.summary && !['SALARY','ALLOWANCE','ADJUSTMENT'].includes(line.kind));
  const otherLines = sessionLines.filter(line => !isClassLine(line));
  const visibleSessions = (view === 'activities' ? sessionLines : otherLines).filter(line => !sessionFilter || (sessionFilter !== 'pending' &&
    line.kind === sessionFilter.kind && payrollSessionLabel(slip, line) === sessionFilter.label));
  const backView = view === 'correction' ? correctionBack : 'overview';
  const title = {
    overview: `Rincian ${slip.name}`,
    classes: selected ? 'Detail sesi' : 'Detail kelas',
    activities: 'Aktivitas coach',
    sessions: sessionFilter && sessionFilter !== 'pending' ? sessionFilter.label : 'Aktivitas lain',
    component: component ? 'Ubah tambahan / potongan' : 'Tambahan / potongan',
    activity: 'Aktivitas manual',
    correction: 'Koreksi aktivitas',
  }[view];

  useEffect(() => {
    body.current?.scrollTo(0, 0);
    if (view === 'classes') backButton.current?.focus();
    else if (activityList) {
      const trigger = previousView.current === 'correction' && body.current?.querySelector<HTMLElement>(`[data-correction-key="${CSS.escape(correction?.key ?? '')}"]`);
      (trigger || backButton.current)?.focus();
    } else if (view !== 'overview') body.current?.querySelector<HTMLElement>('input, select, textarea')?.focus();
    else if (previousView.current === 'correction') body.current?.querySelector<HTMLElement>(`[data-correction-key="${CSS.escape(correction?.key ?? '')}"]`)?.focus();
    else if (previousView.current === 'activity') activityButton.current?.focus();
    else if (previousView.current === 'component') componentButton.current?.focus();
    else if (previousView.current === 'classes') body.current?.querySelector<HTMLElement>('[data-class-list]')?.focus();
    else if (previousView.current === 'sessions') body.current?.querySelector<HTMLElement>('[data-session-list]')?.focus();
  }, [view, correction?.key, activityList]);
  useEffect(() => {
    if (error) { body.current?.scrollTo(0, 0); alert.current?.focus(); }
  }, [error]);

  function changeView(next: View) {
    clearFeedback(); previousView.current = view; setView(next);
  }
  function inspect(scope: SessionScope) {
    setSessionFilter(scope);
    setClassKey(null);
    changeView(scope && scope !== 'pending' && !Object.hasOwn(classKinds, scope.kind) ? 'sessions' : 'classes');
  }
  function goBack() {
    if (classView && selected) { clearFeedback(); setClassKey(null); }
    else changeView(backView);
  }
  function correct(line: PayrollLine) {
    setCorrectionBack(view); setCorrection(line); changeView('correction');
  }
  function editComponent(entry: ManualComponent | null) {
    setComponent(entry);
    changeView('component');
  }
  async function save(action: string, extra: Record<string, unknown>, success: string) {
    if (await run(action, extra, success)) { previousView.current = view; setView(backView); }
  }
  function fields(event: FormEvent<HTMLFormElement>) { event.preventDefault(); return Object.fromEntries(new FormData(event.currentTarget)); }

  return <Dialog open onOpenChange={open => { if (!open && !previewOpen && !busy) close(); }}>
    <DialogContent className={`${styles.modal} ${classView ? ui.classModal : view === 'overview' || activityList ? styles.recapModal : styles.formModal}`} onEscapeKeyDown={event => {
      if (!previewOpen && view !== 'overview') { event.preventDefault(); if (!busy) goBack(); }
    }}>
      {classView ? <DialogHeader className={ui.header}>
        <button ref={backButton} className={ui.back} onClick={goBack} aria-label={selected ? 'Kembali ke daftar sesi' : 'Kembali ke rincian'}><ArrowLeft /></button>
        <span className={ui.avatar} aria-hidden="true">{slip.name.replace(/^coach\s+/i, '').split(/\s+/).slice(0,2).map(n => n[0]).join('').toUpperCase()}</span>
        <div>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{slip.name} · {new Date(period.year,period.month-1).toLocaleDateString('id-ID',{month:'short',year:'numeric'})} · {draft ? 'Draf' : 'Final'}</DialogDescription>
        </div>
        <span className={ui.period}><CalendarDays />{[dates.min, dates.max].map(d => new Date(d).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short' })).join(' – ')}</span>
      </DialogHeader> : <>
      <DialogHeader className={styles.modalHeader}>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{view !== 'overview' && `${slip.name} · `}{new Date(period.year,period.month-1).toLocaleDateString('id-ID',{month:'long',year:'numeric'})} · {draft ? 'Rekap sementara' : 'Final'}</DialogDescription>
      </DialogHeader>
      <nav className={styles.detailTools} aria-label="Tindakan rincian">
        {view === 'overview' ? <>
          {draft && <><Button ref={componentButton} variant="outline" disabled={busy} onClick={() => editComponent(null)}>Tambahan / potongan</Button><Button ref={activityButton} variant="outline" disabled={busy} onClick={() => changeView('activity')}>Aktivitas manual</Button></>}
          <Button variant="ghost" disabled={busy} onClick={() => preview(slip)}><FileText data-icon="inline-start" />Pratinjau slip</Button>
        </> : <Button ref={backButton} variant="ghost" disabled={busy} onClick={goBack}><ArrowLeft data-icon="inline-start" />{backView === 'classes' ? 'Kembali ke detail sesi' : backView === 'sessions' || backView === 'activities' ? 'Kembali ke daftar sesi' : 'Kembali ke rincian'}</Button>}
      </nav>
      </>}
      <div ref={body} className={classView ? ui.body : styles.modalBody}>
        {view === 'overview' && classes.some(row => row.status === needsReview) && <div className={styles.notice}>Ada absensi siswa yang belum lengkap. Lengkapi sebelum finalisasi. <Button variant="outline" size="sm" onClick={() => inspect('pending')}>Periksa sesi</Button></div>}
        {error && <p ref={alert} tabIndex={-1} role="alert" className={styles.error}>{error}</p>}
        {message && <p role="status" className={styles.success}>{message}</p>}
        {view === 'component' && draft && <form aria-label="Tambahan / potongan manual" onSubmit={event => {
          const f = fields(event);
          void save('component', { id: component?.id, profileId: slip.profile_id, date: f.date, label: f.label, amount: Number(f.amount), reason: f.reason }, 'Komponen disimpan dan total diperbarui.');
        }}><fieldset className={styles.form} disabled={busy}>
          <p className={`${styles.muted} ${styles.wide}`}>Untuk transport umum, catat hanya ongkos yang masih perlu dibayar lewat payroll. Isi tanggal, nama kelas, dan ongkos sesuai bukti. Gunakan angka negatif untuk potongan. Tunjangan rutin diatur lewat profil staf.</p>
          <label className={styles.field}>Tanggal<Input name="date" type="date" min={wibDate(period.starts_at)} max={wibDate(new Date(Date.parse(period.ends_at) - 1))} defaultValue={component ? wibDate(component.date) : `${period.id}-25`} required /></label>
          <label className={styles.field}>Label<Input name="label" placeholder="Transport / tunjangan / potongan" defaultValue={component?.label} required /></label>
          <label className={styles.field}>Nominal (negatif untuk potongan)<Input name="amount" type="number" step="1" defaultValue={component?.amount} required /></label>
          <label className={styles.field}>Alasan<Input name="reason" minLength={5} defaultValue={component?.reason} required /></label>
          <Button type="submit">Simpan komponen</Button>
        </fieldset></form>}
        {view === 'activity' && draft && <form aria-label="Aktivitas tambahan" onSubmit={event => {
          const f = fields(event);
          void save('activity', { profileId: slip.profile_id, date: f.date, label: f.label, kind: f.kind, mode: f.mode, delivery: f.delivery, students: Number(f.students), reason: f.reason }, 'Aktivitas disimpan dan total diperbarui.');
        }}><fieldset className={styles.form} disabled={busy}>
          <p className={`${styles.muted} ${styles.wide}`}>Catat hanya sesi yang belum ada dari {dates.min} sampai {dates.max} WIB. Untuk tanggal 26, pilih periode berikutnya.</p>
          <label className={styles.field}>Tanggal<Input name="date" type="date" {...dates} defaultValue={today >= dates.min && today <= dates.max ? today : ''} required /></label>
          <label className={styles.field}>Aktivitas<select name="kind" className={styles.select}><option value="WEEKLY">Weekly — aktivitas terlewat</option><option value="EKSKUL">Ekskul — aktivitas terlewat</option><option value="EVENT">Event</option><option value="TRAINING_ONLINE">Training online</option><option value="TRAINING_OFFLINE">Training offline</option><option value="OBSERVATION_ONLINE">Observasi online</option><option value="OBSERVATION_OFFLINE">Observasi offline</option><option value="TRIAL">Trial — pengecualian admin</option></select></label>
          <label className={styles.field}>Mode mengajar<select name="mode" className={styles.select}><option value="MITRA">Mitra</option><option value="FULLTIME">Fulltime</option></select></label>
          <label className={styles.field}>Pelaksanaan<select name="delivery" className={styles.select}><option value="ONLINE">Online</option><option value="OFFLINE">Offline</option></select></label>
          <label className={styles.field}>Jumlah anak<Input name="students" type="number" min={1} max={500} defaultValue={1} required /></label>
          <label className={styles.field}>Nama kegiatan<Input name="label" required /></label>
          <label className={`${styles.field} ${styles.wide}`}>Alasan / referensi<Input name="reason" minLength={5} required /></label>
          <Button type="submit">Catat aktivitas</Button>
        </fieldset></form>}
        {view === 'correction' && draft && correction && <PayrollCorrection key={correction.key} line={correction} people={people} profileId={slip.profile_id} candidates={meetingCandidates} usedMeetingKeys={Object.entries(period.overrides).filter(([key]) => key !== correction.key).flatMap(([, entry]) => entry.meeting_keys ?? [])} override={period.overrides[correction.key]} busy={busy} close={() => changeView(backView)} save={extra => { void save('override', extra, 'Koreksi disimpan dan total diperbarui.'); }} />}
        {(classView || (view === 'correction' && correctionBack === 'classes')) && <div className={ui.content} hidden={!classView}>
          <PayrollClassSessions rows={classes} slip={slip} scope={sessionFilter} busy={busy}
            selected={selected} inspect={key => { setClassKey(key); backButton.current?.focus(); }} correct={draft ? correct : undefined} />
        </div>}
        {activityList && <section aria-label="Daftar sesi">
          {visibleSessions.length === 0 && <p className={styles.muted}>Tidak ada sesi dalam daftar ini.</p>}
          <ul className={styles.sessionList}>
            {visibleSessions.map(line => <li key={line.key}>
              <div>
                <strong className={styles.rowname}>{line.label}</strong>
                <div className={styles.rowmeta}>{dateWib(line.date)} WIB · {payrollSessionLabel(slip, line)}</div>
                <div className={styles.rowmeta}>{[
                  line.details.includes('Aktivitas dibatalkan') ? 'Dibatalkan' : attendanceStatusLabel(line),
                  line.details.includes('Coach pengganti') ? 'Coach pengganti' : null,
                  line.mode === 'FULLTIME' ? 'Tercakup gaji pokok' : null,
                  line.override_reason ? `Koreksi: ${line.override_reason}` : null,
                ].filter(Boolean).join(' · ')}</div>
              </div>
              <div className={styles.sessionActions}>
                <strong className={styles.money}>{rupiah(line.amount)}</strong>
                {draft && !line.key.startsWith('transport-motor:') && <Button data-correction-key={line.key} size="sm" variant="outline" disabled={busy} onClick={() => correct(line)}>Koreksi sesi</Button>}
              </div>
            </li>)}
          </ul>
        </section>}
        {view === 'overview' && <section className={styles.detailPanel} aria-label={`Rincian ${slip.name}`}>
          <div className={styles.detailTotal}><span>Total periode</span><strong>{rupiah(slip.total)}</strong></div>
          {classes.length > 0 && <button data-class-list className={ui.entry} disabled={busy} onClick={() => inspect(null)}>
            <Layers />Detail kelas <span>{classes.length} sesi</span><ChevronRight />
          </button>}
          {reimbursementStatus && <p role="status" className={styles.muted}>{reimbursementStatus}</p>}
          <RecipientSubmissions items={submissions} period={period} slip={slip} busy={busy} run={run}
            receipt={request => receipt(request.id)}
            inspect={() => { setSessionFilter(null); changeView(otherLines.length ? 'activities' : 'classes'); }} />
          <PayrollDetailSummary slip={slip} draft={draft} busy={busy} manual={period.manual.filter(entry => entry.profile_id === slip.profile_id)} edit={editComponent} remove={id => { const reason = window.prompt('Alasan menghapus komponen:'); if (reason) void run('removeComponent', { id, reason }); }} correct={correct} inspect={(kind, label) => inspect({ kind, label })} />
          {otherLines.length > 0 && <Button data-session-list variant="outline" size="sm" onClick={() => { setSessionFilter(null); changeView('sessions'); }}>Aktivitas lain</Button>}
          {period.activities.filter(a => a.profile_id === slip.profile_id).map(a => <div key={a.id} className={styles.toolbar}><span>{a.label} · {wibDate(a.date)}{a.correction_origin && ` · Koreksi ${a.correction_origin.period_id}`}</span>{draft && <Button variant="ghost" size="sm" disabled={busy} onClick={() => { const reason = window.prompt(`Hapus ${a.label} tanggal ${wibDate(a.date)}? ${a.correction_origin ? 'Sesi dari koreksi yang disetujui akan keluar dari rekap. ' : ''}Isi alasan penghapusan.`); if (reason) void run('removeActivity', { id: a.id, reason }); }}>Hapus aktivitas</Button>}</div>)}
          <details className={styles.disclosure}><summary>Pengiriman ulang & riwayat penerima</summary><div className={styles.detailPanel}>
            <p className={styles.muted}>Rekap absensi dijadwalkan otomatis tanggal 25. Gunakan pengiriman manual hanya untuk koreksi atau kendala pengiriman.</p>
            <div className={styles.toolbar}><Button variant="outline" disabled={busy || !period.calculated_at} onClick={() => { void resend('RECAP', slip.profile_id); }}>Kirim rekap (manual)</Button><Button variant="outline" disabled={busy || !isPaid(period, slip.profile_id) || draft} onClick={() => { void resend('SLIP', slip.profile_id); }}>Kirim ulang slip final</Button></div>
            <h2>Versi final tersimpan</h2><div className={styles.toolbar}>{period.history.map(h => <Button variant="outline" size="sm" key={h.version} onClick={() => preview(slip, h.version)}>Versi {h.version} · {dateWib(h.finalized_at)} WIB</Button>)}</div>
            <h2>Riwayat transfer</h2>{period.transfers.filter(t => t.profile_id === slip.profile_id).map(t => { const reversed = period.transfer_reversals?.find(r => r.transfer_id === t.id); return <div key={t.id} className={styles.toolbar}><span className={styles.muted}>{dateWib(t.at)} WIB · {rupiah(t.amount)} · versi {t.version} {t.reference}{reversed && ` · Dibatalkan: ${reversed.reason}`}</span>{!draft && !reversed && <Button size="sm" variant="outline" disabled={busy} onClick={() => { const reason = window.prompt('Alasan membatalkan penandaan transfer (uang bank tidak dibatalkan):'); if (reason) void run('reverseTransfer', { transferId: t.id, reason }, 'Penandaan dibatalkan. Riwayat asli tetap tersimpan.'); }}>Batalkan penandaan</Button>}</div>; })}
          </div></details>
        </section>}
      </div>
    </DialogContent>
  </Dialog>;
}
