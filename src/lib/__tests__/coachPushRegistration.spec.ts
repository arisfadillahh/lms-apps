import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activatePushNotificationsForCurrentAccount } from '@/lib/clientPushSubscription';

const userId = 'coach-1';
const payload = { endpoint: 'https://push.example/subscription', keys: { p256dh: 'key', auth: 'auth' } };
const existing = {
  options: { applicationServerKey: Uint8Array.of(1, 2).buffer },
  expirationTime: null,
  toJSON: () => payload,
  unsubscribe: vi.fn(),
};

describe('manual coach push registration', () => {
  const fetchMock = vi.fn();
  const requestPermission = vi.fn();
  const getSubscription = vi.fn();
  const subscribe = vi.fn();
  const getRegistration = vi.fn();
  let notification: { permission: NotificationPermission; requestPermission: typeof requestPermission };

  beforeEach(() => {
    vi.resetAllMocks();
    notification = { permission: 'granted', requestPermission };
    getSubscription.mockResolvedValue(existing);
    subscribe.mockResolvedValue(existing);
    const registration = {
      active: { postMessage: (_: unknown, [port]: MessagePort[]) => { port.postMessage('ACK'); port.close(); } },
      pushManager: { getSubscription, subscribe },
    };
    getRegistration.mockResolvedValue(registration);
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration, ready: Promise.resolve(registration) } });
    vi.stubGlobal('window', { PushManager: {}, Notification: notification, setTimeout });
    vi.stubGlobal('Notification', notification);
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (url: string) => url.endsWith('vapid-public-key')
      ? Response.json({ enabled: true, publicKey: 'AQI' })
      : Response.json({ ok: true }));
  });

  afterEach(() => vi.unstubAllGlobals());

  it('registers an existing browser subscription again without prompting', async () => {
    await activatePushNotificationsForCurrentAccount(userId);
    expect(requestPermission).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/push/subscribe', expect.objectContaining({
      method: 'POST', body: JSON.stringify(payload),
    }));
  });

  it('requests permission before other work and creates a missing subscription', async () => {
    notification.permission = 'default';
    requestPermission.mockImplementation(async () => {
      notification.permission = 'granted';
      return 'granted';
    });
    getSubscription.mockResolvedValue(null);
    const activation = activatePushNotificationsForCurrentAccount(userId);
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(getRegistration).not.toHaveBeenCalled();
    await activation;
    expect(subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: Uint8Array.of(1, 2) });
    expect(fetchMock).toHaveBeenLastCalledWith('/api/push/subscribe', expect.any(Object));
  });

  it('directs blocked permission to device settings without posting', async () => {
    notification.permission = 'denied';
    await expect(activatePushNotificationsForCurrentAccount(userId)).rejects.toThrow('pengaturan perangkat');
    expect(requestPermission).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a failed registration and retries successfully on the next action', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ enabled: true, publicKey: 'AQI' }))
      .mockResolvedValueOnce(Response.json({ error: 'unavailable' }, { status: 500 }));
    await expect(activatePushNotificationsForCurrentAccount(userId)).rejects.toThrow('Perangkat gagal didaftarkan');
    await expect(activatePushNotificationsForCurrentAccount(userId)).resolves.toBeUndefined();
  });
});
