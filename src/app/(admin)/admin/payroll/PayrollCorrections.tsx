'use client';
import { useState } from 'react';
import type { AttendancePeriodView } from '@/lib/payroll/attendanceView';
import { needsReview } from '@/lib/payroll/submissions';
import { SubmissionCard, type RunReview } from './PayrollSubmissions';
import styles from './PayrollAdmin.module.css';

export default function PayrollCorrections({ period, admins, coaches, busy, run, inspect, people }: {
  period: AttendancePeriodView | null; admins: { id: string; username: string }[];
  coaches: { id: string; full_name: string }[]; busy: boolean; run: RunReview;
  inspect: (userId: string) => void; people: { id: string; user_id: string | null }[];
}) {
  const [filter, setFilter] = useState('OPEN');
  if (!period) return <p>Buat periode terlebih dahulu.</p>;
  const pending = period.corrections.filter(needsReview);
  const requests = filter === 'OPEN' ? pending : period.corrections.filter(r => filter === 'ALL' || filter === r.status);
  return <section className={styles.panel}>
    <div className={styles.toolbar}>
      <label className={styles.field}>Status koreksi
        <select className={styles.select} value={filter} disabled={busy} onChange={e => setFilter(e.target.value)}>
          <option value="OPEN">Perlu ditangani ({pending.length})</option>
          <option value="DONE">Disetujui / selesai</option><option value="REJECTED">Ditolak</option><option value="ALL">Semua pengajuan</option>
        </select>
      </label>
      <label className={styles.field}>PIC periode
        <select aria-label="PIC periode" className={styles.select} disabled={busy} value={period.pic_id ?? ''} onChange={e => { void run('assignPic', { userId: e.target.value }); }}>
          <option value="" disabled>Pilih penanggung jawab</option>
          {admins.map(a => <option key={a.id} value={a.id}>{a.username}</option>)}
        </select>
      </label>
    </div>
    <p className={styles.muted}>Setujui untuk memasukkan sesi ke rincian atau pilih sesi yang sudah tercatat. Jika ditolak, coach akan menerima alasannya.</p>
    {!requests.length && <p className={styles.muted}>{filter === 'OPEN' ? 'Tidak ada koreksi yang menunggu. Pilih Semua pengajuan untuk melihat riwayat.' : 'Tidak ada koreksi dengan status ini.'}</p>}
    {requests.map(request => <SubmissionCard key={`${request.id}:${request.status}`} item={{ type: 'correction', request }}
      coach={coaches.find(c => c.id === request.user_id)?.full_name ?? 'Coach'} busy={busy} draft={period.status === 'DRAFT'}
      run={run} inspect={() => inspect(request.user_id)} sessions={period.activities.filter(a => a.profile_id === people.find(c => c.user_id === request.user_id)?.id)} />)}
  </section>;
}
