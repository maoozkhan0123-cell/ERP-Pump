import type { NextConfig } from 'next';

const backend = (process.env.BACKEND_URL || 'http://localhost:4000').replace(/\/$/, '');

const nextConfig: NextConfig = {
  // Separate build folder for the live preview server so it never clashes with `next build`.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${backend}/api/:path*` }];
  },
};

export default nextConfig;
