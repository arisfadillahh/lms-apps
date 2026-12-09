import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { EventEmitter } from 'events';

const mocks = vi.hoisted(() => ({
  github: vi.fn(),
  web: vi.fn(),
  sockets: [] as Array<{ ev: EventEmitter; user?: { id: string }; end: ReturnType<typeof vi.fn>; config: { version: number[] } }>,
  notify: vi.fn(),
}));

vi.mock('@whiskeysockets/baileys', () => ({
  default: (config: { version: number[] }) => {
    const sock = { ev: new EventEmitter(), user: undefined as { id: string } | undefined, end: vi.fn(), config };
    mocks.sockets.push(sock);
    return sock;
  },
  useMultiFileAuthState: async () => ({ state: { creds: { me: { id: '6281241243883:1@s.whatsapp.net' } }, keys: {} }, saveCreds: vi.fn() }),
  DisconnectReason: { loggedOut: 401, connectionReplaced: 440 },
  fetchLatestBaileysVersion: mocks.github,
  fetchLatestWaWebVersion: mocks.web,
  makeCacheableSignalKeyStore: (keys: unknown) => keys,
}));
vi.mock('@/lib/supabaseServer', () => ({
  getSupabaseAdmin: () => ({ from: () => ({ upsert: async () => ({ error: null }), insert: async () => ({ error: null }) }) }),
}));
vi.mock('@/lib/dao/invoicesDao', () => ({ getWhatsAppSession: vi.fn(), getInvoiceSettings: vi.fn(), getUnpaidInvoicesForMonth: vi.fn() }));
vi.mock('@/lib/dao/reportsDao', () => ({ hasWhatsappLogWithIdempotencyKey: vi.fn(), logWhatsappEvent: vi.fn(), updateWhatsappLogStatus: vi.fn() }));
vi.mock('@/lib/services/reminderIdempotency', () => ({ buildInvoiceReminderIdempotencyKey: vi.fn() }));
vi.mock('@/lib/services/invoicePublicAccess', () => ({ buildInvoicePublicUrl: vi.fn() }));
vi.mock('@/lib/invoicePeriod', () => ({ formatInvoicePeriod: vi.fn() }));
vi.mock('@/lib/services/shortLinks', () => ({ getShortInvoiceUrlOrOriginal: vi.fn() }));
vi.mock('@/lib/dao/notificationsDao', () => ({ createAdminNotifications: mocks.notify }));

let tmp: string;
async function load() {
  vi.resetModules();
  return import('@/lib/services/whatsappClient');
}
const flush = () => new Promise(resolve => setImmediate(resolve));

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-test-'));
  vi.stubEnv('WHATSAPP_AUTH_DIR', path.join(tmp, 'auth'));
  vi.stubEnv('WHATSAPP_WEB_VERSION', '');
  mocks.sockets.length = 0;
  mocks.github.mockReset(); mocks.web.mockReset(); mocks.notify.mockReset();
  const g = global as Record<string, unknown>;
  for (const key of ['sock', 'isConnecting', 'waHealth', 'waReconnectTimer', 'waVersionCache', 'waManualCloseUntil']) delete g[key];
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  const timer = (global as Record<string, unknown>).waReconnectTimer as ReturnType<typeof setTimeout> | undefined;
  if (timer) clearTimeout(timer);
  vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('WhatsApp Web version resolution', () => {
  it('prefers the live GitHub version', async () => {
    mocks.github.mockResolvedValue({ version: [2, 3000, 1058029178], isLatest: true });
    const wa = await load();
    expect(await wa.resolveWhatsAppWebVersion()).toEqual({ version: [2, 3000, 1058029178], source: 'baileys-github' });
  });

  it('falls back to web.whatsapp.com instead of the stale bundled version when GitHub 404s (6 Dec incident)', async () => {
    mocks.github.mockResolvedValue({ version: [2, 3000, 1043857760], isLatest: false });
    mocks.web.mockResolvedValue({ version: [2, 3000, 1058100000], isLatest: true });
    const wa = await load();
    expect(await wa.resolveWhatsAppWebVersion()).toEqual({ version: [2, 3000, 1058100000], source: 'whatsapp-web' });
  });

  it('uses the last version that connected, else the pinned one, never the bundled default', async () => {
    mocks.github.mockResolvedValue({ version: [2, 3000, 1043857760], isLatest: false });
    mocks.web.mockRejectedValue(new Error('offline'));
    let wa = await load();
    expect(await wa.resolveWhatsAppWebVersion()).toEqual({ version: [2, 3000, 1058029178], source: 'pinned' });
    fs.writeFileSync(path.join(tmp, 'auth.version.json'), JSON.stringify({ version: [2, 3000, 1059000000] }));
    wa = await load();
    expect(await wa.resolveWhatsAppWebVersion()).toEqual({ version: [2, 3000, 1059000000], source: 'last-working-cache' });
  });

  it('honours an explicit WHATSAPP_WEB_VERSION override', async () => {
    vi.stubEnv('WHATSAPP_WEB_VERSION', '2.3000.1060000000');
    const wa = await load();
    expect(await wa.resolveWhatsAppWebVersion()).toEqual({ version: [2, 3000, 1060000000], source: 'env' });
    expect(mocks.github).not.toHaveBeenCalled();
  });
});

