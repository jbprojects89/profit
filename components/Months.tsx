'use client';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { addDays, money, monthName } from '../lib/format.ts';
import { archiveMonths, monthView, type Filter } from '../lib/months.ts';
import { addMonths, byMonth } from '../lib/report.ts';
import type { AppState, FileItem, Transaction } from '../lib/types.ts';
import { Count, Icon, Money, nameOf, Parallax, Row, Screen, systemCalm } from './ui.tsx';

const FILTERS: [Filter, string][] = [['tudo', 'Tudo'], ['entradas', 'Entradas'], ['saidas', 'Saídas'], ['contas', 'Contas'], ['comprovantes', 'Comprovantes']];
const calm = () => systemCalm() && document.documentElement.dataset.motion !== 'on';
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** "dez" no ano corrente; "dez/25" nos outros. */
function chipName(month: string, today: string) {
  const m = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' }).format(new Date(`${month}-15T12:00:00Z`)).replace('.', '');
  return month.slice(0, 4) === today.slice(0, 4) ? m : `${m}/${month.slice(2, 4)}`;
}
function dayName(date: string, today: string) {
  if (date === today) return 'Hoje';
  if (date === addDays(today, -1)) return 'Ontem';
  if (date === addDays(today, 1)) return 'Amanhã';
  return cap(new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }), timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`)));
}

/** Extrato mês a mês, como nos apps de banco: deslize para trocar de mês; cada mês traz lançamentos, contas, comprovantes e documentos. */
export default function Months({ state, onOpen, onMenu, go }: {
  state: AppState; onOpen: (t: Transaction) => void; onMenu: () => void; go: (tab: 'chat') => void;
}) {
  const { summary: s, transactions, files } = state;
  const now = s.today.slice(0, 7);
  const months = useMemo(() => archiveMonths(transactions, files, s.today), [transactions, files, s.today]);
  const [month, setMonth] = useState(now);
  const [dir, setDir] = useState(0);
  const [filter, setFilter] = useState<Filter>('tudo');
  const [search, setSearch] = useState('');
  const rail = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);

  const at = Math.max(0, months.indexOf(month));
  const go2 = (m: string) => { if (m !== month && months.includes(m)) { setDir(m > month ? 1 : -1); setMonth(m); } };
  useEffect(() => {
    rail.current?.querySelector<HTMLElement>('[aria-selected=true]')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
  }, [month]);

  const v = monthView(transactions, files, month, filter, search);
  const [row] = month <= now ? byMonth(transactions, state.user.openingBalance, [month]) : [];
  const future = month > now;
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const empty = !v.days.length && !v.bills.length && !v.files.length;

  // Deslizar na horizontal troca de mês; a rolagem vertical continua livre (touch-action: pan-y).
  const down = (e: PointerEvent) => {
    const el = e.target as HTMLElement;
    start.current = el.closest('input, .rail, .plot, a') ? null : { x: e.clientX, y: e.clientY };
  };
  const up = (e: PointerEvent) => {
    const st = start.current;
    start.current = null;
    if (!st) return;
    const dx = e.clientX - st.x, dy = e.clientY - st.y;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) go2(months[at + (dx < 0 ? 1 : -1)] ?? month);
  };

  const doc = (kind: string, format: string, ref = month) => `/api/documents?kind=${kind}&format=${format}&ref=${ref}`;

  return (
    <Screen>
      <header className="title">
        <button className="round menu-btn" aria-label="Abrir menu" onClick={onMenu}><Icon name="menu" /></button>
        <div><h1>Extrato</h1><p>Tudo separado por mês</p></div>
      </header>

      <div className="rail" ref={rail} role="tablist" aria-label="Mês">
        {months.map((m) => (
          <button key={m} role="tab" className="chip" aria-selected={m === month} aria-label={monthName(m)} data-future={m > now || undefined}
            onClick={() => go2(m)}>{chipName(m, s.today)}</button>
        ))}
      </div>

      <div className="swipe" onPointerDown={down} onPointerUp={up} onPointerCancel={() => { start.current = null; }}>
        <div key={month} className="slide" style={{ '--dir': dir } as CSSProperties}>
          <Parallax className="balance month-card">
            <i className="orb a" /><i className="orb b" /><i className="ring" />
            <div className="month-in">
              <button className="round" aria-label="Mês anterior" disabled={at === 0} onClick={() => go2(months[at - 1])}><Icon name="voltar" /></button>
              <div>
                <span className="label">{cap(monthName(month))}{month === now ? ' · mês atual' : future ? ' · futuro' : ''}</span>
                {future ? <strong className="hero"><Money cents={v.payable} /></strong> : <strong className="hero"><Count cents={v.result} /></strong>}
                <small>{future ? 'a pagar neste mês' : 'resultado do mês'}</small>
              </div>
              <button className="round next" aria-label="Próximo mês" disabled={at >= months.length - 1} onClick={() => go2(months[at + 1])}><Icon name="voltar" /></button>
            </div>
            <dl className="month-facts">
              {!future && <div><dt>Entrou</dt><dd><Money cents={v.income} /></dd></div>}
              {!future && <div><dt>Saiu</dt><dd><Money cents={v.spent} /></dd></div>}
              {row && <div><dt>Saldo no fim</dt><dd><Money cents={row.end} /></dd></div>}
              {v.payable > 0 && !future && <div><dt>A pagar</dt><dd><Money cents={v.payable} /></dd></div>}
              {v.receivable > 0 && <div><dt>A receber</dt><dd><Money cents={v.receivable} /></dd></div>}
            </dl>
          </Parallax>

          <div className="period filters" role="group" aria-label="Mostrar">
            {FILTERS.map(([id, label]) => <button key={id} className="chip" aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>)}
          </div>
          <label className="search">
            <Icon name="busca" /><span className="sr">Buscar no mês</span>
            <input type="search" placeholder="Buscar por nome, categoria ou valor" value={search} onChange={(e) => setSearch(e.target.value)} enterKeyHint="search" />
          </label>

          {v.bills.length > 0 && (
            <section className="month-block">
              <h2>Contas do mês</h2>
              <ul className="card list">{v.bills.map((t, i) => <Row key={t.id} t={t} i={i} today={s.today} onOpen={onOpen} />)}</ul>
            </section>
          )}

          {v.days.map((d) => (
            <section key={d.date} className="month-block">
              <header className="day"><h3>{dayName(d.date, s.today)}</h3><small className={d.net < 0 ? '' : 'pos'}>{d.net < 0 ? '−' : '+'}{money(Math.abs(d.net))}</small></header>
              <ul className="card list">{d.items.map((t, i) => <Row key={t.id} t={t} i={i} today={s.today} onOpen={onOpen} />)}</ul>
            </section>
          ))}

          {v.files.length > 0 && (
            <section className="month-block">
              <h2>Comprovantes</h2>
              <ul className="files">
                {v.files.map((f) => <FileTile key={f.id} f={f} tx={f.transactionId ? byId.get(f.transactionId) ?? null : null} onOpen={onOpen} />)}
              </ul>
            </section>
          )}

          {empty && (
            <p className="card note">{search ? `Nada encontrado para “${search}” em ${monthName(month)}.` : future ? 'Nenhuma conta marcada para este mês.' : 'Nada registrado neste mês.'}</p>
          )}

          <button className="wide send-file" onClick={() => go('chat')}><Icon name="clipe" />Enviar comprovante ou extrato do banco</button>

          {!future && (
            <section className="card report">
              <div><b>Documentos de {monthName(month)}</b><small>Extrato, resumo e planilha só deste mês. A planilha também traz todo o histórico nas abas seguintes.</small></div>
              <span>
                <a className="chip" download href={doc('extrato', 'pdf')}>Extrato PDF</a>
                <a className="chip" download href={doc('extrato', 'png')}>Imagem</a>
                <a className="chip" download href={doc('extrato', 'xlsx')}>Planilha</a>
                <a className="chip" download href={doc('relatorio', 'pdf', `${month}_${month}`)}>Relatório</a>
              </span>
            </section>
          )}
        </div>
      </div>
    </Screen>
  );
}

function FileTile({ f, tx, onOpen }: { f: FileItem; tx: Transaction | null; onOpen: (t: Transaction) => void }) {
  const image = f.mime.startsWith('image/');
  const body = (
    <>
      <span className="thumb">{image ? <img src={`/api/attachments/${f.id}`} alt="" loading="lazy" /> : <Icon name="doc" />}</span>
      <b>{tx ? nameOf(tx) : f.name}</b>
      <small>{tx ? `${tx.kind === 'entrada' || tx.kind === 'a_receber' ? '+' : '−'}${money(tx.amountCents)}` : 'Sem lançamento'}</small>
    </>
  );
  return (
    <li>
      {tx
        ? <button className="file" onClick={() => onOpen(tx)} aria-label={`Comprovante de ${nameOf(tx)}, ${money(tx.amountCents)}`}>{body}</button>
        : <a className="file" href={`/api/attachments/${f.id}`} target="_blank" rel="noreferrer" aria-label={`Abrir ${f.name}`}>{body}</a>}
    </li>
  );
}
