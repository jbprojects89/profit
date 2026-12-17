// Arquivo mês a mês: lançamentos, contas e comprovantes de cada mês, como a tela "Extrato" mostra.
import type { Query } from './db.ts';
import { normalize, todayISO } from './format.ts';
import { addMonths } from './report.ts';
import type { FileItem, Transaction } from './types.ts';

const done = (t: Transaction) => t.kind === 'entrada' || t.kind === 'saida';
const pending = (t: Transaction) => t.kind === 'a_pagar' || t.kind === 'a_receber';

/** Mês em que o lançamento aparece: pendência pelo vencimento (sem data, pela data do registro); o resto pela data do fato. */
export const monthOfTx = (t: Transaction) => (pending(t) ? t.dueDate ?? t.factDate : t.factDate).slice(0, 7);

/** Mês do comprovante: o do lançamento ligado a ele; solto, o do dia em que chegou. */
export function monthOfFile(createdAt: Date | string, tx: Transaction | null) {
  return tx ? monthOfTx(tx) : todayISO(new Date(createdAt)).slice(0, 7);
}

/** Do primeiro mês com algo até o mês atual, mais os meses futuros com contas marcadas (até 12 à frente). */
export function archiveMonths(all: Transaction[], files: FileItem[], today: string) {
  const now = today.slice(0, 7);
  const limit = addMonths(now, 12);
  const marks = [...all.map(monthOfTx), ...files.map((f) => f.month)];
  const first = marks.filter((m) => m < now).sort()[0] ?? now;
  const last = marks.filter((m) => m > now && m <= limit).sort().at(-1) ?? now;
  const out: string[] = [];
  for (let m = first; m <= last && out.length < 600; m = addMonths(m, 1)) out.push(m);
  return out;
}

export type Filter = 'tudo' | 'entradas' | 'saidas' | 'contas' | 'comprovantes';
export type Day = { date: string; net: number; items: Transaction[] };
export type MonthView = {
  income: number; spent: number; result: number;
  /** A pagar e a receber com vencimento no mês. */
  payable: number; receivable: number;
  days: Day[]; bills: Transaction[]; files: FileItem[];
};

/** Busca sem acento em nome, categoria, forma de pagamento, situação e valor ("85", "85,50"). */
export function matches(t: Transaction, search: string) {
  const q = normalize(search.trim());
  if (!q) return true;
  const value = (t.amountCents / 100).toFixed(2).replace('.', ',');
  const hay = normalize([t.counterparty, t.category, t.paymentMethod, t.status, value, value.replace(/,00$/, '')].filter(Boolean).join(' '));
  return q.split(/\s+/).every((w) => hay.includes(w));
}

export function monthView(all: Transaction[], files: FileItem[], month: string, filter: Filter = 'tudo', search = ''): MonthView {
  const here = all.filter((t) => monthOfTx(t) === month);
  const real = here.filter(done);
  const open = here.filter(pending);
  const total = (list: Transaction[], kind: string) => list.filter((t) => t.kind === kind).reduce((n, t) => n + t.amountCents, 0);
  const income = total(real, 'entrada'), spent = total(real, 'saida');

  const shown = real.filter((t) => (filter === 'tudo' || (filter === 'entradas' ? t.kind === 'entrada' : filter === 'saidas' && t.kind === 'saida')) && matches(t, search));
  const byDay = new Map<string, Transaction[]>();
  for (const t of shown) byDay.set(t.factDate, [...(byDay.get(t.factDate) ?? []), t]);
  const days = [...byDay].sort(([a], [b]) => b.localeCompare(a)).map(([date, items]) => ({
    date, items, net: items.reduce((n, t) => n + (t.kind === 'entrada' ? t.amountCents : -t.amountCents), 0),
  }));

  const bills = filter === 'tudo' || filter === 'contas'
    ? open.filter((t) => matches(t, search)).sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'))
    : [];
  const byId = new Map(all.map((t) => [t.id, t]));
  const monthFiles = files.filter((f) => f.month === month && (filter === 'tudo' || filter === 'comprovantes'))
    .filter((f) => !search.trim() || normalize(f.name).includes(normalize(search.trim())) || (f.transactionId && byId.has(f.transactionId) && matches(byId.get(f.transactionId)!, search)));
  return {
    income, spent, result: income - spent, payable: total(open, 'a_pagar'), receivable: total(open, 'a_receber'),
    days: filter === 'contas' || filter === 'comprovantes' ? [] : days, bills, files: monthFiles,
  };
}

/** Comprovantes do usuário, do mais novo ao mais antigo, cada um com o mês em que aparece. */
export async function listFiles(q: Query, userId: string, all: Transaction[]): Promise<FileItem[]> {
  const byFile = new Map(all.filter((t) => t.attachmentId).map((t) => [t.attachmentId!, t]));
  const rows = await q(
    `select id, name, mime, created_at from attachments where user_id=$1 and mime not like 'audio/%' order by created_at desc limit 500`, [userId]);
  return rows.map((a) => {
    const tx = byFile.get(a.id) ?? null;
    return { id: a.id, name: a.name, mime: a.mime, createdAt: new Date(a.created_at).toISOString(), transactionId: tx?.id ?? null, month: monthOfFile(a.created_at, tx) };
  });
}
