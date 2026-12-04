'use client';
import { useEffect } from 'react';

export type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
declare global { interface Window { profitInstall?: InstallPrompt | null } }

/** Registra a página de "sem internet" e guarda o convite de instalação, que o navegador entrega uma vez, ao abrir. */
export default function Pwa() {
  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {});
    const keep = (e: Event) => { e.preventDefault(); window.profitInstall = e as InstallPrompt; window.dispatchEvent(new Event('profit-install')); };
    const done = () => { window.profitInstall = null; window.dispatchEvent(new Event('profit-install')); };
    window.addEventListener('beforeinstallprompt', keep);
    window.addEventListener('appinstalled', done);
    return () => { window.removeEventListener('beforeinstallprompt', keep); window.removeEventListener('appinstalled', done); };
  }, []);
  return null;
}
