import 'server-only';

import { createAdminNotifications } from '@/lib/dao/notificationsDao';
import { sendLmsWebhook } from '@/lib/services/issueReportWebhook';
import { getWhatsAppGatewayHealth, type WhatsAppGatewayHealth } from '@/lib/services/whatsappClient';

export type WhatsAppGatewayAlert = {
  kind: 'down' | 'recovered';
  /** Stable per outage: ISO time the gateway went down. */
  incidentId: string;
  /** 0 for the first "down" alert, then 1, 2, ... for hourly repeats. */
  repeat: number;
  title: string;
  message: string;
  occurredAt: string;
  downSince: string;
  downMinutes: number;
  lastDisconnectCode: number | null;
  authIssue: boolean;
  connectedPhoneLast4: string | null;
};

export type WhatsAppAlertDeliveryResult = 'sent' | 'skipped' | 'failed';

/**
 * Pluggable alert destination. To alert a specific person later (e.g. Goffath by
 * email or another channel), add a target to defaultWhatsAppAlertTargets(); do not
 * route it through the LMS WhatsApp gateway itself, which is what is down.
 */
export type WhatsAppAlertTarget = {
  name: string;
  deliver: (alert: WhatsAppGatewayAlert) => Promise<WhatsAppAlertDeliveryResult>;
};

export const adminNotificationAlertTarget: WhatsAppAlertTarget = {
  name: 'admin-notifications',
  async deliver(alert) {
    const created = await createAdminNotifications({
      title: alert.title,
      message: alert.message,
      type: 'WHATSAPP_STATUS',
      category: 'SYSTEM',
      priority: alert.kind === 'down' ? 'HIGH' : 'NORMAL',
      dedupeKey: `wa-gateway-${alert.kind}:${alert.incidentId}:${alert.repeat}`,
      pushUrl: '/admin/whatsapp',
      pushTag: 'wa-gateway-status',
    });
    return created > 0 ? 'sent' : 'skipped';
  },
};

export const reportWebhookAlertTarget: WhatsAppAlertTarget = {
  name: 'report-webhook',
  deliver(alert) {
    return sendLmsWebhook({
      event: alert.kind === 'down' ? 'wa_gateway_down' : 'wa_gateway_recovered',
      report_id: `wa-gateway-${alert.kind}-${alert.incidentId}-${alert.repeat}`,
      title: alert.title,
      description: alert.message,
      reporter: { id: 'system', name: 'LMS WhatsApp Watchdog', role: 'ADMIN' },
      page_url: '/admin/whatsapp',
      user_agent: null,
      viewport: { width: null, height: null },
      screenshot: { url: null, storage_path: null, note: null },
      timestamp: alert.occurredAt,
      gateway: {
        status: alert.kind === 'down' ? 'down' : 'connected',
        down_since: alert.downSince,
        down_minutes: alert.downMinutes,
        last_disconnect_code: alert.lastDisconnectCode,
        auth_issue: alert.authIssue,
        connected_phone_last4: alert.connectedPhoneLast4,
        repeat: alert.repeat,
      },
    });
  },
};

export function defaultWhatsAppAlertTargets(): WhatsAppAlertTarget[] {
  return [adminNotificationAlertTarget, reportWebhookAlertTarget];
}

type WatchdogState = {
  incidentStart: number | null;
  alertsSent: number;
  lastAlertAt: number | null;
  lastKnownPhone: string | null;
};

const globalForWatchdog = global as unknown as { waWatchdogState?: WatchdogState };
const state: WatchdogState = (globalForWatchdog.waWatchdogState ??= {
  incidentStart: null,
  alertsSent: 0,
  lastAlertAt: null,
  lastKnownPhone: null,
});

function minutesSetting(name: string, fallback: number) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function wibTime(ms: number) {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(ms));
}

function last4(phone: string | null) {
  return phone && phone !== 'Unknown' ? phone.replace(/\D/g, '').slice(-4) || null : null;
}

export function buildWhatsAppGatewayAlert(kind: 'down' | 'recovered', input: {
  incidentStart: number; now: number; repeat: number; health: Pick<WhatsAppGatewayHealth, 'lastDisconnectCode' | 'authIssue'>; phone: string | null;
}): WhatsAppGatewayAlert {
  const downMinutes = Math.max(0, Math.round((input.now - input.incidentStart) / 60_000));
  const phone = last4(input.phone);
  const label = `Gateway WhatsApp LMS${phone ? ` (nomor …${phone})` : ''}`;
  const code = input.health.lastDisconnectCode;
  const message = kind === 'down'
    ? [
      `${label} terputus sejak ${wibTime(input.incidentStart)} WIB (${downMinutes} menit${code ? `, kode ${code}` : ''}).`,
      'Konfirmasi & invoice Holiday Class ditahan dan akan terkirim otomatis begitu tersambung lagi.',
      input.health.authIssue
        ? 'Sesi WhatsApp logout/ditolak: perlu scan QR ulang di menu Admin > WhatsApp.'
        : 'Sistem sedang mencoba menyambung ulang otomatis.',
    ].join(' ')
    : `${label} tersambung lagi pukul ${wibTime(input.now)} WIB setelah terputus ${downMinutes} menit. Pesan Holiday Class yang tertunda dikirim otomatis.`;
  return {
    kind,
    incidentId: new Date(input.incidentStart).toISOString(),
    repeat: input.repeat,
    title: kind === 'down' ? 'WhatsApp LMS terputus' : 'WhatsApp LMS tersambung lagi',
    message,
    occurredAt: new Date(input.now).toISOString(),
    downSince: new Date(input.incidentStart).toISOString(),
    downMinutes,
    lastDisconnectCode: code,
    authIssue: input.health.authIssue,
    connectedPhoneLast4: phone,
  };
}

