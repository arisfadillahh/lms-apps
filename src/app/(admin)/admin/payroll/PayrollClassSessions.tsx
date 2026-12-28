'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, BookOpen, Box, CalendarDays, CheckCircle2, ChevronDown, ChevronRight, CircleSlash,
  Code2, Compass, Layers, Monitor, Pencil, Rocket, RotateCcw, Search, SlidersHorizontal, Users, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { type PayrollLine, type Slip } from '@/lib/payroll/model';
import { dateWib, rupiah } from '@/lib/payroll/presentation';
import { classKinds, emptyFilters, filterSessions, groupSessions, initialFilters, needsReview, sessionFee,
  type ClassSession, type SessionFilters, type SessionScope } from '@/lib/payroll/classSessions';
import { attendanceStatusLabel } from '@/lib/payroll/studentAttendanceState';
import s from './PayrollClassSessions.module.css';

const modes = { MITRA: 'Mitra', FULLTIME: 'Fulltime' };
const studentLabel = (n?: number) => n === undefined ? 'Jumlah belum tersedia' : `${n} anak`;
const deliveryLabel = (r: ClassSession) => r.delivery === 'ONLINE' ? 'Online' : r.delivery === 'OFFLINE' ? 'Offline' : '';
function feeLabel(rows: ClassSession[], amount: number) {
  if (amount) return rupiah(amount);
  if (rows.some(r => r.salary)) return 'Gaji pokok';
  if (rows.some(r => r.status === needsReview)) return 'Belum dihitung';
  if (rows.every(r => r.status === 'Dibatalkan')) return 'Dibatalkan';
  return rupiah(0);
}
function Fee({ rows }: { rows: ClassSession[] }) {
  const amount = sessionFee(rows);
  return <span className={s.fee} data-label={!amount}>{feeLabel(rows, amount)}</span>;
}

function Mode({ row }: { row: ClassSession }) {
  return <span className={s.mode} data-mode={row.mode}>{row.mode ? modes[row.mode] : '—'}</span>;
}
function Status({ row }: { row: ClassSession }) {
  const Icon = row.status === 'Normal' ? CheckCircle2 : row.status === needsReview ? AlertTriangle : row.status === 'Dikoreksi' ? Pencil : CircleSlash;
  return <span className={s.status} data-status={row.status}><Icon />{row.status}</span>;
}
function ClassName({ rows, dated = false }: { rows: ClassSession[]; dated?: boolean }) {
  const row = rows[0];
  const Icon = row.line.kind === 'TRIAL' ? Rocket : row.line.kind === 'EKSKUL' ? BookOpen
    : row.mode === 'FULLTIME' ? Code2 : row.delivery === 'OFFLINE' ? Compass : Box;
  const counts = [...new Set(rows.map(r => r.students))].sort((a,b) => (a ?? 0) - (b ?? 0));
  const kind = classKinds[row.line.kind];
  const pupils = counts.length === 1 ? studentLabel(counts[0])
    : counts.length === 2 && counts[0] !== undefined && counts[1] === counts[0] + 1 ? `${counts.join('–')} anak` : 'Jumlah bervariasi';
  return <span className={s.name}>
    <span className={s.symbol} data-color={row.line.kind === 'EKSKUL' ? 'amber' : row.mode === 'FULLTIME' ? 'purple' : row.delivery === 'OFFLINE' ? 'blue' : 'teal'}><Icon /></span>
    <span>
      <strong>{row.name}{!dated && rows.some(r => r.status === needsReview) && <AlertTriangle aria-label="Perlu dicek" className={s.flag} />}</strong>
      <span className={s.meta}>
        <span className={s.mobile}><Mode row={row} /> · </span>
        {[row.line.kind !== 'WEEKLY' && !row.name.toLowerCase().includes(kind.toLowerCase()) && kind, deliveryLabel(row), pupils].filter(Boolean).join(' · ')}
      </span>
      {dated && <span className={s.mobile}><Status row={row} /></span>}
    </span>
  </span>;
}

