'use client';
import { useState, type CSSProperties } from 'react';
import { money, monthName } from '../lib/format.ts';
import type { AppState } from '../lib/types.ts';
import Forecast from './Forecast.tsx';
import { Count, Screen } from './ui.tsx';

const R = 54, C = 2 * Math.PI * R;
const SLOTS = 4;

const shift = (m: string, by: number) => {
  const [y, n] = m.split('-').map(Number);
  return new Date(Date.UTC(y, n - 1 + by, 1, 12)).toISOString().slice(0, 7);
};

export default function Insights({ state }: { state: AppState }) {
  const { summary: s, transactions } = state;
  const current = s.today.slice(0, 7);
  const [month, setMonth] = useState(current);
  const [hover, setHover] = useState<string | null>(null);
  const spent = (m: string) => transactions.filter((t) => t.kind === 'saida' && t.factDate.startsWith(m));
  const items = spent(month);
  const total = items.reduce((n, t) => n + t.amountCents, 0);
  const before = spent(shift(month, -1)).reduce((n, t) => n + t.amountCents, 0);
  const by = new Map<string, { value: number; count: number }>();
  for (const t of items) {
    const c = by.get(t.category) ?? { value: 0, count: 0 };
    by.set(t.category, { value: c.value + t.amountCents, count: c.count + 1 });
  }
  const ranked = [...by].sort((a, b) => b[1].value - a[1].value);
  // As quatro maiores têm cor própria; o restante divide o cinza.
  let at = 0;
  const parts = ranked.map(([name, v], i) => {
    const share = v.value / total;
    const start = at;
    at += share;
    return { name, ...v, share, start, color: i < SLOTS ? `var(--c${i + 1})` : 'var(--c0)' };
  });
  const focus = parts.find((p) => p.name === hover);
  const tip = s.signals[0];

  return (
    <Screen>
      <header className="title"><div><h1>Análises</h1><p>Para onde vai o seu dinheiro</p></div>
        <select aria-label="Mês" value={month} onChange={(e) => setMonth(e.target.value)}>
          {Array.from({ length: 12 }, (_, i) => shift(current, -i)).map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
        </select>
      </header>
      <section className="card donut" aria-label="Gastos por categoria">
        <svg viewBox="0 0 140 140" role="img" aria-label={`Total gasto ${money(total)}; a lista abaixo traz cada categoria.`}>
          <circle className="track" cx="70" cy="70" r={R} />
          {parts.map((p, i) => (
            <circle key={`${month}${p.name}`} cx="70" cy="70" r={R} transform={`rotate(${p.start * 360 - 90} 70 70)`}
              style={{ stroke: p.color, strokeDasharray: `${Math.max(1, p.share * C - (parts.length > 1 ? 2 : 0))} ${C}`, '--i': i, '--c': C } as CSSProperties}
              className={hover && hover !== p.name ? 'dim' : ''} onPointerEnter={() => setHover(p.name)} onPointerLeave={() => setHover(null)} />
          ))}
        </svg>
        <div>
          <span className="label">{focus ? focus.name : 'Total gasto'}</span>
          <strong className="figure"><Count cents={focus ? focus.value : total} /></strong>
          {before > 0 && !focus && <span className="pill soft">{Math.abs(Math.round((total / before - 1) * 100))}% {total <= before ? 'a menos' : 'a mais'} que no mês anterior</span>}
          {focus && <span className="pill soft">{Math.round(focus.share * 100)}% do total</span>}
        </div>
      </section>
      {tip && <section className="tip plan"><span className="pill gold">{tip.tone === 'atencao' ? 'Atenção' : 'Bom sinal'}</span><p>{tip.text}</p></section>}
      <h2>Por categoria</h2>
      {parts.length ? (
        <ul className="card list">
          {parts.map((p) => (
            <li key={p.name} className="cat" onPointerEnter={() => setHover(p.name)} onPointerLeave={() => setHover(null)}>
              <i style={{ background: p.color }} /><span><b>{p.name}</b><small>{p.count} lançamento{p.count > 1 ? 's' : ''}</small></span>
              <span className="right"><strong>{money(p.value)}</strong><small>{Math.round(p.share * 100)}%</small></span>
            </li>
          ))}
        </ul>
      ) : <p className="card note">Nenhum gasto registrado neste mês.</p>}
      <div className="card"><Forecast summary={s} /></div>
      {s.signals.length > 1 && <><h2>O que observar</h2><ul className="card signals">{s.signals.slice(1).map((x) => <li key={x.text} data-tone={x.tone}><b>{x.tone === 'atencao' ? 'Atenção' : 'Bom sinal'}</b> {x.text}</li>)}</ul></>}
    </Screen>
  );
}
