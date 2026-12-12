
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';

import { getSessionOrThrow } from '@/lib/auth';
import { sessionsDao } from '@/lib/dao';
import { assertRole } from '@/lib/roles';
import { notifyClassMembersAboutSessionChange } from '@/lib/services/classMemberNotifications';

type RouteParams = { id: string };
type RouteContext = { params: RouteParams | Promise<RouteParams> };

const updateSessionSchema = z.object({
    date_time: z.string().datetime(),
});

export async function PATCH(request: NextRequest, context: RouteContext) {
    try {
        const session = await getSessionOrThrow();
        await assertRole(session, 'ADMIN');

        const params = await context.params;
        const sessionId = params.id;

        if (!sessionId) {
            return NextResponse.json({ error: 'Missing session id' }, { status: 400 });
        }

        let body: unknown;
        try {
            body = await request.json();
        } catch {
            return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
        }

        console.log(`[PATCH Session] Updating session ${sessionId}`, body);

        const parsed = updateSessionSchema.safeParse(body);
        if (!parsed.success) {
            return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
        }

        const current = await sessionsDao.getSessionById(sessionId);
        if (!current) return NextResponse.json({ error: 'Sesi tidak ditemukan.' }, { status: 404 });
        const before = Date.parse(current.date_time);
        const after = Date.parse(parsed.data.date_time);
        const sessions = await sessionsDao.listSessionsByClass(current.class_id);
        if (current.status !== 'SCHEDULED' || sessions.some(other =>
            other.id !== sessionId && other.status !== 'CANCELLED' &&
            Date.parse(other.date_time) >= Math.min(before, after) &&
            Date.parse(other.date_time) <= Math.max(before, after)
        )) {
            return NextResponse.json({ error: 'Pilih waktu yang tetap menjaga urutan pertemuan kelas.' }, { status: 409 });
        }
        // The database updates unlock_at without ever detaching the lesson.
        const updated = await sessionsDao.updateSession(sessionId, { date_time: parsed.data.date_time });

        try {
            await notifyClassMembersAboutSessionChange(sessionId, 'RESCHEDULED');
        } catch (notificationError) {
            console.error('[SessionUpdate] Failed to notify class members', notificationError);
        }

        revalidatePath('/admin/classes/[id]', 'page');
        revalidatePath('/admin/classes');

        return NextResponse.json({ success: true, session: updated });
    } catch (error) {
        console.error('Error updating session:', error);
        // Be careful not to expose internal errors if strict, but 'error.message' is useful for auth
        return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal Server Error' }, { status: 500 });
    }
}
