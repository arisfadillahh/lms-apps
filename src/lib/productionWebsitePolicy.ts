export const PRODUCTION_WEBSITE_ORIGIN = 'https://lms.clev.io';
export const PRODUCTION_WEBSITE_HOST = 'lms.clev.io';
export const WEBSITE_POLICY_PATH = '/llms.txt';

export function isProductionWebsitePolicyEnabled(): boolean {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL;
  return process.env.NODE_ENV === 'production'
    && appUrl?.replace(/\/$/, '') === PRODUCTION_WEBSITE_ORIGIN;
}

export function shouldShowWebsitePolicy(host: string | null): boolean {
  return isProductionWebsitePolicyEnabled()
    && host?.toLowerCase().replace(/:443$/, '') === PRODUCTION_WEBSITE_HOST;
}
