import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';

const id = '00000000-0000-4000-8000-000000000001';
function fixture() {
  const memory = new Map<string, string>();
  const listeners: Record<string, (event: object) => void> = {};
  const noop = () => undefined;
  const postMessage = vi.fn();
  const source = { postMessage };
  const window = {
    HolidayClass: { registration: true },
    addEventListener: (name: string, handler: (event: object) => void) => { listeners[name] = handler; },
  } as {
    HolidayClass: { registration: boolean };
    addEventListener: (name: string, handler: (event: object) => void) => void;
    clevioHolidayAttribution?: () => Record<string, string>;
    clevioTrackHolidayRegistration?: (id: string) => Promise<boolean>;
  };
  const frame = { sandbox: { add: noop }, contentWindow: source, remove: noop };
  const node = { querySelector: () => ({ addEventListener: noop }), close: noop, show: noop, addEventListener: noop };
  const document = {
    querySelector: () => node, addEventListener: noop, cookie: '_fbp=fb.1.1.browser',
    body: { appendChild: noop }, createElement: () => frame,
  };
  const sessionStorage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => memory.set(k, v) };
  const localStorage = { getItem: vi.fn<() => string | null>(() => null) };
  runInNewContext(readFileSync('ops/holiday-landing/meta-tracking-v5.js', 'utf8'), {
    window, document, location: { search: '?utm_source=facebook&utm_campaign=holiday&fbclid=click-id' },
    localStorage, sessionStorage, URLSearchParams, Date, setTimeout, clearTimeout,
  });
  const reply = (type: string, eventSource: object = source) =>
    listeners.message({ source: eventSource, origin: 'null', data: { type, id } });
  const revoke = () => {
    localStorage.getItem.mockReturnValue('no');
    listeners.storage({ key: 'clevio-holiday-analytics' });
  };
  return { track: window.clevioTrackHolidayRegistration!, attribution: window.clevioHolidayAttribution!, memory, postMessage, reply, revoke };
}

afterEach(() => vi.useRealTimers());
describe('static Holiday measurement bridge', () => {
  it('keeps campaign data in the parent and waits for its own sandbox, coalescing concurrent callbacks', async () => {
    const { track, attribution, postMessage, reply } = fixture();
    expect(attribution()).toMatchObject({ utm_source: 'facebook', utm_campaign: 'holiday', fbclid: 'click-id', fbp: 'fb.1.1.browser' });
    const a = track(id), b = track(id);
    reply('HOLIDAY_PIXEL_READY', {});
    expect(postMessage).not.toHaveBeenCalled();
    reply('HOLIDAY_PIXEL_READY');
    reply('HOLIDAY_PIXEL_READY');
    expect(postMessage.mock.calls).toEqual([
      [{ name: 'PageView' }, '*'], [{ name: 'CompleteRegistration', id }, '*'],
    ]);
    reply('HOLIDAY_REGISTERED');
    expect(await Promise.all([a, b, track(id)])).toEqual([true, true, true]);
    expect(postMessage).toHaveBeenCalledTimes(2);
  });
  it('keeps the invoice retry available when the Pixel stays blocked', async () => {
    vi.useFakeTimers();
    const { track } = fixture();
    const pending = track(id);
    await vi.advanceTimersByTimeAsync(1600);
    expect(await pending).toBe(false);
  });
  it('rejects stale acknowledgements and cancels pending delivery on opt-out', async () => {
    const { track, reply, revoke, postMessage } = fixture();
    const pending = track(id);
    reply('HOLIDAY_REGISTERED', {});
    revoke();
    reply('HOLIDAY_PIXEL_READY');
    expect(await pending).toBe(false);
    expect(await track(id)).toBe(false);
    expect(postMessage).not.toHaveBeenCalled();
  });
  it('does not track invalid IDs or a conversion already delivered in this session', async () => {
    const { track, memory, postMessage } = fixture();
    memory.set('clevio-holiday-measured:CompleteRegistration:' + id, '1');
    expect(await track(id)).toBe(true);
    expect(await track('-'.repeat(36))).toBe(false);
    expect(postMessage).not.toHaveBeenCalled();
  });
});
