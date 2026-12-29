import type { Metadata, Viewport } from 'next';
import { Figtree, Newsreader, Space_Grotesk } from 'next/font/google';
import Pwa from '../components/Pwa.tsx';
import { baseUrl } from '../lib/links.ts';
import './globals.css';

const display = Space_Grotesk({ subsets: ['latin'], variable: '--font-display' });
const text = Figtree({ subsets: ['latin'], variable: '--font-text' });
const quote = Newsreader({ subsets: ['latin'], style: 'italic', variable: '--font-quote' });

export const metadata: Metadata = {
  metadataBase: baseUrl() ? new URL(baseUrl()) : undefined,
  // Prévia do link no WhatsApp e nas redes.
  openGraph: { title: 'Finn Pro', description: 'Fale o que pagou ou recebeu e veja seu dinheiro organizado.', url: '/', locale: 'pt_BR', type: 'website', images: '/icons/icon-512.png' },
  title: 'Finn Pro',
  description: 'Fale o que pagou ou recebeu e veja seu dinheiro organizado.',
  applicationName: 'Finn Pro',
  appleWebApp: { capable: true, title: 'Finn Pro', statusBarStyle: 'black-translucent' },
  icons: { icon: '/icons/icon-192.png', apple: '/icons/apple-touch-icon.png' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', interactiveWidget: 'resizes-content', themeColor: '#0d3b2c' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${display.variable} ${text.variable} ${quote.variable}`}>
      <body>{children}<Pwa /></body>
    </html>
  );
}