function SessionInfo({ row, busy, correct }: { row: ClassSession; busy: boolean; correct?: (line: PayrollLine) => void }) {
  const { line } = row;
  const notes = [attendanceStatusLabel(line), line.details.includes('Coach pengganti') && 'Coach pengganti',
    line.override_reason, row.isManual && line.label.slice(row.name.length).replace(/^ — /,'')].filter(Boolean);
  return <section className={s.info} aria-label="Detail sesi">
    <ClassName rows={[row]} />
    <dl>
      <div><dt>{row.isManual ? 'Tanggal' : 'Waktu'}</dt><dd>{!row.day || row.isManual ? row.longDate : dateWib(line.date) + ' WIB'}</dd></div>
      <div><dt>Jenis kelas</dt><dd>{[classKinds[line.kind], deliveryLabel(row)].filter(Boolean).join(' · ')}</dd></div>
      <div><dt>Mode mengajar</dt><dd><Mode row={row} /></dd></div>
      <div><dt>Jumlah anak</dt><dd>{studentLabel(row.students)}</dd></div>
      {line.attendance_recorded !== undefined && line.attendance_expected !== undefined && line.attendance_present !== undefined && <div><dt>Absensi terisi</dt><dd>{line.attendance_recorded} dari {line.attendance_expected} · {line.attendance_present} hadir</dd></div>}
      <div><dt>Status</dt><dd><Status row={row} /></dd></div>
      <div><dt>Fee sesi</dt><dd>{row.salary ? 'Termasuk gaji pokok' : feeLabel([row], line.amount)}</dd></div>
    </dl>
    {notes.length > 0 && <div className={s.note}><strong>Catatan sesi</strong><p>{notes.join(' · ')}</p></div>}
    {correct && <Button disabled={busy} onClick={() => correct(line)}><Pencil />Koreksi sesi</Button>}
  </section>;
}

type Props = {
  rows: ClassSession[]; slip: Slip; scope: SessionScope; busy: boolean;
  selected?: ClassSession; inspect: (key: string) => void; correct?: (line: PayrollLine) => void;
};

