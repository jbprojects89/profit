'use client';
import { useState, type FormEvent } from 'react';
import { Icon, Parallax, useMotion } from './ui.tsx';

export default function Auth({ whatsapp }: { whatsapp: string }) {
  useMotion();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/auth/${creating ? 'criar' : 'entrar'}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new FormData(e.currentTarget))),
      });
      if (res.ok) return location.reload();
      setError((await res.json()).error);
    } catch {
      setError('Sem conexão com o servidor. Tente de novo.');
    }
    setBusy(false);
  }

  return (
    <main className="auth" data-creating={creating}>
      <Parallax className="pitch">
        <img className="photo" src="/img/entrada.jpg" alt="" width={1000} height={1250} />
        <i className="orb a" /><i className="orb b" /><i className="ring" />
        <p className="brand">FinançasPro</p>
        <h1>Fale o que pagou. O resto fica em ordem.</h1>
        <div className="scene" aria-hidden="true">
          <p className="bubble one">Paguei 85 no Pix para a padaria</p>
          <p className="bubble two">Registrado: Pago, R$ 85,00 (Padaria) via Pix.</p>
          <p className="bubble three">Quero meu extrato em PDF</p>
          <p className="bubble four"><Icon name="doc" /> extrato.pdf</p>
        </div>
      </Parallax>
      <form className="auth-form" onSubmit={submit}>
        <h2>{creating ? 'Criar conta' : 'Entrar'}</h2>
        {creating && <label>Nome<input name="name" autoComplete="name" required /></label>}
        <label>E-mail<input name="email" type="email" autoComplete="email" required /></label>
        <label>
          Senha
          <input name="password" type="password" required minLength={creating ? 8 : 1}
            autoComplete={creating ? 'new-password' : 'current-password'} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary wide" disabled={busy}>{creating ? 'Criar conta' : 'Entrar'}</button>
        <button type="button" className="link" onClick={() => { setCreating(!creating); setError(''); }}>
          {creating ? 'Já tenho conta' : 'Criar uma conta'}
        </button>
        {whatsapp && !creating && (
          <a className="btn link" href={`https://wa.me/${whatsapp}?text=Oi`} target="_blank" rel="noreferrer">Começar pelo WhatsApp</a>
        )}
      </form>
    </main>
  );
}
