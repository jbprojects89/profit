import type { NextConfig } from 'next';

const config: NextConfig = {
  serverExternalPackages: ['@electric-sql/pglite', 'pg'],
  devIndicators: false,
  turbopack: { root: process.cwd() },
  // O aparelho precisa sempre buscar a versão nova do service worker.
  async headers() {
    return [{
      // Impede que outro site abra o app escondido dentro de uma moldura.
      source: '/:path*', headers: [
        { key: 'X-Frame-Options', value: 'DENY' }, { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
      ],
    }, { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }] }];
  },
};

export default config;
