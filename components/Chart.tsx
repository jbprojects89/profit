'use client';
import { useId, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { money, shortDate } from '../lib/format.ts';

type Pt = { date: string; value: number };
const W = 720, TOP = 12, BOTTOM = 10;

/**
 * Linha do saldo com cruz e balão. Funciona com mouse, dedo (arrastar para os lados) e setas do teclado.
 * "band" destaca um trecho, como os meses escolhidos no filtro.
 */
export default function LineChart({ points, today, title, step = false, band, height = 180, children }: {
  points: Pt[]; today: string; title: string; step?: boolean; band?: [string, string]; height?: number; children?: ReactNode;
}) {
  const [at, setAt] = useState<number | null>(null);
  const fill = useId().replace(/:/g, '');
  const H = height;
  const n = Math.max(points.length, 2);
  const values = points.map((p) => p.value);
  const lo = Math.min(0, ...values), hi = Math.max(0, ...values);
  const pad = (hi - lo) * 0.08 || 100;
  const top = hi + pad, bottom = lo < 0 ? lo - pad : lo;
  const x = (i: number) => (i / (n - 1)) * W;
  const y = (v: number) => TOP + ((top - v) / (top - bottom || 1)) * (H - TOP - BOTTOM);
  const line = points.map((p, i) => (i ? (step ? `H${x(i)}V${y(p.value)}` : `L${x(i)} ${y(p.value)}`) : `M0 ${y(p.value)}`)).join('');
  const area = points.length ? `${line}V${H}H0Z` : '';
  const shown = points[at ?? points.length - 1];
  const index = (d: string) => Math.max(0, points.findIndex((p) => p.date >= d));
  const b = band && points.length ? [index(band[0]), band[1] >= points[points.length - 1].date ? points.length - 1 : Math.max(0, index(band[1]))] : null;

  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))));
  };
  const key = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'End' ? 1e6 : e.key === 'Home' ? -1e6 : 0;
    if (!d) return;
    e.preventDefault();
    setAt(Math.max(0, Math.min(points.length - 1, (at ?? points.length - 1) + d)));
  };
  if (!shown) return null;
  const left = (x(at ?? points.length - 1) / W) * 100;
  const mid = points[Math.floor((points.length - 1) / 2)];

  return (
    <section className="chart" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <p aria-live="polite">{shortDate(shown.date, today)}: <strong>{money(shown.value)}</strong></p>
      </header>
      <div className="plot" style={{ height: H }} tabIndex={0} role="img"
        aria-label={`${title}: de ${money(values[0])} em ${shortDate(points[0].date, today)} a ${money(values[values.length - 1])} em ${shortDate(points[points.length - 1].date, today)}. Use as setas para ver cada dia.`}
        onPointerDown={pick} onPointerMove={pick} onKeyDown={key}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') setAt(null); }} onBlur={() => setAt(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <defs><linearGradient id={fill} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--c1)" stopOpacity=".22" /><stop offset="1" stopColor="var(--c1)" stopOpacity="0" /></linearGradient></defs>
          {b && <rect className="band" x={x(b[0])} width={Math.max(2, x(b[1]) - x(b[0]))} y="0" height={H} />}
          {[0.25, 0.5, 0.75].map((k) => <line key={k} className="grid" x1="0" x2={W} y1={TOP + k * (H - TOP - BOTTOM)} y2={TOP + k * (H - TOP - BOTTOM)} />)}
          {lo < 0 && <line className="zero" x1="0" x2={W} y1={y(0)} y2={y(0)} />}
          <path className="area" d={area} fill={`url(#${fill})`} />
          <path className="line" d={line} />
          {at !== null && <line className="cross" x1={x(at)} x2={x(at)} y1="0" y2={H} />}
        </svg>
        {at === null && <span className="scale top">{money(top - pad)}</span>}
        {lo < 0 && <span className="scale" style={{ top: `${(y(0) / H) * 100}%` }}>R$ 0</span>}
        <i className="dot" style={{ left: `${left}%`, top: `${(y(shown.value) / H) * 100}%` }} />
        {at !== null && <span className="bubble-tip" style={{ left: `clamp(4.5rem, ${left}%, calc(100% - 4.5rem))` }}>
          {shortDate(shown.date, today)}<b>{money(shown.value)}</b></span>}
      </div>
      <div className="axis"><span>{shortDate(points[0].date, today)}</span>{mid && <span>{shortDate(mid.date, today)}</span>}<span>{shortDate(points[points.length - 1].date, today)}</span></div>
      {children}
    </section>
  );
}
