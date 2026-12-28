'use client';

import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { attendanceKinds } from '@/lib/payroll/attendanceView';
import { requestLabels } from '@/lib/payroll/activityRequests';
import type { PeriodDocument, Slip } from '@/lib/payroll/model';
import { dateWib, rupiah } from '@/lib/payroll/presentation';
import { needsReview, submissionImpact, type Reimbursement, type Submission } from '@/lib/payroll/submissions';
import { CorrectionApproval, type SessionOption } from './CorrectionApproval';
import styles from './PayrollAdmin.module.css';
import ui from './PayrollSubmissions.module.css';

export type RunReview = (action: string, extra: Record<string, unknown>, success?: string) => Promise<boolean>;
type Decision = 'APPROVED' | 'DONE' | 'REJECTED';
const labels = { WAITING: 'Menunggu', PENDING: 'Menunggu', IN_PROGRESS: 'Menunggu', DONE: 'Selesai', APPROVED: 'Disetujui', REJECTED: 'Ditolak' };

export function DecisionForm({ item, busy, submit, cancel, sessions = [] }: {
  item: Submission; busy: boolean;
  sessions?: SessionOption[]; cancel: () => void;
  submit: (status: Decision, reason: string, fields: FormData) => Promise<boolean>;
}) {
  const [decision, setDecision] = useState<Decision | null>(item.type === 'correction' && item.request.status === 'DONE' ? 'DONE' : null);
  const [reason, setReason] = useState('');
  const correction = item.type === 'correction';
  const subject = correction ? 'koreksi' : item.type === 'activity' ? 'aktivitas' : 'reimbursement';
  const confirm = decision === 'DONE' ? 'Setujui dan masukkan ke rincian' :
    decision === 'REJECTED' ? `Tolak ${subject}` : `Setujui ${subject}`;
  if (!decision) return <div className={ui.actions}>
    <Button type="button" disabled={busy} onClick={() => setDecision(correction ? 'DONE' : 'APPROVED')}><Check />{correction ? 'Setujui koreksi' : 'Setujui'}</Button>
    <Button type="button" disabled={busy} variant="outline" className={ui.reject} onClick={() => setDecision('REJECTED')}><X />Tolak</Button>
  </div>;
  return <form aria-label={`Keputusan ${subject}`} onSubmit={async event => {
    event.preventDefault();
    if (busy || (decision !== 'DONE' && reason.trim().length < 5)) return;
    if (await submit(decision, reason.trim(), new FormData(event.currentTarget))) {
      setReason(''); setDecision(null);
    }
  }}>
    <fieldset className={ui.decision} disabled={busy}>
      {item.type === 'correction' && decision === 'DONE' && <CorrectionApproval message={item.request.message} sessions={sessions} />}
      {item.type === 'activity' && decision === 'APPROVED' && <label className={styles.field}>Mode penugasan
        <select name="mode" className={styles.select} defaultValue={item.request.mode}><option value="MITRA">Mitra</option><option value="FULLTIME">Fulltime</option></select>
      </label>}
      {decision === 'REJECTED' && item.request.status === 'APPROVED' && <p className={ui.impact}>Keputusan ini membatalkan persetujuan sebelumnya dan mengeluarkan {subject} dari rekap.</p>}
      {decision === 'APPROVED' && <p className={ui.impact}>{item.type === 'activity' ? 'Rekap akan dihitung ulang sesuai tarif dan mode penugasan.' : 'Pastikan nominal pengajuan sesuai dengan bukti sebelum menyetujui.'}</p>}
      {decision !== 'DONE' && <label className={styles.field}>{decision === 'REJECTED' ? 'Alasan penolakan' : item.type === 'reimbursement' ? 'Alasan persetujuan' : 'Tanggapan untuk coach'}
        <textarea autoFocus name="reason" required minLength={5} maxLength={1000} rows={3} value={reason} onChange={e => setReason(e.target.value)}
          placeholder={item.type === 'reimbursement' ? 'Minimal 5 karakter' : 'Minimal 5 karakter, tanpa nominal'} />
      </label>}
      <div className={ui.actions}>
        <Button type="submit" variant={decision === 'REJECTED' ? 'destructive' : 'default'} className={decision === 'REJECTED' ? ui.deny : undefined} disabled={decision !== 'DONE' && reason.trim().length < 5}>{busy ? 'Menyimpan…' : confirm}</Button>
        <Button type="button" variant="ghost" onClick={() => { setReason(''); setDecision(null); cancel(); }}>Batal</Button>
      </div>
    </fieldset>
  </form>;
}

