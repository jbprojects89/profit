// Contas por período, usadas igualmente na tela de Análises, no PDF e na planilha.
import { addDays, monthName } from './format.ts';
import type { Transaction } from './types.ts';

/** Meses AAAA-MM, inclusive nas duas pontas. */
export type Period = { from: string; to: string };

export function addMonths(month: string, by: number) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1, 12)).toISOString().slice(0, 7);
}

export function monthsOf(p: Period) {
  const out: string[] = [];
  for (let m = p.from; m <= p.to && out.length < 600; m = addMonths(m, 1)) out.push(m);
  return out;
}

const done = (t: Transaction) => t.kind === 'entrada' || t.kind === 'saida';
export const signed = (t: Transaction) => (t.kind === 'entrada' ? t.amountCents : -t.amountCents);

/** Mês do primeiro lançamento feito; sem nenhum, o mês de hoje. */
export function firstMonth(all: Transaction[], today: string) {
  const first = all.filter(done).map((t) => t.factDate.slice(0, 7)).sort()[0];
  return first && first < today.slice(0, 7) ? first : today.slice(0, 7);
}

/** "AAAA-MM_AAAA-MM", com o fim limitado a hoje. Vazio vale "desde o início". */
export function parsePeriod(ref: string, all: Transaction[], today: string): Period {
  const m = ref.match(/^(\d{4}-(?:0[1-9]|1[0-2]))_(\d{4}-(?:0[1-9]|1[0-2]))$/);
  const now = today.slice(0, 7);
  if (!m) return { from: firstMonth(all, today), to: now };
  const [from, to] = m[1] <= m[2] ? [m[1], m[2]] : [m[2], m[1]];
  return { from: from > now ? now : from, to: to > now ? now : to };
}
export const periodRef = (p: Period) => `${p.from}_${p.to}`;

const short = (m: string) => new Intl.DateTimeFormat('pt-BR', { month: 'short', year: 'numeric', timeZone: 'UTC' })
  .format(new Date(`${m}-15T12:00:00Z`)).replace('.', '').replace(' de ', '/');
export const shortMonth = short;
export const periodName = (p: Period) => (p.from === p.to ? monthName(p.from) : `${short(p.from)} a ${short(p.to)}`);

export type MonthRow = { month: string; income: number; spent: number; result: number; end: number };

/** Entradas, saídas e saldo no fim de cada mês. */
export function byMonth(all: Transaction[], opening: number, months: string[]): MonthRow[] {
  const real = all.filter(done);
  let end = opening + real.filter((t) => t.factDate < `${months[0]}-01`).reduce((n, t) => n + signed(t), 0);
  return months.map((month) => {
    const items = real.filter((t) => t.factDate.startsWith(month));
    const income = items.filter((t) => t.kind === 'entrada').reduce((n, t) => n + t.amountCents, 0);
    const spent = items.filter((t) => t.kind === 'saida').reduce((n, t) => n + t.amountCents, 0);
    end += income - spent;
    return { month, income, spent, result: income - spent, end };
  });
}

export type Group = { name: string; value: number; count: number };
export type CatRow = Group & { share: number; items: Group[] };

/** Gastos por categoria e, dentro dela, por descrição: Alimentação > Padaria, Mercado. */
export function byCategory(all: Transaction[], months: string[]): CatRow[] {
  const set = new Set(months);
  const items = all.filter((t) => t.kind === 'saida' && set.has(t.factDate.slice(0, 7)));
  const total = items.reduce((n, t) => n + t.amountCents, 0);
  const cats = new Map<string, Map<string, Group>>();
  for (const t of items) {
    const inner = cats.get(t.category) ?? new Map<string, Group>();
    const name = t.counterparty ?? 'Sem descrição';
    const g = inner.get(name) ?? { name, value: 0, count: 0 };
    g.value += t.amountCents; g.count += 1;
    inner.set(name, g);
    cats.set(t.category, inner);
  }
  return [...cats].map(([name, inner]) => {
    const list = [...inner.values()].sort((a, b) => b.value - a.value);
    const value = list.reduce((n, g) => n + g.value, 0);
    return { name, value, count: list.reduce((n, g) => n + g.count, 0), share: total ? value / total : 0, items: list };
  }).sort((a, b) => b.value - a.value);
}

/** Saldo no fim de cada dia, do primeiro ao último dia pedido. */
export function dailyBalance(all: Transaction[], opening: number, from: string, to: string) {
  const real = all.filter(done);
  const change = new Map<string, number>();
  let run = opening;
  for (const t of real) {
    if (t.factDate < from) run += signed(t);
    else if (t.factDate <= to) change.set(t.factDate, (change.get(t.factDate) ?? 0) + signed(t));
  }
  const out: { date: string; value: number }[] = [];
  for (let d = from; d <= to && out.length < 20_000; d = addDays(d, 1)) {
    run += change.get(d) ?? 0;
    out.push({ date: d, value: run });
  }
  return out;
}

/** Último dia do mês AAAA-MM. */
export const monthEnd = (month: string) => addDays(`${addMonths(month, 1)}-01`, -1);
