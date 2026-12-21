import type { NextConfig } from "next";
import { existsSync } from "node:fs";

const isProduction = process.env.NODE_ENV === 'production';
const httpsReady = process.env.SITE_HTTPS !== 'off';

const contentSecurityPolicy = (roistat = false) => [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProduction ? '' : " 'unsafe-eval'"} https://mc.yandex.ru https://yastatic.net${roistat ? ' https://*.roistat.com' : ''}`,
  `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com${roistat ? ' https://*.roistat.com' : ''}`,
  "font-src 'self' data: https://fonts.gstatic.com",
  `img-src 'self' data: blob: https://mc.yandex.ru https://*.yandex.ru https://*.yandex.net https://*.maps.2gis.com${roistat ? ' https://*.roistat.com' : ''}`,
  `connect-src 'self' https://mc.yandex.ru https://*.yandex.ru wss://mc.yandex.ru${isProduction ? '' : ' ws: http://localhost:* http://127.0.0.1:*'}${roistat ? ' https://*.roistat.com' : ''}`,
  `frame-src 'self' https://yandex.ru https://*.yandex.ru https://*.yclients.com https://wahelp.ru https://*.wahelp.ru${roistat ? ' https://*.roistat.com' : ''}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://*.yclients.com",
  "frame-ancestors 'self'",
  ...(isProduction && httpsReady ? ['upgrade-insecure-requests'] : []),
].join('; ');

const financeBusiness = existsSync('./lib/finance/business.local.ts')
  ? './lib/finance/business.local.ts'
  : './lib/finance/business.example.ts';

const nextConfig: NextConfig = {
  turbopack: { resolveAlias: { '#finance-business': financeBusiness } },
  distDir: 'node_modules/.cache/next',
  allowedDevOrigins: ['127.0.0.1', 'localhost', '192.168.0.216', '192.168.0.179', '172.20.10.8', '192.168.0.120'],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
          { key: 'X-DNS-Prefetch-Control', value: 'off' },
          ...(httpsReady
            ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]
            : []),
          { key: 'Content-Security-Policy', value: contentSecurityPolicy() },
        ],
      },
      { source: '/', headers: [{ key: 'Content-Security-Policy', value: contentSecurityPolicy(true) }] },
      ...['/admin/:path*', '/worker/:path*'].map((source) => ({
        source,
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      })),
      {
        source: '/api/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      {
        source: '/images/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' }],
      },
      {
        source: '/documents/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' }],
      },
      {
        source: '/api/worker/:path*',
        headers: [{ key: 'Cache-Control', value: 'private, no-store' }],
      },
      {
        source: '/api/admin/:path*',
        headers: [{ key: 'Cache-Control', value: 'no-store' }],
      },
      {
        source: '/api/calendar-note',
        headers: [{ key: 'Cache-Control', value: 'no-store' }],
      },
    ];
  },
  images: {
    formats: ['image/avif', 'image/webp'],
  },
  reactStrictMode: true,
};

export default nextConfig;
