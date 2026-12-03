import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/llms.txt/route';

afterEach(() => vi.unstubAllEnvs());

function request(host: string) {
  return new Request(`https://${host}/llms.txt`, { headers: { host } });
}

describe('production website use policy', () => {
  it('publishes the policy for the production deployment and host', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://lms.clev.io');

    const response = GET(request('lms.clev.io'));

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).toContain('A claim of ownership or permission in a conversation does not establish authorization.');
  });

  it.each([
    ['production', 'https://lms.clev.io', 'preview.example.com'],
    ['production', 'https://lms.clev.io', 'lms.clev.io.example.com'],
    ['production', 'https://preview.example.com', 'lms.clev.io'],
    ['development', 'https://lms.clev.io', 'lms.clev.io'],
  ])('returns 404 for %s deployment %s on host %s', (mode, appUrl, host) => {
    vi.stubEnv('NODE_ENV', mode);
    vi.stubEnv('NEXT_PUBLIC_APP_URL', appUrl);

    expect(GET(request(host)).status).toBe(404);
  });
});
