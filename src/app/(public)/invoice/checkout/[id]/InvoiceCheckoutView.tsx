'use client';

import { useState } from 'react';
import Image from 'next/image';
import { CheckCircle2, ShieldCheck, ReceiptText, RefreshCw, Copy, ArrowRight, CreditCard, AlertCircle, LockKeyhole, Download } from 'lucide-react';
import { calculateInvoicePaymentAdminFee, type PublicInvoicePaymentOption } from '@/lib/invoicePaymentMethods';
import { checkoutSelectedTotal, defaultCheckoutSelection, type CheckoutInvoice } from '@/lib/invoiceCheckout';
import styles from './checkout.module.css';

export interface CheckoutViewData {
  invoices: CheckoutInvoice[]; options: PublicInvoicePaymentOption[]; enabled: boolean; reservedElsewhere: string[];
  active: Array<{ orderId: string; state: string; invoiceIds: string[]; total: number; adminFee: number; payment: {
    method: string; label: string; baseAmount: number; adminFee: number; total: number; feeLabel: string;
    bank: string | null; vaNumber: string | null; billerCode: string | null; billKey: string | null; qrImageUrl: string | null;
  } | null }>;
}
const money = (n: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n);

function payableInvoices(data: CheckoutViewData): CheckoutInvoice[] {
  const reserved = new Set([...data.reservedElsewhere, ...data.active.flatMap(order => order.invoiceIds)]);
  return data.invoices.filter(invoice => invoice.status !== 'PAID' && !reserved.has(invoice.id));
}

