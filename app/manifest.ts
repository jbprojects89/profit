import type { MetadataRoute } from 'next';

// O que o celular usa ao instalar: nome, ícone, cores e atalhos ao segurar o ícone.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'FinançasPro',
    short_name: 'FinançasPro',
    description: 'Fale o que pagou ou recebeu e veja seu dinheiro organizado.',
    lang: 'pt-BR',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f6f0e3',
    theme_color: '#0d3b2c',
    categories: ['finance', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Assistente', short_name: 'Assistente', url: '/?aba=chat', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Extrato por mês', short_name: 'Extrato', url: '/?aba=extrato', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: 'Contas', short_name: 'Contas', url: '/?aba=contas', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
