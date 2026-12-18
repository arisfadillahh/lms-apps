import { NextResponse } from 'next/server';
import { verifyCronRequest } from '@/lib/cron';
import { MONTHLY_INVOICE_ISSUE_DAY, wibDate } from '@/lib/invoiceBillingSchedule';
import { generateIndependentInvoicesForMonth } from '@/lib/services/independentInvoiceGenerator';
import { isInvoiceCheckoutEnabled } from '@/lib/services/invoiceCheckoutServer';
import { getSupabaseAdmin } from '@/lib/supabaseServer';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (!verifyCronRequest(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isInvoiceCheckoutEnabled()) {
    return NextResponse.json({ status: 'disabled' }, { status: 503 });
  }
  const [year, month, day] = wibDate().split('-').map(Number);
  if (day < MONTHLY_INVOICE_ISSUE_DAY) return NextResponse.json({ status: 'not_due' });
  try {
    const result = await generateIndependentInvoicesForMonth(month, year);
    const { data, error } = result.success
      ? await getSupabaseAdmin().rpc('prepare_monthly_invoice_checkout_links' as never, { p_year: year, p_month: month } as never)
      : { data: null, error: null };
    const links = data as { prepared: number; review_count: number } | null;
    const summary = {
      status: result.success && links && !error ? 'completed' : 'retry_required',
      year, month, generated: result.generated, skipped: result.skipped,
      reviewCount: result.errors.length + (links?.review_count ?? 0), linksPrepared: links?.prepared ?? 0,
    };
    if (summary.reviewCount > 0 || summary.status !== 'completed') console.warn('[MonthlyInvoices]', summary);
    return NextResponse.json(summary, { status: summary.status === 'completed' ? 200 : 503 });
  } catch {
    console.error('[MonthlyInvoices] Generation failed', { year, month });
    return NextResponse.json({ status: 'retry_required' }, { status: 503 });
  }
}
