import { NextResponse } from 'next/server';
import { checkAndSendClassReminders } from '@/lib/services/classReminderScheduler';
import { processDueEventBroadcasts } from '@/lib/services/eventBroadcastService';
import { runExtraTick } from '@/lib/dao/extraClassDao';
import { deliverExtraClassCoachPush } from '@/lib/services/extraClassCoachPush';
import { verifyCronRequest } from '@/lib/cron';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
    try {
        if (!verifyCronRequest(request)) {
            return new NextResponse('Unauthorized', { status: 401 });
        }

        const extraTask = Promise.all([runExtraTick(), deliverExtraClassCoachPush()]).then(() => true).catch(error => {
            console.error('[Cron] Extra Class scheduler error:', error);
            return false;
        });
        const result = await checkAndSendClassReminders();
        const eventResult = await processDueEventBroadcasts();

        return NextResponse.json({ ...result, eventReminders: eventResult, extraClass: await extraTask });
    } catch (error) {
        console.error('[Cron] Class reminder error:', error);
        return NextResponse.json({ success: false, error: String(error) }, { status: 500 });
    }
}