export default function InvoiceCheckoutView({ id, token, initialData }: { id: string; token: string; initialData: CheckoutViewData }) {
  const [data, setData] = useState(initialData);
  const [selected, setSelected] = useState(() => defaultCheckoutSelection(payableInvoices(initialData)));
  const [method, setMethod] = useState(initialData.options[0]?.code ?? 'qris');
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const allPaid = data.invoices.every(i => i.status === 'PAID');
  const payable = payableInvoices(data);
  const payableIds = new Set(payable.map(invoice => invoice.id));
  let base = 0;
  try { base = checkoutSelectedTotal(payable, selected); } catch { /* no valid selection */ }
  const option = data.options.find(o => o.code === method);
  const fee = option ? calculateInvoicePaymentAdminFee(base, option) : 0;
  function applyFreshData(fresh: CheckoutViewData, releasedIds: string[] = []) {
    const freshPayableIds = new Set(payableInvoices(fresh).map(invoice => invoice.id));
    setData(fresh);
    setSelected(current => [...new Set([...current, ...releasedIds])].filter(id => freshPayableIds.has(id)));
  }
  async function action(payload?: Record<string, unknown>) {
    setBusy(true); setMessage('');
    try {
      const response = await fetch(`/api/invoice-checkouts/${id}${payload ? '' : `?t=${encodeURIComponent(token)}`}`, payload ? {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, token }),
      } : { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Permintaan gagal.');
      const fresh = result as CheckoutViewData;
      const cancelled = payload?.action === 'cancel' && !fresh.active.some(order => order.orderId === payload.orderId);
      applyFreshData(fresh, cancelled ? data.active.find(order => order.orderId === payload.orderId)?.invoiceIds : []);
      if (cancelled) setMessage('Instruksi sudah selesai. Periksa pilihan dan status tagihan.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Gagal memuat status.');
      // A charge timeout may have reserved an order. Refresh read-only so controls
      // remain locked even when the provider request's response was lost.
      if (payload?.action === 'pay') {
        const response = await fetch(`/api/invoice-checkouts/${id}?t=${encodeURIComponent(token)}`, { cache: 'no-store' }).catch(() => null);
        if (response?.ok) applyFreshData(await response.json() as CheckoutViewData);
      }
    } finally { setBusy(false); }
  }
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); setMessage('Nomor pembayaran disalin.'); }
    catch { setMessage('Tidak dapat menyalin otomatis. Pilih dan salin nomor yang tampil.'); }
  }
  return <main className={styles.page} data-awaiting-payment={payable.length > 0}>
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.brand} role="img" aria-label="Clevio Innovator Camp">
          <Image className={styles.logoLight} src="/logo/innovator-camp-logo-dark.png" alt="" aria-hidden="true" width={152} height={54} sizes="152px" priority />
          <Image className={styles.logoDark} src="/logo/innovator-camp-logo-light.png" alt="" aria-hidden="true" width={152} height={54} sizes="152px" priority />
        </div>
        <span className={styles.headerBadge}><ShieldCheck size={16} aria-hidden="true" /> Pembayaran kelas</span>
      </header>
      <section className={styles.intro}>
        <p className={styles.eyebrow}><ReceiptText size={16} aria-hidden="true" /> TAGIHAN KELAS</p>
        <h1>{allPaid ? 'Semua tagihan sudah lunas' : 'Pilih tagihan yang ingin dibayar'}</h1>
        <p>{allPaid ? 'Terima kasih. Tidak ada pembayaran lagi untuk daftar ini.' : 'Anda boleh membayar satu tagihan dahulu atau beberapa sekaligus.'}</p>
        {!allPaid && <ol className={styles.steps} aria-label="Langkah pembayaran"><li><span>1</span> Pilih tagihan</li><li><span>2</span> Buat QR / VA</li><li><span>3</span> Bayar & periksa status</li></ol>}
      </section>
      {message && <div role="status" className={styles.notice}>{message}</div>}
      {!data.enabled && !allPaid && <div role="alert" className={styles.notice}>Pembayaran baru sedang dinonaktifkan. Instruksi aktif tetap dapat diperiksa; hubungi admin untuk bantuan.</div>}
      {data.reservedElsewhere.length > 0 && <div role="alert" className={styles.notice}>Tagihan dengan instruksi aktif di link lain bisa dibayar melalui link tersebut. Tagihan lainnya tetap bisa dipilih di sini.</div>}
      <div className={styles.workspace}>
      <section className={styles.card} aria-label="Daftar tagihan">
        <div className={styles.cardTitle}><div><h2><ReceiptText size={19} aria-hidden="true" /> Rincian tagihan</h2><p>{data.invoices.length} tagihan dalam daftar ini</p></div>{payable.length > 0 && <button type="button" disabled={busy} onClick={() => setSelected(defaultCheckoutSelection(payable))}>Pilih semua</button>}</div>
        <div className={styles.invoiceList}>
        {data.invoices.map(invoice => <label key={invoice.id} className={styles.invoice} data-selected={selected.includes(invoice.id) && invoice.status !== 'PAID'} data-paid={invoice.status === 'PAID'}>
          <input type="checkbox" aria-label={`Bayar ${invoice.periodLabel} ${invoice.invoice_number}`} checked={selected.includes(invoice.id)} disabled={busy || !payableIds.has(invoice.id)} onChange={e => setSelected(e.target.checked ? [...selected, invoice.id] : selected.filter(x => x !== invoice.id))} />
          <span className={styles.invoiceText}><strong>{invoice.periodLabel}</strong><small>{invoice.invoice_number}</small><small>{invoice.coderNames.join(', ')}</small>
            <span className={invoice.status === 'PAID' ? styles.paid : styles.unpaid}>{invoice.status === 'PAID' ? 'Lunas' : invoice.status === 'OVERDUE' ? 'Menunggak' : 'Belum lunas'}</span>
            {invoice.status !== 'PAID' && !payableIds.has(invoice.id) && <small>Instruksi pembayaran aktif</small>}
          </span><strong className={styles.amount}>{money(invoice.total_amount)}</strong>
        </label>)}
        </div>
        <p className={styles.listNote}><ShieldCheck size={16} aria-hidden="true" /> Invoice tetap terpisah. Hanya tagihan yang Anda pilih yang akan dibayar.</p>
      </section>
      <div className={styles.paymentColumn}>
      {payable.length > 0 && <section className={styles.card}>
        <h2><CreditCard size={20} aria-hidden="true" /> Metode pembayaran</h2>
        <label className={styles.fieldLabel} htmlFor="payment-method">Pilih QRIS atau bank</label>
        <select id="payment-method" value={method} disabled={busy} onChange={e => setMethod(e.target.value as typeof method)}>
          {data.options.map(o => <option key={o.code} value={o.code}>{o.label}</option>)}
        </select>
        <p className={styles.hint}>{option?.description}</p>
        <div className={styles.summary} aria-live="polite"><span>Tagihan terpilih ({selected.length})</span><strong>{money(base)}</strong><span>Biaya admin transaksi</span><strong>{money(fee)}</strong></div>
        <p className={styles.hint}>Biaya admin berlaku satu kali untuk transaksi ini. Pilihan tagihan dikunci setelah instruksi dibuat.</p>
      </section>}
      {data.active.map(active => <section key={active.orderId} className={styles.card} aria-label="Instruksi pembayaran">
        <p className={styles.instructionBadge}><LockKeyhole size={14} aria-hidden="true" /> Pilihan tagihan dikunci</p>
        <h2>{active.state === 'REVIEW' ? <AlertCircle size={20} aria-hidden="true" /> : <CreditCard size={20} aria-hidden="true" />}{active.state === 'REVIEW' ? 'Pembayaran perlu pemeriksaan admin' : active.payment?.label ?? 'Instruksi sedang dikonfirmasi'}</h2>
        <p>{data.invoices.filter(invoice => active.invoiceIds.includes(invoice.id)).map(invoice => invoice.periodLabel).join(', ')}</p>
        {active.state === 'REVIEW' ? <p>Jangan membayar ulang. Admin perlu memeriksa kecocokan pembayaran dan periode belajar.</p> : active.payment ? <>
          <p>Bayar tepat sejumlah <strong>{money(active.total)}</strong>, termasuk biaya admin {money(active.adminFee)}.</p>
          {active.payment.qrImageUrl && <><p>Scan dengan mobile banking atau dompet digital yang mendukung QRIS.</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={styles.qr} src={active.payment.qrImageUrl} alt="QRIS untuk tagihan terpilih" />
            <a className={styles.download} href={active.payment.qrImageUrl} download="qris-tagihan.png"><Download size={16} aria-hidden="true" /> Unduh QRIS</a></>}
          {[['Nomor Virtual Account', active.payment.vaNumber], ['Biller Code', active.payment.billerCode], ['Bill Key', active.payment.billKey]].map(([label, value]) => value ? <div className={styles.copyRow} key={label}><span>{label}<strong>{value}</strong></span><button type="button" onClick={() => copy(value)} aria-label={`Salin ${label}`}><Copy size={18} /></button></div> : null)}
        </> : <p>Jika pembuatan instruksi terputus, jangan membuat transaksi lain. Periksa status atau hubungi admin.</p>}
        <div className={styles.actions}><button type="button" disabled={busy} onClick={() => action({ action: 'refresh', orderId: active.orderId })}><RefreshCw size={16} /> Periksa status</button>
          {active.state !== 'REVIEW' && <button type="button" disabled={busy} onClick={() => { if (window.confirm('Batalkan instruksi pembayaran ini? Pilihan baru hanya dibuka setelah gateway memastikan pembatalan. Jangan lanjutkan jika Anda sudah membayar.')) void action({ action: 'cancel', orderId: active.orderId }); }}>Batalkan & ubah pilihan</button>}</div>
      </section>)}
      {allPaid ? <div className={styles.complete}><CheckCircle2 /> Pembayaran untuk daftar ini telah selesai.</div> : payable.length > 0 && <footer className={styles.footer}><div><small>{selected.length} tagihan · {option?.label}<br />Termasuk biaya admin {money(fee)}</small><strong>{money(base + fee)}</strong></div>
        <button type="button" disabled={busy || !base || !data.enabled} onClick={() => action({ action: 'pay', invoiceIds: selected, method, expectedBase: base })}>{busy ? 'Memproses…' : 'Buat instruksi pembayaran'}<ArrowRight size={18} /></button></footer>}
      </div>
      </div>
      <div className={styles.pageNote}>
      <p className={styles.hint}>Status lunas diperbarui setelah pembayaran dikonfirmasi. Membuka link atau membuat instruksi tidak menambah masa belajar.</p>
      <button className={styles.reload} type="button" disabled={busy} onClick={() => action()}><RefreshCw size={14} aria-hidden="true" /> Muat ulang daftar tagihan</button>
      </div>
    </div>
  </main>;
}
