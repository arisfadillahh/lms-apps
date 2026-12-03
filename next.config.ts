import type { NextConfig } from 'next';
import { buildContentSecurityPolicy, shouldUpgradeInsecureRequests } from './src/lib/security/contentSecurityPolicy';

import {
  isProductionWebsitePolicyEnabled,
  PRODUCTION_WEBSITE_HOST,
  WEBSITE_POLICY_PATH,
} from './src/lib/productionWebsitePolicy';

const publicAppUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL;
const useHttpsHeaders = shouldUpgradeInsecureRequests(publicAppUrl);

const nextConfig: NextConfig = {
  agentRules: false,
  poweredByHeader: false,
  // Fix for Baileys/Pino in Next.js
  serverExternalPackages: [
    'pino',
    'pino-pretty',
    '@whiskeysockets/baileys',
    'jimp',
    'sharp',
    'puppeteer-core',
    'qrcode-terminal'
  ],
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
    ],
  },
  // Dynamic LMS pages must refetch on navigation so coach/admin dashboards
  // show newly assigned trials, payments, and evaluation tasks immediately.
  experimental: {
    staleTimes: {
      dynamic: 0,
    },
  },
  async headers() {
    return [{
      source: '/(.*)',
      headers: [
        { key: 'Content-Security-Policy', value: buildContentSecurityPolicy({ upgradeInsecureRequests: useHttpsHeaders, development: process.env.NODE_ENV === 'development' }) },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()' },
        ...(useHttpsHeaders ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] : []),
      ],
    }, {
      source: '/invoice/HC-2627-:sequence(\\d+)',
      headers: [{key:'Content-Security-Policy',value:buildContentSecurityPolicy({upgradeInsecureRequests:useHttpsHeaders,development:process.env.NODE_ENV==='development',holidayMeasurement:true})}],
    }, {
      source:'/holiday-measurement',
      headers:[{key:'Content-Security-Policy',value:buildContentSecurityPolicy({upgradeInsecureRequests:useHttpsHeaders,holidayMeasurement:true})}],
    }, ...(isProductionWebsitePolicyEnabled() ? [{
      source: '/:path*',
      has: [{ type: 'host' as const, value: PRODUCTION_WEBSITE_HOST.replaceAll('.', '[.]') }],
      headers: [
        { key: 'Link', value: `<${WEBSITE_POLICY_PATH}>; rel="describedby"; type="text/plain"` },
        { key: 'LMS-Content-Use', value: 'no-cloning, no-reverse-engineering' },
      ],
    }] : [])];
  },
};

export default nextConfig;
