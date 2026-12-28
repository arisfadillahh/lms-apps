'use client';
import { useState } from 'react';
import type { ActivityRequest } from '@/lib/payroll/activityRequests';
import { needsReview } from '@/lib/payroll/submissions';
import { SubmissionCard, type RunReview } from './PayrollSubmissions';
import styles from './PayrollAdmin.module.css';

export default function PayrollRequests({ requests, coaches, draft, busy, run }: {
  requests: ActivityRequest[]; coaches: { id: string; full_name: string }[]; draft: boolean; busy: boolean; run: RunReview;
}) {
  const [status, setStatus] = useState('PENDING');
  const visible = requests.filter(r => status === 'ALL' || r.status === status);
  return <section className={styles.panel}>
    <div className={styles.toolbar}>
      <label className={styles.field}>Status pengajuan
        <select className={styles.select} value={status} disabled={busy} onChange={e => setStatus(e.target.value)}>
          <option value="PENDING">Menunggu admin ({requests.filter(needsReview).length})</option>
          <option value="APPROVED">Disetujui</option><option value="REJECTED">Ditolak</option><option value="ALL">Semua status</option>
        </select>
      </label>
    </div>
    <p className={styles.muted}>Periksa tanggal, kegiatan dan mode penugasan. Aktivitas yang disetujui akan diproses saat rekap dihitung ulang.</p>
    {visible.map(request => <SubmissionCard key={`${request.id}:${request.revision}`} item={{ type: 'activity', request }}
      coach={coaches.find(c => c.id === request.coach_id)?.full_name ?? 'Coach'} busy={busy} draft={draft} run={run} />)}
    {!visible.length && <p className={styles.muted}>Tidak ada pengajuan dengan filter ini.</p>}
  </section>;
}
