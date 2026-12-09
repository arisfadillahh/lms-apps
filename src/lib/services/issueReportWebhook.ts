import type { IssueReporterRole } from '@/lib/issueReports';

/**
 * Shared envelope for everything the LMS posts to LMS_REPORT_WEBHOOK_URL. New event
 * types keep the same top-level fields as `lms_report` so existing receivers that
 * read report_id/title/description/page_url/timestamp keep working.
 */
export type LmsWebhookEvent = 'lms_report' | 'wa_gateway_down' | 'wa_gateway_recovered';

export type LmsWebhookPayload = {
  event: LmsWebhookEvent;
  report_id: string;
  title: string;
  description: string;
  reporter: { id: string; name: string; role: IssueReporterRole };
  page_url: string | null;
  user_agent: string | null;
  viewport: { width: number | null; height: number | null };
  screenshot: {
    url: string | null;
    storage_path: string | null;
    note: string | null;
  };
  timestamp: string;
  [extra: string]: unknown;
};

export type IssueReportWebhookPayload = LmsWebhookPayload & { event: 'lms_report' };

export type LmsWebhookResult = 'sent' | 'skipped' | 'failed';

export async function sendLmsWebhook(payload: LmsWebhookPayload): Promise<LmsWebhookResult> {
  const webhookUrl = process.env.LMS_REPORT_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    console.info('[IssueReportWebhook] Skipped: LMS_REPORT_WEBHOOK_URL is not set', { reportId: payload.report_id });
    return 'skipped';
  }

  try {
    const url = new URL(webhookUrl);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Webhook URL must use HTTP(S)');

    const body = JSON.stringify(payload);
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    const secret = process.env.LMS_REPORT_WEBHOOK_SECRET?.trim();
    if (secret) {
      const authorization = secret.replace(/^Authorization:\s*/i, '');
      headers.Authorization = /^Bearer\s+/i.test(authorization) ? authorization : `Bearer ${authorization}`;
    }

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      console.error('[IssueReportWebhook] Delivery failed', { reportId: payload.report_id, status: response.status });
      return 'failed';
    }
    return 'sent';
  } catch (error) {
    console.error('[IssueReportWebhook] Delivery error', {
      reportId: payload.report_id,
      error: error instanceof Error ? error.message : String(error),
    });
    return 'failed';
  }
}

export async function sendIssueReportWebhook(payload: IssueReportWebhookPayload): Promise<void> {
  await sendLmsWebhook(payload);
}
