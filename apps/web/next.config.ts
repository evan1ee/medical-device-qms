import type { NextConfig } from 'next';

const dev = process.env.NODE_ENV === 'development';
const policy = [
  "default-src 'self'", `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

const config: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // The API allows CAD files of 100 MB; the form around one needs a little more.
    serverActions: { bodySizeLimit: '101mb' },
    // The containers can't write beside the built program, so Next keeps its page cache in memory.
    isrFlushToDisk: false,
  },
  headers: async () => [{ source: '/(.*)', headers: [
    { key: 'Content-Security-Policy', value: policy }, { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'same-origin' },
  ] }],
};
export default config;
