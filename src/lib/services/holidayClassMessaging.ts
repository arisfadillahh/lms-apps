import 'server-only';

import { getInvoiceById } from '@/lib/dao/invoicesDao';
import { getSupabaseAdmin } from '@/lib/supabaseServer';
import { holidayInvoiceUrl } from './holidayClassPayment';
import { trialAdminWhatsAppGroup } from './trialClassNotifications';
import type { Invoice } from '@/lib/types/invoice';
import { holidayReminderAllowed } from '@/lib/holidayReminders';

type MessageKind = 'registration_group' | 'invoice_parent' | 'paid_group' | 'paid_parent' | 'reminder_1' | 'reminder_3';
type OutboxRow = { id: number; registration_id: string; kind: MessageKind; attempts: number; claimed_at: string };
type Registration = {
  invoice_id: string;
  created_at?: string | null;
  platform: 'none' | 'own' | 'clevio';
  selections: Array<{ name: string; batch: string; time: string }>;
};

export function holidayWhatsAppMessage(kind: MessageKind, invoice: Invoice, registration: Registration) {
  if (kind !== 'registration_group' && kind !== 'paid_group') {
    const parent = invoice.parent_name?.trim();
    const address = parent ? `Ayah/Bunda ${parent}` : 'Ayah/Bunda';
    const classes = registration.selections.map(s => `• ${s.name} · ${s.batch} · ${s.time} WIB`).join('\n');
    const [year, month, day] = invoice.due_date.slice(0, 10).split('-').map(Number);
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const due = `${day} ${months[month - 1]} ${year} pukul 23.59 WIB`;
    const link = holidayInvoiceUrl(invoice);

    if (kind === 'paid_parent' || (kind === 'invoice_parent' && invoice.status === 'PAID')) return [
      `Terima kasih, ${address}! 🎉`,
      `Pembayaran untuk ${invoice.seasonal_student_name} sudah kami terima. Pendaftarannya sudah kami catat, dan tim kami akan mengonfirmasi seat serta mengirim info kelas:\n${classes}`,
      'Tim Clevio akan mengirimkan link Zoom dan info persiapan sebelum kelas dimulai. Jangan lupa siapkan laptop atau tablet (bukan HP) ya.',
      'Sampai jumpa di kelas! 🚀',
    ].join('\n\n');

    if (kind === 'invoice_parent') return [
      `Halo ${address} 👋`,
      `Terima kasih sudah mendaftarkan ${invoice.seasonal_student_name} di Holiday Class Clevio! Kami senang sekali ${invoice.seasonal_student_name} mau mengisi liburan dengan belajar bikin karya digital sendiri.`,
      `Berikut ringkasan pendaftarannya:\n${classes}\nTotal: Rp${invoice.total_amount.toLocaleString('id-ID')}`,
      `⏰ Invoice ini berlaku sampai ${due}. Lewat dari itu, invoice ini tidak berlaku lagi.`,
      `Bayar dengan QRIS atau Virtual Account di sini:\n${link}`,
      'Kalau ada kendala saat membayar, balas saja pesan ini ya, Ayah/Bunda. Tim kami siap bantu 🙏',
    ].join('\n\n');

    const selection = registration.selections.length === 1
      ? ` (program ${registration.selections[0].name}, ${registration.selections[0].batch}) yang masih menunggu pembayaran.`
      : ` yang masih menunggu pembayaran:\n${registration.selections.map(s => `• ${s.name} · ${s.batch}`).join('\n')}`;
    return [
      `Halo ${address}, kami mau mengingatkan pendaftaran Holiday Class untuk ${invoice.seasonal_student_name}${selection}`,
      `⏰ Batas pembayarannya ${due}. Setelah itu, invoice ini tidak berlaku lagi.`,
      `Link pembayaran: ${link}`,
      'Bingung pilih cara bayar? Balas pesan ini, nanti kami bantu langkah demi langkah 😊',
    ].join('\n\n');
  }
  const paid = kind === 'paid_group' || invoice.status === 'PAID';
  const group = kind === 'registration_group' || kind === 'paid_group';
  const header = paid ? '*Holiday Class · Pembayaran diterima*' : group
    ? '*Holiday Class · Pendaftaran baru*' : '*Invoice Holiday Class Clevio*';
  const detail = [
    `Peserta: ${invoice.seasonal_student_name}`,
    `Invoice: ${invoice.invoice_number}`,
    `Total: Rp${invoice.total_amount.toLocaleString('id-ID')}`,
    `Status: ${paid ? 'Lunas' : 'Menunggu pembayaran'}`,
    '',
    ...registration.selections.map(choice => `• ${choice.name} · ${choice.batch} · ${choice.time} WIB`),
    ...(registration.platform === 'none' ? [] : [`Open Code: ${registration.platform === 'clevio' ? 'Beli lewat Clevio' : 'Disiapkan sendiri'}`]),
  ];
  const footer = group
    ? [`Orang tua: ${invoice.parent_name}`, `Follow up: https://wa.me/${invoice.parent_phone}`]
    : [`${paid ? 'Lihat invoice lunas' : 'Lanjutkan pembayaran di sini'}: ${holidayInvoiceUrl(invoice)}`];
  const greeting=group?[]:paid
    ? [`Halo Ayah/Bunda, terima kasih. Pembayaran kelas ${invoice.seasonal_student_name} sudah kami terima.`]
    : [`Halo Ayah/Bunda, terima kasih sudah memilih Holiday Class Clevio untuk ${invoice.seasonal_student_name}.`,
      'Pendaftarannya sudah tercatat. Yuk, selesaikan pembayaran agar keikutsertaan ananda segera terkonfirmasi dan persiapan kelasnya bisa kami bantu.',
      `Mohon selesaikan paling lambat ${new Date(invoice.due_date).toLocaleDateString('id-ID',{timeZone:'Asia/Jakarta',day:'numeric',month:'long',year:'numeric'})}.`];
  return [header, '', ...greeting, '', ...detail, '', ...footer,...(!group&&!paid?['','Kalau perlu bantuan memilih cara bayar, Ayah/Bunda boleh langsung balas pesan ini. Kami siap bantu.']:[])].join('\n');
}

