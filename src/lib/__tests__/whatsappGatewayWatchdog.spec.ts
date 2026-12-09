import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ admin: vi.fn(), health: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/dao/notificationsDao', () => ({ createAdminNotifications: mocks.admin }));
vi.mock('@/lib/services/whatsappClient', () => ({ getWhatsAppGatewayHealth: mocks.health }));

import {
  reportWebhookAlertTarget,
  resetWhatsAppGatewayWatchdogState,
  runWhatsAppGatewayWatchdog,
  type WhatsAppAlertTarget,
} from '@/lib/services/whatsappGatewayWatchdog';
import type { WhatsAppGatewayHealth } from '@/lib/services/whatsappClient';

const T0 = Date.parse('2026-12-06T02:00:00Z'); // 09.00 WIB
const min = (n: number) => T0 + n * 60_000;

function health(overrides: Partial<WhatsAppGatewayHealth> = {}): WhatsAppGatewayHealth {
  return {
    connected: false, connectedPhone: null, paired: true, authIssue: false,
    lastConnectedAt: null, lastDisconnectedAt: T0, lastDisconnectCode: 405, disconnectedSince: T0,
    lastInitAttemptAt: T0, reconnectAttempts: 3, reconnectScheduled: true,
    version: '2.3000.1043857760', versionSource: 'pinned', rejectedVersion: null,
    ...overrides,
  };
}

function target(result: 'sent' | 'skipped' | 'failed' = 'sent') {
  const deliver = vi.fn().mockResolvedValue(result);
  return { name: 'qa', deliver } satisfies WhatsAppAlertTarget;
}

beforeEach(() => {
  resetWhatsAppGatewayWatchdogState();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('WhatsApp gateway watchdog', () => {
  it('waits for the threshold before alerting', async () => {
    const t = target();
    const result = await runWhatsAppGatewayWatchdog({ now: min(4), health: health(), targets: [t] });
    expect(result).toMatchObject({ status: 'degraded', action: 'none' });
    expect(t.deliver).not.toHaveBeenCalled();
  });

  it('alerts once per incident, repeats hourly, then sends one recovery notice', async () => {
    const t = target();
    const first = await runWhatsAppGatewayWatchdog({ now: min(6), health: health({ connectedPhone: null }), targets: [t] });
    expect(first).toMatchObject({ status: 'down', action: 'alert_down' });
    expect(first.alert).toMatchObject({ title: 'WhatsApp LMS terputus', repeat: 0, downMinutes: 6, lastDisconnectCode: 405 });
    expect(first.alert!.message).toContain('09.00 WIB');
    expect(first.alert!.message).toContain('kode 405');

    expect((await runWhatsAppGatewayWatchdog({ now: min(30), health: health(), targets: [t] })).action).toBe('none');
    const repeat = await runWhatsAppGatewayWatchdog({ now: min(67), health: health(), targets: [t] });
    expect(repeat.alert).toMatchObject({ repeat: 1 });

    const recovered = await runWhatsAppGatewayWatchdog({
      now: min(90), health: health({ connected: true, connectedPhone: '6281241243883', disconnectedSince: null }), targets: [t],
    });
    expect(recovered).toMatchObject({ status: 'connected', action: 'alert_recovered' });
    expect(recovered.alert!.message).toContain('…3883');
    expect(recovered.alert!.message).not.toContain('6281241243883');
    expect((await runWhatsAppGatewayWatchdog({ now: min(91), health: health({ connected: true, disconnectedSince: null }), targets: [t] })).action).toBe('none');
    expect(t.deliver).toHaveBeenCalledTimes(3);
  });

  it('dry-run reports the decision without sending or changing state', async () => {
    const t = target();
    const dry = await runWhatsAppGatewayWatchdog({ dryRun: true, now: min(10), health: health(), targets: [t] });
    expect(dry).toMatchObject({ dryRun: true, status: 'down', action: 'alert_down' });
    expect(t.deliver).not.toHaveBeenCalled();
    expect((await runWhatsAppGatewayWatchdog({ now: min(11), health: health(), targets: [t] })).alert).toMatchObject({ repeat: 0 });
  });

  it('retries next tick when every target failed, and isolates a throwing target', async () => {
    const broken = { name: 'broken', deliver: vi.fn().mockRejectedValue(new Error('down')) };
    const failing = target('failed');
    const first = await runWhatsAppGatewayWatchdog({ now: min(6), health: health(), targets: [broken, failing] });
    expect(first.delivered).toEqual({ broken: 'failed', qa: 'failed' });
    const ok = target();
    const second = await runWhatsAppGatewayWatchdog({ now: min(7), health: health(), targets: [broken, ok] });
    expect(second.alert).toMatchObject({ repeat: 0 });
    expect(second.delivered).toEqual({ broken: 'failed', qa: 'sent' });
  });

  it('tells admins to rescan the QR when the session was logged out', async () => {
    const t = target();
    const result = await runWhatsAppGatewayWatchdog({ now: min(6), health: health({ authIssue: true, lastDisconnectCode: 401 }), targets: [t] });
    expect(result.alert!.message).toContain('scan QR ulang');
  });

  it('uses createAdminNotifications and the report webhook by default', async () => {
    mocks.admin.mockResolvedValue(5);
    vi.stubEnv('LMS_REPORT_WEBHOOK_URL', 'https://bot.example/webhook');
    const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetch);
    const result = await runWhatsAppGatewayWatchdog({ now: min(6), health: health() });
    expect(result.delivered).toEqual({ 'admin-notifications': 'sent', 'report-webhook': 'sent' });
    expect(mocks.admin).toHaveBeenCalledWith(expect.objectContaining({
      type: 'WHATSAPP_STATUS', priority: 'HIGH', pushUrl: '/admin/whatsapp',
      dedupeKey: `wa-gateway-down:${new Date(T0).toISOString()}:0`,
    }));
    const body = JSON.parse(fetch.mock.calls[0][1].body);
    // Same envelope as lms_report so existing receivers keep parsing it.
    expect(Object.keys(body)).toEqual(expect.arrayContaining(['event', 'report_id', 'title', 'description', 'reporter', 'page_url', 'user_agent', 'viewport', 'screenshot', 'timestamp']));
    expect(body).toMatchObject({ event: 'wa_gateway_down', reporter: { id: 'system', role: 'ADMIN' }, gateway: { status: 'down', last_disconnect_code: 405 } });
  });

  it('maps a recovery to the wa_gateway_recovered webhook event', async () => {
    vi.stubEnv('LMS_REPORT_WEBHOOK_URL', 'https://bot.example/webhook');
    const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetch);
    await reportWebhookAlertTarget.deliver({
      kind: 'recovered', incidentId: new Date(T0).toISOString(), repeat: 0, title: 't', message: 'm', occurredAt: new Date(min(9)).toISOString(),
      downSince: new Date(T0).toISOString(), downMinutes: 9, lastDisconnectCode: 405, authIssue: false, connectedPhoneLast4: '3883',
    });
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toMatchObject({ event: 'wa_gateway_recovered', gateway: { status: 'connected' } });
  });
});
