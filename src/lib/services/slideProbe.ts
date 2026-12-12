import 'server-only';

import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';

const maxPdf = 45 * 1024 * 1024;
const digest = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');

export function slideSource(input: string) {
  const url = new URL(input);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const match = url.pathname.match(/^\/presentation\/d\/((?:e\/)?[A-Za-z0-9_-]+)\/embed$/);
  if (url.host === 'docs.google.com' && match) {
    const root = 'https://docs.google.com/presentation/d/' + match[1];
    const resource = url.searchParams.get('resourcekey');
    return { kind: 'google', root, url: root + '/htmlpresent' + (resource ? '?resourcekey=' + encodeURIComponent(resource) : '') };
  }
  if (url.origin === process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '') &&
      /^\/storage\/v1\/object\/public\/reports\/lesson-slides\/[\w./-]+\.pdf$/i.test(url.pathname)) {
    return { kind: 'pdf', root: url.origin, url: url.href };
  }
  return null;
}

// Only fetch exact provider paths. A login prompt or redirect cannot prove Coach access.
async function download(url: string, type: string, limit: number) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(25000), redirect: 'error', cache: 'no-store',
  });
  if (!response.ok || !response.body || response.headers.get('content-type')?.split(';')[0] !== type ||
      Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw new Error('Unexpected slide response');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error('Slide too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, size);
}

export function googlePages(html: string, root: string) {
  const tags = html.match(/<[a-z]+\s+[^>]*class="slide-content"[^>]*>/g) ?? [];
  if (!tags.length || tags.length > 100) throw new Error('No complete presentation');
  return tags.map(tag => {
    const address = tag.match(/background-image:\s*url\(([^)]+)\)/)?.[1]?.replaceAll('&amp;', '&');
    if (!address) throw new Error('Missing page');
    const url = new URL(address);
    if (url.origin + url.pathname !== root + '/viewpage' || url.username || url.password ||
        !url.searchParams.get('pageid') || url.searchParams.get('format') !== 'png') {
      throw new Error('Unexpected page');
    }
    // The HTML viewer overlays text separately. Request the full slide instead.
    url.searchParams.set('showText', '1');
    return url;
  });
}

export async function verifyPdf(bytes: Uint8Array) {
  if (bytes.length > maxPdf || Buffer.from(bytes.subarray(0, 5)).toString() !== '%PDF-') throw new Error('Invalid PDF');
  const pdf = await PDFDocument.load(bytes, { throwOnInvalidObject: true });
  if (pdf.isEncrypted || !pdf.getPageCount()) throw new Error('Unreadable PDF');
  return pdf.getPageCount();
}

export async function probeSlide(source: NonNullable<ReturnType<typeof slideSource>>, previous?: string) {
  if (source.kind === 'pdf') {
    const bytes = await download(source.url, 'application/pdf', maxPdf);
    return { bytes, pages: await verifyPdf(bytes), revision: digest(bytes) };
  }

  const html = await download(source.url, 'text/html', 10 * 1024 * 1024);
  const pages = googlePages(html.toString(), source.root);
  const revision = digest(JSON.stringify(pages.map(({ searchParams: p }) => [p.get('pageid'), p.get('rev')])));
  if (revision === previous && pages.every(page => page.searchParams.has('rev'))) {
    return { pages: pages.length, revision, bytes: null };
  }
  // Build off the request path, publishing only after every page has rendered.
  const pdf = await PDFDocument.create();
  let size = 0;
  for (let i = 0; i < pages.length; i += 3) {
    const images = await Promise.all(pages.slice(i, i + 3).map(async page => {
      const png = await download(page.href, 'image/png', 12 * 1024 * 1024);
      return sharp(png, { limitInputPixels: 16_000_000 }).flatten({ background: 'white' }).jpeg({ quality: 88 }).toBuffer();
    }));
    for (const image of images) {
      size += image.length;
      if (size > maxPdf) throw new Error('Backup too large');
      const jpg = await pdf.embedJpg(image);
      pdf.addPage([jpg.width, jpg.height]).drawImage(jpg);
    }
  }
  const bytes = await pdf.save();
  if (await verifyPdf(bytes) !== pages.length) throw new Error('Incomplete backup');
  return { bytes, pages: pages.length, revision };
}
