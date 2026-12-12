import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { checkGoogleSlide, googleSlideCheckUrl } from './slideProbe';

type CheckResult = 'VERIFIED' | 'UNVERIFIED' | 'MANUAL';
type SlideCheck = { status: CheckResult; checkedAt: number };

const checkDirectory = () => path.join(process.cwd(), '.data', 'lesson-slide-checks');
const checkFile = (url: string) => path.join(checkDirectory(), createHash('sha256').update(url).digest('hex') + '.json');

async function readSlideCheck(url: string): Promise<SlideCheck | null> {
  try {
    return JSON.parse(await readFile(checkFile(url), 'utf8'));
  } catch {
    return null;
  }
}

export async function slideStatus(url: string | null): Promise<CheckResult | 'MISSING_SLIDE' | 'PENDING'> {
  if (!url) return 'MISSING_SLIDE';
  if (!googleSlideCheckUrl(url)) return 'MANUAL';

  const check = await readSlideCheck(url);
  return !check || Date.now() - check.checkedAt > 24 * 3600000 ? 'PENDING' : check.status;
}

export async function refreshSlide(url: string): Promise<CheckResult> {
  const checkUrl = googleSlideCheckUrl(url);
  if (!checkUrl) return 'MANUAL';

  const previous = await readSlideCheck(url);
  const checkedAt = Date.now();
  if (previous && checkedAt - previous.checkedAt < (previous.status === 'UNVERIFIED' ? 30 : 180) * 60000) {
    return previous.status;
  }

  const status = await checkGoogleSlide(checkUrl).catch(() => false) ? 'VERIFIED' : 'UNVERIFIED';
  const file = checkFile(url);
  await mkdir(checkDirectory(), { recursive: true, mode: 0o700 });
  const temp = file + '.' + randomUUID();
  await writeFile(temp, JSON.stringify({ status, checkedAt }), { mode: 0o600 });
  await rename(temp, file);
  return status;
}
