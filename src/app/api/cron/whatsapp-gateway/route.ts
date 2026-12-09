import { NextResponse } from 'next/server';
import { verifyCronRequest } from '@/lib/cron';
import { runWhatsAppGatewayWatchdog } from '@/lib/services/whatsappGatewayWatchdog';

export const dynamic = 'force-dynamic';

/** Read-only: reports gateway health and what the watchdog would do. Never sends alerts. */
export async function GET(request: Request) {
  if (!verifyCronRequest(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const result = await runWhatsAppGatewayWatchdog({ dryRun: true });
  return NextResponse.json(result);
}
