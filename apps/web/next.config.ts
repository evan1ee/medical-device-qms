import type { NextConfig } from 'next';

const dev = process.env.NODE_ENV === 'development';
const policy = [
  "default-src 'self'", `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

const config: NextConfig = {
  poweredByHeader: false,
  // The API allows evidence files of 25 MB; the form around one needs a little more.
  experimental: { serverActions: { bodySizeLimit: '26mb' } },
  headers: async () => [{ source: '/(.*)', headers: [
    { key: 'Content-Security-Policy', value: policy }, { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'same-origin' },
  ] }],
};
export default config;
