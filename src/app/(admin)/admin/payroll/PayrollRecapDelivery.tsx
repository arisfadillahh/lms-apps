'use client';

import { Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { reimbursementIsOpen } from '@/lib/payroll/reimbursementDeadline';
import type { DeliveryStatus, PayrollPerson, PeriodDocument } from '@/lib/payroll/model';
import styles from './PayrollAdmin.module.css';

type Props = {
  period: PeriodDocument;
  people: PayrollPerson[];
  clock: number;
  busy: boolean;
  send: (kind: 'RECAP' | 'REIMBURSEMENT', ids: string[]) => void;
};

const messageLabels = { RECAP: 'Rekap coach', REIMBURSEMENT: 'Link reimbursement staf' };

function needsDelivery({ status }: { status?: DeliveryStatus }) {
  return !status || status === 'FAILED' || status === 'NO_CONTACT';
}

function summary(rows: { status?: DeliveryStatus }[]) {
  const count = (status: DeliveryStatus) => rows.filter(row => row.status === status).length;
  const parts = [
    [count('SENT'), 'via WA'], [count('LMS_ONLY'), 'di LMS'],
    [rows.filter(needsDelivery).length, 'belum terkirim'],
    [count('SENDING'), 'sedang dikirim'], [count('SIMULATED'), 'simulasi'],
  ];
  return parts.filter(([total]) => total).map(([total, label]) => `${total} ${label}`).join(' · ');
}

export default function PayrollRecapDelivery({ period, people, clock, busy, send }: Props) {
  const rows = people.filter(person => person.active).map(person => {
    const kind = person.kind === 'STAFF' ? 'REIMBURSEMENT' : 'RECAP';
    const key = `${person.id}:period:${kind}`;
    const automatic = period.deliveries[key];
    const manual = period.deliveries[`${key}:MANUAL`];
    const attempts = [automatic, manual];
    const previous = attempts.find(delivery => delivery?.status === 'SENT')
      ?? attempts.find(delivery => delivery?.status === 'LMS_ONLY')
      ?? attempts.find(delivery => delivery?.status === 'SENDING')
      ?? manual ?? automatic;
    return { person, kind, status: previous?.status, error: previous?.error } as const;
  });
  const coaches = rows.filter(row => row.kind === 'RECAP');
  const staff = rows.filter(row => row.kind === 'REIMBURSEMENT');
  const pending = coaches.filter(needsDelivery);
  const extension = period.reimbursement_extension;
  const recipient = rows.find(row => row.person.id === extension?.profile_id)?.person;
  const showLink = recipient && reimbursementIsOpen(period, recipient.id, new Date(clock));
  const linkKey = recipient && `${recipient.id}:period:REIMBURSEMENT`;
  const linkDelivery = linkKey ? period.deliveries[`${linkKey}:MANUAL`] : undefined;
  const linkSending = linkDelivery?.status === 'SENDING' || Boolean(linkKey && period.deliveries[linkKey]?.status === 'SENDING');
  const labels = { SENT: 'Terkirim WA', LMS_ONLY: 'Terkirim di LMS', FAILED: 'Gagal', NO_CONTACT: 'Nomor belum ada', SENDING: 'Sedang dikirim', SIMULATED: 'Simulasi' };

  return <section className={`${styles.panel} ${styles.recapDelivery}`} aria-labelledby="payroll-recap-delivery">
    <div className={styles.recapDeliveryHead}>
      <div>
        <h2 id="payroll-recap-delivery">Pengiriman rekap dan reimbursement</h2>
        <div className={styles.muted} role="status">
          {coaches.length > 0 && <p>{messageLabels.RECAP} · {summary(coaches)}</p>}
          {staff.length > 0 && <p>{messageLabels.REIMBURSEMENT} · {summary(staff)}</p>}
          {!rows.length && <p>Tidak ada penerima aktif.</p>}
        </div>
      </div>
      {pending.length > 0 && <Button size="sm" disabled={busy} onClick={() => send('RECAP', pending.map(row => row.person.id))}>
        <Send aria-hidden="true" /> Kirim rekap ke {pending.length} coach
      </Button>}
    </div>
    {showLink && <div className={styles.recapDeliveryHead}>
      <p className={styles.muted}>Reimbursement susulan · {recipient.name}</p>
      {linkDelivery?.status === 'SENT' || linkDelivery?.status === 'LMS_ONLY'
        ? <strong>{labels[linkDelivery.status]}</strong>
        : <Button size="sm" variant="outline" disabled={busy || linkSending} onClick={() => send('REIMBURSEMENT', [recipient.id])}>Kirim link reimbursement</Button>}
    </div>}
    <details className={styles.disclosure}>
      <summary>Lihat status penerima</summary>
      <ul className={styles.recapDeliveryList}>
        {rows.map(({ person, kind, status, error }) => <li key={person.id}>
          <span>{person.name}<small className={styles.rowmeta}>{messageLabels[kind]}</small>{error && <small className={styles.rowmeta}>{error.replace(/\d{7,}/g, '•••')}</small>}</span>
          <strong>{status ? labels[status] : 'Belum dikirim'}</strong>
        </li>)}
      </ul>
    </details>
  </section>;
}