describe('WhatsApp gateway auto-reconnect and health', () => {
  async function connected() {
    mocks.github.mockResolvedValue({ version: [2, 3000, 1058029178], isLatest: true });
    const wa = await load();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const init = wa.initializeWhatsApp();
    await vi.advanceTimersByTimeAsync(2000);
    await init;
    const sock = mocks.sockets.at(-1)!;
    sock.user = { id: '6281241243883:1@s.whatsapp.net' };
    sock.ev.emit('connection.update', { connection: 'open' });
    await flush();
    return { wa, sock };
  }

  it('reports health and caches the working version after connecting', async () => {
    const { wa } = await connected();
    expect(wa.getWhatsAppGatewayHealth()).toMatchObject({ connected: true, connectedPhone: '6281241243883', disconnectedSince: null, versionSource: 'baileys-github' });
    expect(JSON.parse(fs.readFileSync(path.join(tmp, 'auth.version.json'), 'utf8')).version).toEqual([2, 3000, 1058029178]);
    expect(await wa.ensureWhatsAppReady()).toBe(true);
  });

  it('reconnects by itself after a transient close (500) with backoff', async () => {
    const { wa, sock } = await connected();
    sock.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 500 } } } });
    await flush();
    const h = wa.getWhatsAppGatewayHealth();
    expect(h).toMatchObject({ connected: false, lastDisconnectCode: 500, reconnectScheduled: true });
    expect(h.disconnectedSince).toEqual(expect.any(Number));
    expect(await wa.ensureWhatsAppReady(10)).toBe(false); // backoff owns reconnection
    expect(mocks.sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5000 + 2000);
    expect(mocks.sockets).toHaveLength(2);
  });

  it('re-resolves the version after a 405 rejection instead of reusing it', async () => {
    const { wa, sock } = await connected();
    mocks.github.mockResolvedValue({ version: [2, 3000, 1058029178], isLatest: true });
    mocks.web.mockResolvedValue({ version: [2, 3000, 1058200000], isLatest: true });
    sock.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 405 } } } });
    await flush();
    expect(await wa.resolveWhatsAppWebVersion()).toEqual({ version: [2, 3000, 1058200000], source: 'whatsapp-web' });
  });

  it('does not auto-reconnect after logout or a replaced session, and alerts admins on logout', async () => {
    const { wa, sock } = await connected();
    sock.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } });
    await flush();
    expect(wa.getWhatsAppGatewayHealth()).toMatchObject({ authIssue: true, reconnectScheduled: false });
    expect(mocks.notify).toHaveBeenCalled();
    expect(await wa.ensureWhatsAppReady(10)).toBe(false); // throttled: no QR spam
    expect(mocks.sockets).toHaveLength(1);
  });

  it('ignores close events from a socket that was already replaced', async () => {
    const { wa, sock } = await connected();
    (global as Record<string, unknown>).sock = { user: { id: 'other' } };
    sock.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 500 } } } });
    await flush();
    expect(wa.getWhatsAppGatewayHealth().reconnectScheduled).toBe(false);
  });
});
