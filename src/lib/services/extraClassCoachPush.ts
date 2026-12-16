import 'server-only';

import { claimExtraClassCoachPush } from '@/lib/dao/extraClassDao';
import { sendPushToUsers } from '@/lib/pushNotifications';

export async function deliverExtraClassCoachPush(bookingId?: string) {
  const notifications = await claimExtraClassCoachPush(bookingId);
  await Promise.all(notifications.map(async (notification) => {
    try {
      await sendPushToUsers([notification.user_id], {
        title: notification.title,
        body: notification.message,
        url: notification.action_url,
        tag: `extra-class-${notification.notification_id}`,
        coachPushPreference: 'extraClass',
      });
    } catch (error) {
      console.error('[Extra Class] Coach push failed', error);
    }
  }));
}
