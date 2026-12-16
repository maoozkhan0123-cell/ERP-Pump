import type { NextConfig } from 'next';
import { resolve } from 'node:path';

const nextConfig: NextConfig = {
  outputFileTracingRoot: resolve(__dirname, '../..'),
  outputFileTracingIncludes: {
    '/local-api/*': [
      '../../apps/local-erp/*.mjs',
      '../../certs/supabase-ca.crt',
      '../../node_modules/pg*/**/*',
      '../../node_modules/postgres-*/**/*',
      '../../node_modules/packet-reader/**/*',
      '../../node_modules/split2/**/*',
      '../../node_modules/xtend/**/*'
    ]
  },
  async rewrites() {
    return process.env.VERCEL
      ? []
      : [{ source: '/local-api/:path*', destination: 'http://127.0.0.1:4000/:path*' }];
  }
};

export default nextConfig;
