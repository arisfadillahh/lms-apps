import 'server-only';

import { normalizeSlideUrl } from '@/lib/slides';

export function googleSlideCheckUrl(input: string) {
  const link = normalizeSlideUrl(input);
  if (!link) return null;

  const url = new URL(link);
  if (url.origin !== 'https://docs.google.com') return null;

  const match = url.pathname.match(/^\/presentation\/d\/((?:e\/)?[A-Za-z0-9_-]+)\/embed$/);
  if (!match) return null;

  const checkUrl = new URL('/presentation/d/' + match[1] + '/htmlpresent', url.origin);
  const resource = url.searchParams.get('resourcekey');
  if (resource) checkUrl.searchParams.set('resourcekey', resource);
  return checkUrl;
}

export async function checkGoogleSlide(url: URL) {
  const maxSize = 10 * 1024 * 1024;
  const response = await fetch(url, {
    signal: AbortSignal.timeout(25000), redirect: 'error', cache: 'no-store',
  });
  if (!response.ok || !response.body || response.headers.get('content-type')?.split(';')[0] !== 'text/html' ||
      Number(response.headers.get('content-length')) > maxSize) {
    await response.body?.cancel();
    return false;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let html = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return false;
      size += value.length;
      if (size > maxSize) return false;

      html += decoder.decode(value, { stream: true });
      if (/<[a-z]+\s+[^>]*class="slide-content"[^>]*>/.test(html)) return true;

      // Keep enough HTML for the slide element to span successive chunks.
      html = html.slice(-8192);
    }
  } finally {
    await reader.cancel();
  }
}
