'use client';
import { useState, type CSSProperties } from 'react';
import { money } from '../lib/format.ts';
import { addMonths, byCategory, byMonth, dailyBalance, firstMonth, monthEnd, monthsOf, periodName, periodRef, shortMonth, type Period } from '../lib/report.ts';
import type { AppState } from '../lib/types.ts';
import LineChart from './Chart.tsx';
import { Art, Count, Icon, Screen } from './ui.tsx';

const R = 54, C = 2 * Math.PI * R;
const SLOTS = 4;
/** Valor sem o "R$", para a tabela caber no celular. */
const plain = (cents: number) => money(cents).replace(/R\$\s?/, '').replace(/^-\s*/, '−');
const PRESETS: [string, number][] = [['Este mês', 1], ['3 meses', 3], ['6 meses', 6], ['12 meses', 12], ['Tudo', 0]];

export default function Insights({ state, onMenu }: { state: AppState; onMenu: () => void }) {
  const { summary: s, transactions } = state;
  const now = s.today.slice(0, 7);
  const first = firstMonth(transactions, s.today);
  const range = (n: number): Period => ({ from: n && addMonths(now, 1 - n) > first ? addMonths(now, 1 - n) : first, to: now });
  const [preset, setPreset] = useState<number | 'custom'>(1);
  const [custom, setCustom] = useState<Period>({ from: now, to: now });
  const [hover, setHover] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const p = preset === 'custom' ? custom : range(preset);
  const months = monthsOf(p);
  const rows = byMonth(transactions, state.user.openingBalance, months);
  const income = rows.reduce((a, r) => a + r.income, 0);
  const spent = rows.reduce((a, r) => a + r.spent, 0);
  const before = byMonth(transactions, state.user.openingBalance, monthsOf({ from: addMonths(p.from, -months.length), to: addMonths(p.from, -1) }))
    .reduce((a, r) => a + r.spent, 0);
  const cats = byCategory(transactions, months);
  let at = 0;
  const parts = cats.map((c, i) => {
    const start = at;
    at += c.share;
    return { ...c, start, color: i < SLOTS ? `var(--c${i + 1})` : 'var(--c0)' };
  });
  const focus = parts.find((x) => x.name === hover);
  const tip = s.signals[0];
  const all = monthsOf({ from: first, to: now });
  // Do primeiro dia com lançamento até hoje; o trecho filtrado fica destacado.
  const firstDay = transactions.filter((t) => t.kind === 'entrada' || t.kind === 'saida').map((t) => t.factDate).sort()[0] ?? s.today;
  const history = dailyBalance(transactions, state.user.openingBalance, firstDay < s.today ? firstDay : s.today, s.today);
  const pick = (name: string) => setHover(hover === name ? null : name);
  const doc = (f: string) => `/api/documents?kind=relatorio&format=${f}&ref=${periodRef(p)}`;

  return (
    <Screen>
      <header className="title">
        <button className="round menu-btn" aria-label="Abrir menu" onClick={onMenu}><Icon name="menu" /></button>
        <div><h1>Análises</h1><p>Para onde vai o seu dinheiro</p></div>
      </header>

      <div className="period" role="group" aria-label="Período">
        {PRESETS.map(([label, n]) => (
          <button key={label} className="chip" aria-pressed={preset === n} onClick={() => setPreset(n)}>{label}</button>
        ))}
        <button className="chip" aria-pressed={preset === 'custom'} onClick={() => { setCustom(p); setPreset('custom'); }}>Escolher meses</button>
      </div>
      {preset === 'custom' && (
        <div className="card fields range">
          <label>De<select value={custom.from} onChange={(e) => setCustom({ from: e.target.value, to: e.target.value > custom.to ? e.target.value : custom.to })}>
            {all.map((m) => <option key={m} value={m}>{shortMonth(m)}</option>)}</select></label>
          <label>Até<select value={custom.to} onChange={(e) => setCustom({ to: e.target.value, from: e.target.value < custom.from ? e.target.value : custom.from })}>
            {all.map((m) => <option key={m} value={m}>{shortMonth(m)}</option>)}</select></label>
        </div>
      )}

      <section className="kpis" aria-label={`Totais de ${periodName(p)}`}>
        <div className="card"><span className="label">Entradas</span><strong><Count cents={income} /></strong></div>
        <div className="card"><span className="label">Saídas</span><strong><Count cents={spent} /></strong>
          {before > 0 && <small>{Math.abs(Math.round((spent / before - 1) * 100))}% {spent <= before ? 'a menos' : 'a mais'} que {months.length === 1 ? 'no mês anterior' : 'no período anterior'}</small>}</div>
        <div className="card"><span className="label">Resultado</span><strong className={income - spent < 0 ? 'neg' : ''}><Count cents={income - spent} /></strong>
          <small>{periodName(p)}</small></div>
      </section>

      {tip && <section className="tip plan"><span className="pill gold">{tip.tone === 'atencao' ? 'Atenção' : 'Bom sinal'}</span><p>{tip.text}</p></section>}

      <div className="card">
        <LineChart points={history} today={s.today} title="Evolução do saldo" band={[`${p.from}-01`, monthEnd(p.to)]}>
          <p className="note">Do primeiro lançamento até hoje. A faixa clara marca o período escolhido. Toque ou arraste sobre o gráfico para ver cada dia.</p>
        </LineChart>
      </div>

      {months.length > 1 && (
        <section className="card months">
          <h2>Mês a mês</h2>
          <table>
            <caption className="note">Valores em reais</caption>
            <thead><tr><th>Mês</th><th>Entradas</th><th>Saídas</th><th>Resultado</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.month}><th scope="row">{shortMonth(r.month)}</th><td>{plain(r.income)}</td><td>{plain(r.spent)}</td>
                <td className={r.result < 0 ? 'neg' : ''}>{plain(r.result)}</td></tr>
            ))}</tbody>
          </table>
        </section>
      )}

      <section className="card donut" aria-label="Gastos por categoria">
        <svg viewBox="0 0 140 140" role="img" aria-label={`Total gasto ${money(spent)}; a lista abaixo traz cada categoria.`}>
          <circle className="track" cx="70" cy="70" r={R} />
          {parts.map((x, i) => (
            <circle key={`${periodRef(p)}${x.name}`} cx="70" cy="70" r={R} transform={`rotate(${x.start * 360 - 90} 70 70)`}
              style={{ stroke: x.color, strokeDasharray: `${Math.max(1, x.share * C - (parts.length > 1 ? 2 : 0))} ${C}`, '--i': i, '--c': C } as CSSProperties}
              className={hover && hover !== x.name ? 'dim' : ''} onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHover(x.name); }}
              onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover(null); }} onClick={() => pick(x.name)} />
          ))}
        </svg>
        <div>
          <span className="label">{focus ? focus.name : 'Total gasto'}</span>
          <strong className="figure"><Count cents={focus ? focus.value : spent} /></strong>
          {focus ? <span className="pill soft">{Math.round(focus.share * 100)}% do total</span> : <small>{periodName(p)}</small>}
        </div>
      </section>

      <h2>Por categoria</h2>
      {parts.length ? (
        <ul className="card list">
          {parts.map((x) => (
            <li key={x.name} className="cat-wrap" onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHover(x.name); }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover(null); }}>
              <button className="cat" aria-expanded={open === x.name} onClick={() => { setOpen(open === x.name ? null : x.name); setHover(x.name); }}>
                <span className="cat-art"><Art name={x.name} size={40} /><i style={{ background: x.color }} /></span><span><b>{x.name}</b><small>{x.count} lançamento{x.count > 1 ? 's' : ''}</small></span>
                <span className="right"><strong>{money(x.value)}</strong><small>{Math.round(x.share * 100)}%</small></span>
              </button>
              {open === x.name && (
                <ul className="sub">
                  {x.items.map((g) => <li key={g.name}><span>{g.name}<small> {g.count}×</small></span><strong>{money(g.value)}</strong></li>)}
                </ul>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="card note">Nenhum gasto registrado neste período.</p>}

      <div className="card">
        <LineChart points={s.forecast.map((f) => ({ date: f.date, value: f.balance }))} today={s.today} title="Saldo nos próximos 30 dias" step height={150}>
          <p className="note">Atrasados contam como se fossem resolvidos hoje.{s.undated > 0 && ` ${s.undated} sem data ${s.undated === 1 ? 'ficou' : 'ficaram'} fora do gráfico.`}</p>
        </LineChart>
      </div>

      {s.signals.length > 1 && <><h2>O que observar</h2><ul className="card signals">{s.signals.slice(1).map((x) => <li key={x.text} data-tone={x.tone}><b>{x.tone === 'atencao' ? 'Atenção' : 'Bom sinal'}</b> {x.text}</li>)}</ul></>}

      <section className="card report">
        <div><b>Relatório de {periodName(p)}</b><small>O PDF explica o período escolhido. A planilha completa traz todo o histórico, com painel, balanço, resultado mês a mês e gráficos.</small></div>
        <span><a className="chip" download href={doc('pdf')}>PDF do período</a><a className="chip" download href={doc('xlsx')}>Planilha completa</a></span>
      </section>
    </Screen>
  );
}