type CardProps = {
  item: Submission; coach?: string; busy: boolean; draft: boolean; run: RunReview;
  impact?: string; inspect?: () => void; sessions?: SessionOption[]; receipt?: (request: Reimbursement) => void;
};
export function SubmissionCard({ item, coach, draft, busy, run, inspect, sessions, impact, receipt }: CardProps) {
  const [revise, setRevise] = useState(false);
  const { status } = item.request;
  const open = needsReview(item.request);
  const [title, date, text, response] = item.type === 'correction'
    ? ['Koreksi absensi', item.request.at, item.request.message, item.request.response]
    : item.type === 'activity'
      ? [requestLabels[item.request.kind], item.request.activity_at, item.request.label, item.request.review_reason]
      : ['Reimbursement', item.request.submittedAt, item.request.title, item.request.reviewNote];
  return <article className={ui.card}>
    <header><strong>{coach || title}</strong><span className={`${ui.badge} ${open ? ui.pending : status === 'REJECTED' ? ui.rejected : ''}`}>{item.type === 'correction' && item.request.linked_activities?.length ? 'Disetujui' : labels[status]}</span></header>
    {date && <div className={ui.meta}>{coach && `${title} · `}{item.type === 'activity' ? 'Kegiatan' : 'Diajukan'} {dateWib(date)} WIB</div>}
    <p>{text}</p>
    {item.type === 'activity' && <p className={ui.meta}>{item.request.mode === 'MITRA' ? 'Mitra' : 'Fulltime'} · {item.request.notes}</p>}
    {item.type === 'reimbursement' && <strong>{rupiah(item.request.amount)} diajukan</strong>}
    {response && <p className={ui.reply}><strong>Tanggapan admin</strong>{response}</p>}
    {impact && <p className={ui.impact}>{impact}</p>}
    {item.type === 'correction' && <div className={ui.actions}>
      {inspect && <Button variant="outline" size="sm" disabled={busy} onClick={inspect}>Periksa aktivitas coach</Button>}
    </div>}
    {item.type === 'reimbursement' && receipt && <div className={ui.actions}><Button variant="outline" disabled={busy} onClick={() => receipt(item.request)}>Tinjau bukti</Button></div>}
    {draft && item.type === 'correction' && status === 'DONE' && !item.request.linked_activities?.length && !revise && <div className={ui.actions}>
      <Button variant="outline" disabled={busy} onClick={() => setRevise(true)}>Masukkan ke rincian</Button>
    </div>}
    {draft && item.type === 'activity' && !open && !revise && <div className={ui.actions}><Button variant="outline" size="sm" disabled={busy} onClick={() => setRevise(true)}>Ubah keputusan</Button></div>}
    {draft && item.type !== 'reimbursement' && (open || revise) && <DecisionForm sessions={sessions} cancel={() => setRevise(false)} busy={busy} item={item} submit={async (decision, reason, fields) => {
      let ok;
      if (item.type === 'activity') {
        ok = await run('reviewActivity', { id: item.request.id, requestRevision: item.request.revision, status: decision, mode: fields.get('mode') ?? item.request.mode, reason }, `Aktivitas ${labels[decision].toLowerCase()}. Rekap diperbarui.`);
      } else if (decision === 'DONE') {
        const sourceKey = fields.get('sourceKey');
        const dates = fields.getAll('date');
        const resolution = sourceKey ? { sourceKey } : {
          dates, label: fields.get('label'), mode: fields.get('mode'), kind: fields.get('kind'),
          delivery: fields.get('delivery'), students: Number(fields.get('students')),
        };
        const response = sourceKey ? 'Koreksi disetujui pada aktivitas yang sudah tercatat.' : `Koreksi disetujui. Sesi tercatat untuk ${dates.join(', ')}.`;
        ok = await run('reviewCorrection', { id: item.request.id, status: decision, reason: response, resolution }, response);
      } else {
        ok = await run('reviewCorrection', { id: item.request.id, status: 'REJECTED', reason }, 'Koreksi ditolak.');
      }
      if (ok) setRevise(false);
      return ok;
    }} />}
  </article>;
}

export function RecipientSubmissions({ items, period, slip, ...actions }: Omit<CardProps, 'item' | 'draft'> & {
  items: Submission[]; period: PeriodDocument; slip: Slip;
}) {
  const pending = items.filter(i => needsReview(i.request));
  const history = items.filter(i => !needsReview(i.request));
  function render(item: Submission) {
    return <SubmissionCard key={`${item.type}:${item.request.id}:${'revision' in item.request ? item.request.revision : item.request.status}`}
      {...actions} sessions={slip.lines.filter(l => attendanceKinds.has(l.kind) && (!l.summary || l.quantity > 0))}
      draft={period.status === 'DRAFT'} item={item} impact={submissionImpact(item, period, slip)} />;
  }
  if (!items.length) return null;
  return <section className={ui.list} aria-label="Pengajuan penerima">
    <h3>Pengajuan ({items.length})</h3>
    {pending.map(render)}
    {!!history.length && <details className={ui.history} open={!pending.length}>
      <summary>Riwayat pengajuan ({history.length})</summary>{history.map(render)}
    </details>}
  </section>;
}