export default function PayrollClassSessions({ rows, slip, scope, selected, inspect, correct, busy }: Props) {
  const [filters, setFilters] = useState(() => initialFilters(rows, scope, slip));
  const [more, setMore] = useState(Boolean(filters.kind || filters.delivery));
  const [dated, setDated] = useState(false);
  const [opened, setOpened] = useState<string | null | undefined>(undefined);
  const list = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const { visible, tabs, pending } = filterSessions(rows, filters);
  const classes = groupSessions(visible, 'group');
  const active = Object.values(filters).some(Boolean);
  const openGroup = opened === undefined && active && (classes.size === 1 || filters.status === needsReview) ? classes.keys().next().value : opened;
  const amount = sessionFee(visible);
  const withFee = visible.filter(r => r.line.amount > 0).length;
  const salaryCount = visible.filter(r => r.salary).length;

  useEffect(() => {
    if (!selected && trigger.current) {
      (trigger.current.isConnected ? trigger.current : list.current)?.focus();
      trigger.current = null;
    }
  }, [selected]);

  function change(next: SessionFilters) {
    setFilters(next);
    setOpened(undefined);
    list.current?.scrollTo(0,0);
  }
  function reset() { change(emptyFilters); setMore(false); }
  function select(field: 'children' | 'status' | 'kind' | 'delivery', label: string, icon: ReactNode, options: ReactNode) {
    return <label className={s.field} data-active={!!filters[field]}>{icon}
      <select aria-label={label} value={filters[field]} onChange={e => change({ ...filters, [field]: e.target.value, ...(field === 'children' && { useSummaryCount: false }) })}>
        <option value="">{label}</option>{options}
      </select><ChevronDown />
    </label>;
  }
  function session(row: ClassSession) {
    return <button type="button" key={row.line.key} className={dated ? s.session : s.child}
      onClick={e => { trigger.current = e.currentTarget; inspect(row.line.key); }}>
      {dated ? <><ClassName rows={[row]} dated /><Mode row={row} /></> : <>
        <span>{row.shortDate}</span><span>{studentLabel(row.students)}</span>
      </>}
      <Status row={row} /><Fee rows={[row]} /><ChevronRight />
    </button>;
  }
  function course(group: ClassSession[], key: string) {
    const expanded = key === openGroup;
    return <div className={s.group} data-open={expanded} key={key}>
      <button type="button" className={s.course} aria-expanded={expanded} onClick={e => {
        const element = e.currentTarget.parentElement;
        setOpened(expanded ? null : key);
        if (!expanded) requestAnimationFrame(() => element?.scrollIntoView({ block: 'nearest' }));
      }}>
        <ClassName rows={group} /><Mode row={group[0]} /><span className={s.num}>{group.length} sesi</span>
        <Fee rows={group} /><ChevronDown />
      </button>
      {expanded && group.map(session)}
    </div>;
  }

  return <>
    {selected && <SessionInfo row={selected} busy={busy} correct={correct} />}
    <section className={s.browser} hidden={!!selected} aria-label="Daftar sesi">
      <nav className={s.tabs} aria-label="Mode mengajar per sesi">
        {['','MITRA','FULLTIME'].map(mode => <button type="button" key={mode} className={s.tab}
          aria-pressed={filters.mode === mode} onClick={() => change({ ...filters, mode })}>
          {mode ? modes[mode as keyof typeof modes] : 'Semua'} <span>{mode ? tabs.filter(r => r.mode === mode).length : tabs.length}</span>
        </button>)}
        {(pending > 0 || filters.status === needsReview) && <button type="button" className={s.urgent}
          aria-label={`Perlu dicek ${pending}`} aria-pressed={filters.status === needsReview}
          onClick={() => change({ ...filters, status: filters.status === needsReview ? '' : needsReview })}>
          <AlertTriangle /><span className={s.desktop}>Perlu dicek</span><span className={s.mobile}>Cek</span> {pending}
        </button>}
      </nav>
      <div className={s.filters}>
        <div className={`${s.field} ${s.search}`}><Search />
          <input aria-label="Cari kelas atau tanggal" placeholder="Cari kelas atau tanggal…" value={filters.query}
            onChange={e => change({ ...filters, query: e.target.value })} />
          {filters.query && <button type="button" aria-label="Hapus pencarian" onClick={() => change({ ...filters, query: '' })}><X /></button>}
        </div>
        {select('children', 'Jumlah anak', <Users />, <>
          {['1','2','3+'].map(n => <option key={n} value={n}>{n} anak</option>)}
          {rows.some(r => r.students === 0) && <option value="0">0 anak</option>}
          {filters.children === 'unknown' && <option value="unknown">Tak tercatat</option>}
          {Number(filters.children) >= 3 && <option value={filters.children}>{filters.children} anak</option>}
        </>)}
        {select('status', 'Semua status', <CheckCircle2 />, ['Normal', 'Dikoreksi', needsReview, 'Dibatalkan', 'Tidak hadir', 'Dikecualikan'].map(text => <option key={text}>{text}</option>))}
        <button className={s.more} aria-label="Filter jenis kelas dan pelaksanaan" aria-expanded={more}
          data-active={!!(filters.kind || filters.delivery)} onClick={() => setMore(!more)}><SlidersHorizontal /></button>
      </div>
      {more && <div className={s.extra}>
        {select('kind', 'Jenis kelas', <BookOpen />, Object.entries(classKinds).map(([key,name]) => <option value={key} key={key}>{name}</option>))}
        {select('delivery', 'Pelaksanaan', <Monitor />, <><option value="ONLINE">Online</option><option value="OFFLINE">Offline</option>
          {rows.some(r => !r.delivery) && <option value="unknown">Tak tercatat</option>}</>)}
      </div>}
      <div className={s.results}>
        <span role="status">{active ? `${visible.length} dari ${rows.length} sesi` : `${classes.size} kelas · ${rows.length} sesi`}</span>
        {active && <button className={s.reset} onClick={reset}><RotateCcw />Reset</button>}
        <div className={s.switcher} role="group" aria-label="Susunan daftar">
          <button aria-pressed={!dated} onClick={() => setDated(false)}><Layers />Per kelas</button>
          <button aria-pressed={dated} onClick={() => setDated(true)}><CalendarDays />Per tanggal</button>
        </div>
      </div>
      {!dated && !!visible.length && <div className={s.headings}><span>Nama kelas</span><span>Mode</span><span>Sesi</span><span>Fee tambahan</span></div>}
      <div className={s.list} ref={list} tabIndex={0} role="region" aria-label="Sesi kelas">
        {!visible.length ? <div className={s.empty}><Search /><strong>Tidak ada sesi yang cocok</strong>
          {active && <button className={s.reset} onClick={reset}>Hapus semua filter</button>}</div>
          : dated ? Array.from(groupSessions(visible, 'day'), ([day, group]) => <div key={day}>
            <h3 className={s.date}>{group[0].longDate}</h3>{group.map(session)}</div>)
            : Array.from(classes, ([key, group]) => course(group,key))}
      </div>
      <footer className={s.total}>
        <div><strong>{active ? 'Fee sesuai filter' : 'Total fee kelas'}</strong>
          <p>{!visible.length ? 'Tidak ada sesi yang ditampilkan.' : [
            withFee ? `${withFee} sesi dengan fee tambahan.` : '',
            salaryCount ? `${salaryCount} sesi termasuk gaji pokok.` : '',
            filters.status === 'Normal' ? 'Sesi tanpa koreksi.' : '',
            !withFee && !salaryCount ? 'Tidak ada fee yang tercatat.' : '',
          ].filter(Boolean).join(' ')}</p>
        </div>
        <strong>{amount ? rupiah(amount) : '—'}</strong>
      </footer>
    </section>
  </>;
}
