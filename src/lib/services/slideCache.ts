import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { normalizeSlideUrl } from '@/lib/slides';

const slideDirectory = () => path.join(process.cwd(), '.data', 'lesson-slides');

export function slideKey(url: string) {
  return createHash('sha256').update(normalizeSlideUrl(url) ?? url).digest('hex');
}

type SlideCheck = {
  status: 'VERIFIED' | 'UNVERIFIED' | 'MANUAL';
  checkedAt: number;
  backup?: { revision: string; pages: number; savedAt: number; size: number };
};

export const backupFile = (url: string) => path.join(slideDirectory(), slideKey(url) + '.pdf');
const checkFile = (url: string) => path.join(slideDirectory(), slideKey(url) + '.json');

export async function readSlideCheck(url: string): Promise<SlideCheck | null> {
  try {
    const check: SlideCheck = JSON.parse(await readFile(checkFile(url), 'utf8'));
    if (check.backup && (await stat(backupFile(url))).size !== check.backup.size) return null;
    return check;
  } catch {
    return null;
  }
}

export async function slideAvailability(input: string | null | undefined, sessionId: string) {
  const url = normalizeSlideUrl(input);
  const check = url && await readSlideCheck(url);
  const backup = check && check.backup ? '/api/coach/sessions/' + sessionId + '/slide-backup' : null;
  const status: SlideCheck['status'] | 'PENDING' | 'MISSING_SLIDE' = !url ? 'MISSING_SLIDE' : !check || Date.now() - check.checkedAt > 24 * 3600000
    ? 'PENDING' : check.status;
  return { status, backup, primary: status === 'UNVERIFIED' && backup ? backup : url };
}

async function publish(file: string, contents: string | Uint8Array) {
  await mkdir(slideDirectory(), { recursive: true, mode: 0o700 });
  const temp = file + '.' + randomUUID();
  await writeFile(temp, contents, { mode: 0o600 });
  await rename(temp, file);
}

export async function refreshSlide(url: string) {
  const { slideSource, probeSlide } = await import('./slideProbe');
  const previous = await readSlideCheck(url);
  const checkedAt = Date.now();
  const age = checkedAt - (previous?.checkedAt ?? 0);
  if (previous && age < (previous.status === 'UNVERIFIED' ? 30 : 180) * 60000) return previous;
  const source = slideSource(url);
  const check: SlideCheck = { status: source ? 'UNVERIFIED' : 'MANUAL', checkedAt, backup: previous?.backup };
  if (source) {
    try {
      const current = await probeSlide(source, previous?.backup?.revision);
      if (current.bytes) {
        await publish(backupFile(url), current.bytes);
        check.backup = { revision: current.revision, pages: current.pages, size: current.bytes.length, savedAt: checkedAt };
      }
      check.status = 'VERIFIED';
    } catch {
      // A temporary outage must not invalidate the last complete file.
      console.warn('[Slide check] Unable to verify', slideKey(url).slice(0, 12));
    }
  }
  await publish(checkFile(url), JSON.stringify(check));
  return check;
}
