import { createMDX } from 'fumadocs-mdx/next';

const withMDX = createMDX();

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  agentRules: false,
  ...(process.env.YIHUIMIND_STANDALONE === '1' ? { output: 'standalone' } : {}),
  distDir: process.env.NEXT_DIST_DIR || '.next',
  experimental: { optimizePackageImports: ['@phosphor-icons/react'] },
  webpack(config, { dev, isServer }) {
    if (dev && isServer) config.optimization.chunkIds = 'deterministic';
    return config;
  },
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  serverExternalPackages: ['oxc-transform', '@electric-sql/pglite'],
  async headers() {
    return [
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        source: '/manifest.webmanifest',
        headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }],
      },
    ];
  },
};

export default withMDX(nextConfig);
