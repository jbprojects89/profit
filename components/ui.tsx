'use client';
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { money, shortDate } from '../lib/format.ts';
import type { Transaction } from '../lib/types.ts';

export async function api(url: string, init?: RequestInit) {
  const res = await fetch(url, init).catch(() => { throw new Error('Sem conexão com o servidor. Tente de novo.'); });
  if (res.status === 401) location.reload();
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? 'O servidor não conseguiu concluir. Tente de novo.');
  return body;
}
export const json = (method: string, body: unknown): RequestInit =>
  ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
export type Run = (fn: () => Promise<unknown>) => Promise<boolean>;

export const nameOf = (t: Transaction) => t.counterparty ?? (t.category === 'Outros' ? 'Sem nome' : t.category);
const ART: Record<string, string> = {
  'Alimentação': 'alimentacao', 'CEAGESP / CEASA': 'ceagesp', Moradia: 'moradia', 'Contas da casa': 'contas-da-casa', Transporte: 'transporte',
  'Combustível': 'combustivel', 'Saúde': 'saude', 'Educação': 'educacao', Lazer: 'lazer', Compras: 'compras', Trabalho: 'trabalho',
  Vendas: 'vendas', Impostos: 'impostos', Outros: 'outros',
  a_pagar: 'conta-a-pagar', saida: 'conta-paga', a_receber: 'a-receber', entrada: 'recebido',
};
/** Ícone ilustrado de uma categoria ou de um tipo de lançamento. Decorativo: o nome sempre aparece ao lado. */
export const Art = ({ name, size = 44 }: { name: string; size?: number }) => (
  <img className="art" src={`/img/cat/${ART[name] ?? 'outros'}.svg`} alt="" width={size} height={size} />
);
/** Ícone da categoria com o selo da situação: certo (pago ou recebido), relógio (em aberto) ou alerta (atrasado). */
export const Badge = ({ t, today, big = false }: { t: Transaction; today: string; big?: boolean }) => {
  const open = t.kind === 'a_pagar' || t.kind === 'a_receber';
  const mark = !open ? 'certo' : t.dueDate && t.dueDate < today ? 'alerta' : 'relogio';
  return <span className={big ? 'badge big' : 'badge'}><Art name={t.category} size={big ? 68 : 44} /><i className="mark" data-mark={mark}><Icon name={mark} /></i></span>;
};
export const systemCalm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const forced = () => document.documentElement.dataset.motion === 'on';
const calm = () => systemCalm() && !forced();

/** Quem reduz movimento no sistema pode ligar as animações só neste app, neste aparelho. */
export function useMotion() {
  const [on, set] = useState(false);
  const apply = (v: boolean) => {
    if (v) document.documentElement.dataset.motion = 'on'; else delete document.documentElement.dataset.motion;
    set(v);
  };
  useEffect(() => { try { apply(localStorage.getItem('profit-motion') === 'on'); } catch { /* sem armazenamento */ } }, []);
  return [on, (v: boolean) => {
    apply(v);
    try { if (v) localStorage.setItem('profit-motion', 'on'); else localStorage.removeItem('profit-motion'); } catch { /* vale até fechar */ }
  }] as const;
}

/** Esconder valores, como o "olho" dos apps de banco. Fica salvo neste aparelho. */
export const Hidden = createContext(false);
export function useHidden() {
  const [on, set] = useState(false);
  useEffect(() => { try { set(localStorage.getItem('profit-oculto') === 'on'); } catch { /* sem armazenamento */ } }, []);
  return [on, (v: boolean) => {
    set(v);
    try { if (v) localStorage.setItem('profit-oculto', 'on'); else localStorage.removeItem('profit-oculto'); } catch { /* vale até fechar */ }
  }] as const;
}
const Masked = () => <><span aria-hidden="true">R$ ••••</span><span className="sr">Valor oculto</span></>;
/** Valor que some quando o usuário esconde os saldos. */
export const Money = ({ cents }: { cents: number }) => (useContext(Hidden) ? <Masked /> : <>{money(cents)}</>);