/** Gateway/transport problems: the message itself is fine, so they must not burn attempts. */
const TRANSIENT_GATEWAY_ERROR = /WhatsApp not connected|Failed to initialize|Connection Closed|Connection was lost|Connection Failure|Timed Out|Stream Errored|connection (closed|lost)/i;
const GATEWAY_RETRY_DELAY_MS = 2 * 60_000;

export function isTransientWhatsAppError(error: string | null | undefined) {
  return !!error && TRANSIENT_GATEWAY_ERROR.test(error);
}

/**
 * How long a message may wait for the gateway to come back. Registration/payment
 * messages wait up to HOLIDAY_WA_TRANSIENT_RETRY_HOURS (default 48h) from the
 * registration or payment; reminders only while their invoice is still valid.
 */
export function holidayTransientRetryDeadline(kind: MessageKind, invoice: Pick<Invoice, 'due_date' | 'paid_at'>, registration: Pick<Registration, 'created_at'>): number | null {
  if (kind.startsWith('reminder_')) {
    const due = invoice.due_date?.slice(0, 10);
    return due ? Date.parse(`${due}T23:59:59+07:00`) : null;
  }
  const hours = Number(process.env.HOLIDAY_WA_TRANSIENT_RETRY_HOURS) > 0 ? Number(process.env.HOLIDAY_WA_TRANSIENT_RETRY_HOURS) : 48;
  const base = kind.startsWith('paid_') ? invoice.paid_at ?? registration.created_at : registration.created_at;
  const start = base ? Date.parse(base) : NaN;
  return Number.isFinite(start) ? start + hours * 60 * 60_000 : null;
}

