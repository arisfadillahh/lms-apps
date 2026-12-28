'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { currentPeriod, wibDate } from '@/lib/payroll/model';
import { payrollCategory } from '@/lib/payroll/presentation';
import { suggestedDates } from '@/lib/payroll/submissions';
import styles from './PayrollAdmin.module.css';
import ui from './PayrollSubmissions.module.css';

export type SessionOption = { key: string; label: string; date: string; kind: string };

export function CorrectionApproval({ message, sessions }: { message: string; sessions: SessionOption[] }) {
  const [existing, setExisting] = useState(false);
  const [dates, setDates] = useState(() => {
    const found = suggestedDates(message);
    return found.length ? found : [''];
  });
  const today = wibDate(new Date());
  return <>
    <label className={styles.field}>Tindakan di rincian
      <select className={styles.select} value={existing ? 'existing' : 'new'} onChange={e => setExisting(e.target.value === 'existing')}>
        <option value="new">Tambahkan sesi yang terlewat</option>
        <option value="existing" disabled={!sessions.length}>Gunakan sesi yang sudah tercatat</option>
      </select>
    </label>
    {existing ? <label className={styles.field}>Sesi yang sudah diperbaiki
      <select className={styles.select} name="sourceKey" defaultValue="" required>
        <option value="" disabled>Pilih sesi tanpa menambah hitungan</option>
        {sessions.map(s => <option key={s.key} value={s.key}>{s.date ? wibDate(s.date) : 'Rekap'} · {s.label} · {payrollCategory(s.kind)}</option>)}
      </select>
    </label> : <>
      <label className={styles.field}>Nama kegiatan<Input required name="label" maxLength={160} placeholder="Nama kelas atau kegiatan" /></label>
      <div className={ui.fields}>
        <label className={styles.field}>Jenis aktivitas
          <select name="kind" className={styles.select} defaultValue="" required>
            <option value="" disabled>Pilih jenis</option>
            {['WEEKLY','EKSKUL','TRIAL','EVENT','TRAINING_ONLINE','TRAINING_OFFLINE','OBSERVATION_ONLINE','OBSERVATION_OFFLINE'].map(k => <option key={k} value={k}>{payrollCategory(k)}</option>)}
          </select>
        </label>
        <label className={styles.field}>Mode penugasan
          <select name="mode" className={styles.select} defaultValue="" required>
            <option value="" disabled>Pilih mode</option><option value="MITRA">Mitra</option><option value="FULLTIME">Fulltime</option>
          </select>
        </label>
        <label className={styles.field}>Pelaksanaan
          <select name="delivery" className={styles.select}><option value="ONLINE">Online</option><option value="OFFLINE">Offline</option></select>
        </label>
        <label className={styles.field}>Jumlah anak<Input type="number" min="1" max="500" defaultValue="1" required name="students" /></label>
      </div>
      <p className={ui.meta}>Periksa tanggal dari pesan coach. Setiap tanggal menambah satu sesi dengan rincian di atas.</p>
      {dates.map((day, i) => <div key={i} className={ui.actions}>
        <label className={styles.field}>Tanggal sesi {i + 1}
          <Input name="date" type="date" min="2020-01-01" max={today} required value={day}
            onChange={e => setDates(dates.map((v, index) => i === index ? e.target.value : v))} />
        </label>
        {day && day >= '2020-01-01' && day <= today && <span className={ui.meta}>Periode {currentPeriod(new Date(day)).id}</span>}
        {dates.length > 1 && <Button variant="ghost" size="sm" type="button" onClick={() => setDates(dates.filter((_, index) => i !== index))}>Hapus</Button>}
      </div>)}
      {dates.length < 31 && <div><Button type="button" variant="outline" size="sm" onClick={() => setDates([...dates, ''])}>Tambah tanggal</Button></div>}
    </>}
  </>;
}