export type WatchdogResult = {
  status: 'connected' | 'down' | 'degraded' | 'unknown';
  action: 'none' | 'alert_down' | 'alert_recovered';
  dryRun: boolean;
  downMinutes: number | null;
  alert?: WhatsAppGatewayAlert;
  delivered?: Record<string, WhatsAppAlertDeliveryResult>;
  gateway: {
    connected: boolean;
    phoneLast4: string | null;
    lastDisconnectCode: number | null;
    authIssue: boolean;
    reconnectScheduled: boolean;
    version: string | null;
    versionSource: string | null;
    lastConnectedAt: string | null;
  };
};

/**
 * Alert when the LMS WhatsApp gateway has been down for WA_GATEWAY_ALERT_AFTER_MINUTES
 * (default 5), repeat every WA_GATEWAY_ALERT_REPEAT_MINUTES (default 60) while down,
 * and send one "recovered" notice. dryRun reports the decision without sending or
 * changing state.
 */
export async function runWhatsAppGatewayWatchdog(options: {
  dryRun?: boolean;
  now?: number;
  health?: WhatsAppGatewayHealth;
  targets?: WhatsAppAlertTarget[];
} = {}): Promise<WatchdogResult> {
  const dryRun = !!options.dryRun;
  const now = options.now ?? Date.now();
  const health = options.health ?? getWhatsAppGatewayHealth();
  const targets = options.targets ?? defaultWhatsAppAlertTargets();
  const thresholdMs = minutesSetting('WA_GATEWAY_ALERT_AFTER_MINUTES', 5) * 60_000;
  const repeatMs = minutesSetting('WA_GATEWAY_ALERT_REPEAT_MINUTES', 60) * 60_000;

  if (health.connectedPhone && health.connectedPhone !== 'Unknown') state.lastKnownPhone = health.connectedPhone;
  const phone = health.connectedPhone ?? state.lastKnownPhone;
  const downSince = health.connected ? null : health.disconnectedSince;
  const downMs = downSince === null ? null : now - downSince;
  const base: Omit<WatchdogResult, 'status' | 'action'> = {
    dryRun,
    downMinutes: downMs === null ? null : Math.round(downMs / 60_000),
    gateway: {
      connected: health.connected,
      phoneLast4: last4(phone),
      lastDisconnectCode: health.lastDisconnectCode,
      authIssue: health.authIssue,
      reconnectScheduled: health.reconnectScheduled,
      version: health.version,
      versionSource: health.versionSource,
      lastConnectedAt: health.lastConnectedAt ? new Date(health.lastConnectedAt).toISOString() : null,
    },
  };

  let alert: WhatsAppGatewayAlert | null = null;
  let status: WatchdogResult['status'];
  if (health.connected) {
    status = 'connected';
    if (state.incidentStart !== null && state.alertsSent > 0) {
      alert = buildWhatsAppGatewayAlert('recovered', { incidentStart: state.incidentStart, now, repeat: 0, health, phone });
    } else if (!dryRun) {
      state.incidentStart = null;
      state.alertsSent = 0;
      state.lastAlertAt = null;
    }
  } else if (downSince === null) {
    status = 'unknown';
  } else if (downMs! < thresholdMs) {
    status = 'degraded';
  } else {
    status = 'down';
    const sameIncident = state.incidentStart === downSince;
    const alertsSent = sameIncident ? state.alertsSent : 0;
    const due = alertsSent === 0 || (state.lastAlertAt !== null && now - state.lastAlertAt >= repeatMs);
    if (due) alert = buildWhatsAppGatewayAlert('down', { incidentStart: downSince, now, repeat: alertsSent, health, phone });
  }

  if (!alert) return { ...base, status, action: 'none' };
  const action = alert.kind === 'down' ? 'alert_down' : 'alert_recovered';
  if (dryRun) return { ...base, status, action, alert };

  const delivered: Record<string, WhatsAppAlertDeliveryResult> = {};
  await Promise.all(targets.map(async target => {
    try {
      delivered[target.name] = await target.deliver(alert!);
    } catch (error) {
      delivered[target.name] = 'failed';
      console.error('[WhatsApp Watchdog] Alert target failed', { target: target.name, error: error instanceof Error ? error.message : String(error) });
    }
  }));
  const anyHandled = Object.values(delivered).some(result => result !== 'failed');
  if (anyHandled) {
    if (alert.kind === 'down') {
      state.incidentStart = Date.parse(alert.incidentId);
      state.alertsSent = alert.repeat + 1;
      state.lastAlertAt = now;
    } else {
      state.incidentStart = null;
      state.alertsSent = 0;
      state.lastAlertAt = null;
    }
  }
  console.warn(`[WhatsApp Watchdog] ${alert.title}`, { incident: alert.incidentId, repeat: alert.repeat, delivered });
  return { ...base, status, action, alert, delivered };
}

/** Test helper. */
export function resetWhatsAppGatewayWatchdogState() {
  state.incidentStart = null;
  state.alertsSent = 0;
  state.lastAlertAt = null;
  state.lastKnownPhone = null;
}