export async function deliverHolidayWhatsApp(registrationId: string | null = null) {
  const db = getSupabaseAdmin();
  const { sendWhatsAppMessage, ensureWhatsAppReady } = await import('./whatsappClient');
  // Circuit breaker: while the gateway is down nothing is claimed, so pending rows
  // keep their attempts and terminal rows (failed_at set, e.g. the old backlog)
  // are never touched here.
  if (!await ensureWhatsAppReady()) return { sent: 0, deferred: 0, gatewayReady: false };
  const { data, error } = await db.rpc('claim_holiday_class_whatsapp' as never, { p_registration: registrationId } as never);
  if (error) throw new Error('Holiday WhatsApp claim failed');
  const rows = (data ?? []) as OutboxRow[];
  if (!rows.length) return { sent: 0, deferred: 0, gatewayReady: true };
  let sent = 0;
  let gatewayFailed = false;
  for (const row of rows) {
    if (gatewayFailed) {
      // The gateway dropped mid-batch: hand the rest back untouched for the next tick.
      const { error: releaseError } = await db.from('holiday_class_whatsapp_outbox' as never)
        .update({ claimed_at: null, attempts: Math.max(0, row.attempts - 1) } as never).eq('id', row.id).eq('claimed_at', row.claimed_at);
      if (releaseError) console.error('[Holiday Class] WhatsApp release unavailable', { event: row.id });
      continue;
    }
    let success = false;
    let permanentFailure = false;
    let transient = false;
    let transientDeadline: number | null = null;
    let lastError: string | null = null;
    try {
      const { data: record, error: lookupError } = await db.from('holiday_class_registrations' as never)
        .select('invoice_id,platform,selections,created_at').eq('id', row.registration_id).single();
      if (lookupError || !record) throw new Error('Holiday WhatsApp registration lookup failed');
      const registration = record as Registration;
      const invoice = await getInvoiceById(registration.invoice_id);
      if (!invoice) throw new Error('Holiday WhatsApp invoice lookup failed');
      transientDeadline = holidayTransientRetryDeadline(row.kind, invoice, registration);
      if (row.kind.startsWith('reminder_')) {
        const eligibility=holidayReminderAllowed(invoice,new Date());
        if (process.env.HOLIDAY_REMINDER_ENABLED !== 'true' || !eligibility.withinHours) {
          const {error:deferError}=await db.from('holiday_class_whatsapp_outbox' as never).update({ claimed_at: null, attempts:Math.max(0,row.attempts-1),next_attempt_at: new Date(Date.now()+60*60_000).toISOString() } as never).eq('id',row.id).eq('claimed_at',row.claimed_at);
          if(deferError)throw new Error('Reminder deferral unavailable');
          continue;
        }
        if (!eligibility.active) {
          permanentFailure = true;
          throw new Error('Reminder stopped: paid, cancelled or invoice validity ended');
        }
      }
      const group = row.kind === 'registration_group' || row.kind === 'paid_group';
      const target = group ? trialAdminWhatsAppGroup() : invoice.parent_phone;
      const result = await sendWhatsAppMessage(target, holidayWhatsAppMessage(row.kind, invoice, registration));
      success = result.success;
      lastError = result.error?.replace(/https?:\/\/\S+/g, '[url]').replace(/\d{8,}/g,'[number]').slice(0, 500) ?? (success ? null : 'WhatsApp send failed without detail');
      permanentFailure = /not on WhatsApp|Invalid WhatsApp target/i.test(result.error ?? '');
      transient = !success && !permanentFailure && isTransientWhatsAppError(result.error);
    } catch (error) {
      lastError = error instanceof Error ? error.message.slice(0,500) : 'WhatsApp delivery failed';
      console.warn('[Holiday Class] WhatsApp delivery deferred', { event: row.id });
    }
    const now = new Date();
    if (transient && (transientDeadline === null || now.getTime() < transientDeadline)) {
      gatewayFailed = true;
      const { error: deferError } = await db.from('holiday_class_whatsapp_outbox' as never)
        .update({
          claimed_at: null,
          attempts: Math.max(0, row.attempts - 1),
          next_attempt_at: new Date(now.getTime() + GATEWAY_RETRY_DELAY_MS).toISOString(),
          last_error: lastError,
        } as never).eq('id', row.id).eq('claimed_at', row.claimed_at);
      if (deferError) console.error('[Holiday Class] WhatsApp deferral unavailable', { event: row.id });
      console.warn('[Holiday Class] WhatsApp gateway unavailable; delivery deferred without using an attempt', { event: row.id });
      continue;
    }
    const terminal = permanentFailure || transient || row.attempts >= 8;
    const delay = Math.min(60, 2 ** row.attempts);
    const { error: saveError } = await db.from('holiday_class_whatsapp_outbox' as never)
      .update({
        claimed_at: null,
        sent_at: success ? now.toISOString() : null,
        failed_at: !success && terminal ? now.toISOString() : null,
        next_attempt_at: new Date(now.getTime() + delay * 60_000).toISOString(),
        last_error: lastError,
      } as never).eq('id', row.id).eq('claimed_at', row.claimed_at);
    if (saveError) console.error('[Holiday Class] WhatsApp delivery result unavailable', { event: row.id });
    if (success) sent += 1;
  }
  return { sent, deferred: rows.length - sent, gatewayReady: !gatewayFailed };
}
