'use client';
import { useEffect, useState } from 'react';

type Where = 'instalado' | 'pronto' | 'iphone' | 'outro' | null;

/** Cartão em Perfil: um toque no Android e no computador; passo a passo no iPhone, que não tem botão. */
export default function Install() {
  const [where, setWhere] = useState<Where>(null);
  useEffect(() => {
    const check = () => setWhere(
      matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone ? 'instalado'
        : window.profitInstall ? 'pronto'
          : /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iphone' : 'outro');
    check();
    window.addEventListener('profit-install', check);
    return () => window.removeEventListener('profit-install', check);
  }, []);
  if (!where || where === 'instalado') return null;

  async function install() {
    const p = window.profitInstall;
    if (!p) return;
    await p.prompt();
    if ((await p.userChoice).outcome === 'accepted') window.profitInstall = null;
    window.dispatchEvent(new Event('profit-install'));
  }

  return (
    <section className="card install">
      <img src="/icons/icon-192.png" alt="" width={52} height={52} />
      <div>
        <b>FinançasPro no celular</b>
        {where === 'pronto' && <small>Ícone na tela inicial e tela cheia, como um aplicativo.</small>}
        {where === 'iphone' && <small>No Safari, toque em Compartilhar (o quadrado com a seta) e depois em Adicionar à Tela de Início.</small>}
        {where === 'outro' && <small>No menu do navegador, toque em Instalar app ou Adicionar à tela inicial. No iPhone, use o Safari.</small>}
      </div>
      {where === 'pronto' && <button className="primary" onClick={install}>Instalar</button>}
    </section>
  );
}
