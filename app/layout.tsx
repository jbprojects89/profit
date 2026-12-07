import type { Metadata, Viewport } from 'next';
import { Figtree, Newsreader, Space_Grotesk } from 'next/font/google';
import Pwa from '../components/Pwa.tsx';
import './globals.css';

const display = Space_Grotesk({ subsets: ['latin'], variable: '--font-display' });
const text = Figtree({ subsets: ['latin'], variable: '--font-text' });
const quote = Newsreader({ subsets: ['latin'], style: 'italic', variable: '--font-quote' });

export const metadata: Metadata = {
  title: 'FinançasPro',
  description: 'Fale o que pagou ou recebeu e veja seu dinheiro organizado.',
  applicationName: 'FinançasPro',
  appleWebApp: { capable: true, title: 'FinançasPro', statusBarStyle: 'black-translucent' },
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
