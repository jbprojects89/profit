'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { Icon, Parallax, useMotion } from './ui.tsx';

/** Este aparelho já entrou em alguma conta? Quem chega pelo link de um amigo começa por Criar conta. */
const KNOWN = 'profit-tem-conta';
const isKnown = () => { try { return localStorage.getItem(KNOWN) === 'sim'; } catch { return false; } };
const remember = () => { try { localStorage.setItem(KNOWN, 'sim'); } catch { /* só volta a abrir em Criar conta */ } };

export default function Auth({ whatsapp }: { whatsapp: string }) {
  useMotion();
  const [creating, setCreating] = useState(true);
  useEffect(() => { if (isKnown()) setCreating(false); }, []);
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
      if (res.ok) { remember(); return location.reload(); }
      const body = await res.json().catch(() => ({}));
      // E-mail já cadastrado: troca para Entrar, com o que foi digitado.
      if (creating && res.status === 409) setCreating(false);
      setError(body.error ?? 'O servidor não conseguiu concluir. Tente de novo em alguns minutos.');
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
        <p className="brand">Finn Pro</p>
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
          {creating ? 'Crie uma senha' : 'Senha'}
          <input name="password" type="password" required minLength={creating ? 8 : 1}
            placeholder={creating ? 'Pelo menos 8 caracteres' : undefined}
            autoComplete={creating ? 'new-password' : 'current-password'} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary wide" disabled={busy}>{creating ? 'Criar conta' : 'Entrar'}</button>
        <button type="button" className="wide" onClick={() => { setCreating(!creating); setError(''); }}>
          {creating ? 'Já tenho conta' : 'Criar uma conta nova'}
        </button>
        {whatsapp && !creating && (
          <a className="btn link" href={`https://wa.me/${whatsapp}?text=Oi`} target="_blank" rel="noreferrer">Começar pelo WhatsApp</a>
        )}
      </form>
    </main>
  );
}
