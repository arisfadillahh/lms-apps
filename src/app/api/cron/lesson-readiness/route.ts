import { verifyCronRequest } from '@/lib/cron';
import { checkUpcomingSlides } from '@/lib/services/lessonPreflight';

export async function POST(request: Request) {
  if (!verifyCronRequest(request)) return new Response(null, { status: 401 });
  try {
    return Response.json(await checkUpcomingSlides());
  } catch {
    console.error('[Slide check] Preflight failed');
    return Response.json({ success: false }, { status: 500 });
  }
}