const PATHS: Record<string, string> = {
  inicio: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  contas: 'M3 6h18v13H3zM3 10h18M7 15h4',
  chat: 'M4 5h16v11H10l-5 4v-4H4zM8 9h8M8 12h5',
  analises: 'M5 20v-8M12 20V4M19 20v-5',
  perfil: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c1-5 4-6 8-6s7 1 8 6',
  sai: 'M7 17L17 7M9 7h8v8',
  entra: 'M17 7L7 17M15 17H7V9',
  mais: 'M12 5v14M5 12h14',
  doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  voltar: 'M15 5l-7 7 7 7',
  clipe: 'M8 12l6-6a3 3 0 014 4l-8 8a5 5 0 01-7-7l7-7',
  mic: 'M12 15a3 3 0 003-3V6a3 3 0 00-6 0v6a3 3 0 003 3zM6 12a6 6 0 0012 0M12 18v3',
  enviar: 'M5 12h14M13 6l6 6-6 6',
  parar: 'M7 7h10v10H7z',
  fechar: 'M6 6l12 12M18 6L6 18',
  certo: 'M5 12l5 5 9-10',
  relogio: 'M12 5v7l5 3',
  alerta: 'M12 4v10M12 19v.5',
  apagar: 'M9 5h11v14H9l-6-7zM12 9l5 6M17 9l-5 6',
  menu: 'M4 7h16M4 12h16M4 17h11',
  planilha: 'M4 4h16v16H4zM4 9h16M4 14h16M10 4v16',
  sair: 'M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10',
  extrato: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4M8 14h3M8 17h6',
  busca: 'M11 18a7 7 0 100-14 7 7 0 000 14zM16 16l4 4',
  olho: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  oculto: 'M3 3l18 18M10.6 5.1A10 10 0 0112 5c6 0 10 7 10 7a17 17 0 01-3.2 3.9M6.6 6.6C3.8 8.4 2 12 2 12s4 7 10 7a9.7 9.7 0 005.4-1.6M9.9 9.9a3 3 0 004.2 4.2',
  anexo: 'M12 16V4M7 9l5-5 5 5M5 20h14',
};
export const Icon = ({ name }: { name: keyof typeof PATHS | string }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

/** Conta do valor anterior até o novo. Leitores de tela recebem só o valor final. */
export function Count({ cents }: { cents: number }) {
  const hidden = useContext(Hidden);
  const [shown, setShown] = useState(cents);
  const from = useRef(0);
  useEffect(() => {
    const start = from.current;
    from.current = cents;
    if (start === cents || calm()) { setShown(cents); return; }
    const t0 = performance.now();
    let id = 0;
    const step = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - t0) / 700));
      setShown(Math.round(start + (cents - start) * (1 - (1 - k) ** 3)));
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    // Aba em segundo plano pausa a animação; o valor certo aparece mesmo assim.
    const end = setTimeout(() => setShown(cents), 900);
    return () => { cancelAnimationFrame(id); clearTimeout(end); };
  }, [cents]);
  if (hidden) return <Masked />;
  return <><span aria-hidden="true">{money(shown)}</span><span className="sr">{money(cents)}</span></>;
}

/** Camadas internas leem --px e --py (de -1 a 1) para se mover em profundidades diferentes. */
export function Parallax({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const set = (x: number, y: number) => {
    ref.current?.style.setProperty('--px', x.toFixed(3));
    ref.current?.style.setProperty('--py', y.toFixed(3));
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (calm()) return;
    const r = e.currentTarget.getBoundingClientRect();
    set(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
  };
  return <div ref={ref} className={`plx ${className}`} onPointerMove={move} onPointerLeave={() => set(0, 0)}>{children}</div>;
}

/** Tela rolável: publica a rolagem em --sy para o paralaxe vertical. */
export function Screen({ tone = 'light', children }: { tone?: 'light' | 'dark'; children: ReactNode }) {
  return (
    <main className={`screen ${tone}`} onScroll={(e) => {
      if (!calm()) e.currentTarget.style.setProperty('--sy', `${Math.min(400, e.currentTarget.scrollTop)}`);
    }}>
      <div className="screen-in">{children}</div>
    </main>
  );
}

export function Sheet({ title, tone = 'light', onClose, children }: {
  title: string; tone?: 'light' | 'dark'; onClose: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className={`sheet ${tone}`} onClose={onClose} aria-label={title}
      onClick={(e) => { if (e.target === e.currentTarget) ref.current?.close(); }}>
      <div className="sheet-in">
        <header><button className="round" aria-label="Fechar" onClick={() => ref.current?.close()}><Icon name="fechar" /></button><h2>{title}</h2><span /></header>
        {children}
      </div>
    </dialog>
  );
}

export function Row({ t, today, onOpen, i = 0, children }: {
  t: Transaction; today: string; onOpen: (t: Transaction) => void; i?: number; children?: ReactNode;
}) {
  const open = t.kind === 'a_pagar' || t.kind === 'a_receber';
  const late = open && t.dueDate && t.dueDate < today;
  const when = open ? (t.dueDate ? `${late ? 'Atrasado desde' : 'Para'} ${shortDate(t.dueDate, today)}` : 'Sem data')
    : `${t.status} ${t.factDate === today ? 'hoje' : `em ${shortDate(t.factDate, today)}`}`;
  return (
    <li className="row" style={{ '--i': Math.min(i, 10) } as CSSProperties}>
      <button className="row-main" onClick={() => onOpen(t)}>
        <Badge t={t} today={today} />
        <span className="row-text"><b>{nameOf(t)}</b><small className={late ? 'late' : ''}>{when}</small></span>
        <strong>{t.kind === 'entrada' || t.kind === 'a_receber' ? '+' : '−'}{money(t.amountCents)}</strong>
      </button>
      {children}
    </li>
  );
}
