import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ db: vi.fn(), send: vi.fn(), vapid: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabaseServer', () => ({ getSupabaseAdmin: mocks.db }));
vi.mock('web-push', () => ({ default: { sendNotification: mocks.send, setVapidDetails: mocks.vapid } }));

import { coachPushPreferenceKeys, isCoachPushEnabled } from '@/lib/coachPushPreferences';
import { sendPushToUsers } from '@/lib/pushNotifications';

describe('Coach push preferences', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'public');
    vi.stubEnv('VAPID_PRIVATE_KEY', 'private');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('preserves existing delivery defaults and makes correction push opt-in', () => {
    for (const key of coachPushPreferenceKeys) {
      expect(isCoachPushEnabled({}, key)).toBe(key !== 'attendanceCorrection');
      expect(isCoachPushEnabled({ [key]: false }, key)).toBe(false);
      expect(isCoachPushEnabled({ [key]: true }, key)).toBe(true);
    }
  });

  it.each(['broadcast', 'extraClass'] as const)('excludes an opted-out coach for %s while delivering to eligible users', async (key) => {
    const users = vi.fn().mockResolvedValue({ data: [
      { id: 'off', role: 'COACH', coach_notification_preferences: { [key]: false } },
      { id: 'default', role: 'COACH', coach_notification_preferences: {} },
      { id: 'coder', role: 'CODER', coach_notification_preferences: {} },
    ], error: null });
    const subscriptions = vi.fn().mockImplementation(async (_column: string, ids: string[]) => ({
      data: ids.map(id => ({ id, user_id: id, subscription: { endpoint: id } })), error: null,
    }));
    mocks.db.mockReturnValue({ from: (table: string) => ({ select: () => ({ in: table === 'users' ? users : subscriptions }) }) });

    const result = await sendPushToUsers(['off', 'default', 'coder'], { title: 'Info', body: 'Info LMS', coachPushPreference: key });

    expect(result.sent).toBe(2);
    expect(subscriptions).toHaveBeenCalledWith('user_id', ['default', 'coder']);
    expect(mocks.send.mock.calls.map(([, payload]) => JSON.parse(payload))).toEqual([
      { title: 'Info', body: 'Info LMS', recipientUserId: 'default' },
      { title: 'Info', body: 'Info LMS', recipientUserId: 'coder' },
    ]);
  });
});
