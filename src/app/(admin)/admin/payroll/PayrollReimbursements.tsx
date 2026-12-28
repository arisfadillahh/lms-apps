'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ExternalLink, ReceiptText, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { dateWib, rupiah } from '@/lib/payroll/presentation';
import { DecisionForm } from './PayrollSubmissions';
import type { Reimbursement } from '@/lib/payroll/submissions';
import shared from './PayrollAdmin.module.css';
import styles from './PayrollReimbursements.module.css';

const labels = { PENDING: 'Menunggu', APPROVED: 'Disetujui', REJECTED: 'Ditolak' };

export function useReimbursements(periodId: string) {
  const [target, setTarget] = useState<string | null>(null);
  const [requests, setRequests] = useState<Reimbursement[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const current = ++sequence.current;
    setLoading(true); setLoadError('');
    try {
      const response = await fetch(`/api/admin/payroll/reimbursements?period=${encodeURIComponent(periodId)}`, { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Gagal memuat reimbursement.');
      if (current === sequence.current) setRequests(body.requests);
    } catch (cause) {
      if (current === sequence.current) {
        setRequests([]);
        setLoadError(cause instanceof Error ? cause.message : 'Gagal memuat reimbursement.');
      }
    } finally { if (current === sequence.current) setLoading(false); }
  }, [periodId]);
  useEffect(() => {
    setTarget(null); setRequests([]);
    if (periodId) void load();
    return () => { sequence.current++; };
  }, [load]);
  const current = requests.filter(r => r.periodId === periodId);
  return { periodId, requests: current, pending: current.filter(r => r.status === 'PENDING').length, loading, loadError, load, target, setTarget };
}

export default function PayrollReimbursements({ data, canReview, onChanged }: {
  data: ReturnType<typeof useReimbursements>; canReview: boolean; onChanged: () => Promise<void>;
}) {
  const { periodId, requests, pending, loading, loadError, load, target, setTarget } = data;
  const [status, setStatus] = useState('PENDING'), [busy, setBusy] = useState(false);
  const [error, setError] = useState(''), [message, setMessage] = useState('');
  const [revise, setRevise] = useState(false);
  const request = requests.find(item => item.id === target);
  const visible = requests.filter(item => status === 'ALL' || item.status === status);
  function choose(id: string | null) {
    if (!id) setStatus('PENDING');
    setTarget(id); setRevise(false); setError(''); setMessage('');
  }
  async function review(decision: string, reason: string) {
    if (!request || !canReview || busy) return false;
    setBusy(true); setError(''); setMessage('');
    let saved = false;
    try {
      const response = await fetch('/api/admin/payroll/reimbursements', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: request.id, revision: request.revision, status: decision, reason: reason.trim() }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Keputusan belum tersimpan.');
      saved = true;
      setTarget('all'); setRevise(false);
      await Promise.all([load(), onChanged()]);
      setMessage(decision === 'APPROVED' ? 'Reimbursement disetujui. Rekap diperbarui.' : 'Reimbursement ditolak. Rekap diperbarui.');
      return true;
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : 'Coba muat ulang halaman.';
      setError(saved ? `Keputusan tersimpan. Rekap belum berhasil diperbarui; klik Perbarui rekap. ${detail}` : detail);
      if (!saved) { setRevise(false); await load(); }
      return saved;
    } finally { setBusy(false); }
  }
  return <>
    <Button size="sm" variant="outline" onClick={() => { choose('all'); void load(); }}><ReceiptText aria-hidden="true" />Reimbursement</Button>
    {!target && loadError && <p role="alert" className={styles.error}>{loadError}</p>}
    <Dialog open={target !== null} onOpenChange={value => { if (!busy && !value) choose(null); }}>
      <DialogContent className={`${shared.modal} ${styles.modal}`}>
        <DialogHeader className={shared.modalHeader}><DialogTitle>Reimbursement</DialogTitle><DialogDescription>Periode {periodId} · Admin atau finance memeriksa bukti sebelum masuk payroll.</DialogDescription></DialogHeader>
        <div className={`${shared.modalBody} ${styles.body}`}>
          {(error || loadError) && <p role="alert" className={styles.error}>{error || loadError}</p>}{message && <p role="status" className={styles.success}>{message}</p>}
          {request ? <div className={styles.review}>
            <Button size="sm" variant="ghost" className={styles.back} disabled={busy} onClick={() => { choose('all'); }}><ArrowLeft aria-hidden="true" />Daftar pengajuan</Button>
            <div className={styles.summary}><div><p>{request.recipientName}</p><h2>{request.title}</h2><span>{dateWib(request.submittedAt)} WIB · {labels[request.status]}</span></div><strong>{rupiah(request.amount)}</strong></div>
            <a className={styles.evidence} href={request.evidenceUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><ExternalLink aria-hidden="true" />Lihat foto bukti<span>Buka ukuran penuh</span></a>
            {request.reviewNote && <p className={styles.reviewNote}><strong>Keputusan sebelumnya</strong>{request.reviewNote}</p>}
            {!canReview ? <p className={styles.hint}>Buka revisi periode untuk mengubah keputusan.</p>
              : request.status === 'PENDING' || revise
                ? <DecisionForm cancel={() => setRevise(false)} key={`${request.id}:${request.revision}`} busy={busy} item={{ type: 'reimbursement', request }} submit={review} />
                : <Button variant="outline" onClick={() => setRevise(true)}>Ubah keputusan</Button>}
          </div> : <>
            <div className={styles.toolbar}><label htmlFor="reimbursement-filter">Status<select id="reimbursement-filter" aria-label="Status" value={status} disabled={busy} onChange={event => setStatus(event.target.value)}><option value="PENDING">Menunggu ({pending})</option><option value="APPROVED">Disetujui</option><option value="REJECTED">Ditolak</option><option value="ALL">Semua pengajuan</option></select></label><Button size="sm" variant="ghost" aria-label="Muat ulang reimbursement" disabled={loading || busy} onClick={() => { setError(''); void load(); }}><RefreshCw aria-hidden="true" /></Button></div>
            {loading ? <p role="status" className={styles.empty}>Memuat pengajuan…</p> : visible.length ? <ul className={styles.list}>{visible.map(item => <li key={item.id}><div><strong>{item.recipientName}</strong><p>{item.title}</p><span>{labels[item.status]} · {dateWib(item.submittedAt)} WIB</span></div><div className={styles.itemAction}><strong>{rupiah(item.amount)}</strong><Button size="sm" variant="outline" disabled={busy} onClick={() => choose(item.id)}>{canReview ? 'Tinjau' : 'Lihat detail'}</Button></div></li>)}</ul> : <div className={styles.empty}><ReceiptText aria-hidden="true" /><p>{status === 'PENDING' ? 'Tidak ada pengajuan yang menunggu pemeriksaan.' : 'Belum ada pengajuan dengan status ini.'}</p></div>}
          </>}
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
