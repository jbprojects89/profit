'use client';
import { useState, type PointerEvent } from 'react';
import { money, shortDate } from '../lib/format.ts';
import type { Summary } from '../lib/types.ts';

const W = 720, H = 170, TOP = 14, BOTTOM = 26;

/** Saldo previsto em degraus: cada conta ou recebimento muda o patamar no seu dia. */
export default function Forecast({ summary }: { summary: Summary }) {
  const pts = summary.forecast;
  const [at, setAt] = useState<number | null>(null);
  const values = pts.map((p) => p.balance);
  const lo = Math.min(0, ...values), hi = Math.max(0, ...values);
  const span = hi - lo || 1;
  const x = (i: number) => (i / (pts.length - 1)) * W;
  const y = (v: number) => TOP + ((hi - v) / span) * (H - TOP - BOTTOM);
  const path = pts.map((p, i) => (i ? `H${x(i)}V${y(p.balance)}` : `M0 ${y(p.balance)}`)).join('');
  const shown = at === null ? pts[pts.length - 1] : pts[at];

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1)))));
  };

  return (
    <section className="forecast" aria-labelledby="fc">
      <header>
        <h2 id="fc">Saldo nos próximos 30 dias</h2>
        <p aria-live="polite">{shortDate(shown.date, summary.today)}: <strong>{money(shown.balance)}</strong></p>
      </header>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" tabIndex={0}
        aria-label={`Saldo previsto de ${money(values[0])} hoje a ${money(values[30])} em 30 dias. Use as setas para ver cada dia.`}
        onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
          if (d) { e.preventDefault(); setAt(Math.max(0, Math.min(30, (at ?? 0) + d))); }
        }}>
        <line className="zero" x1="0" x2={W} y1={y(0)} y2={y(0)} />
        <path className="step" d={path} />
        {at !== null && <line className="cross" x1={x(at)} x2={x(at)} y1={TOP} y2={H - BOTTOM} />}
      </svg>
      <div className="axis"><span>Hoje</span><span>{shortDate(pts[15].date, summary.today)}</span><span>{shortDate(pts[30].date, summary.today)}</span></div>
      <p className="note">
        A linha fina marca R$ 0. Atrasados contam como se fossem resolvidos hoje.
        {summary.undated > 0 && ` ${summary.undated} sem data ${summary.undated === 1 ? 'ficou' : 'ficaram'} fora do gráfico.`}
      </p>
    </section>
  );
}
