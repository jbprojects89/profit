import type { Query, Row } from './db.ts';
import { addDays, money, shortDate, todayISO } from './format.ts';
import type { Kind, Signal, Source, Summary, Transaction } from './types.ts';

const COLS = `id, kind, status, amount_cents::float8 as amount, counterparty, category, payment_method,
  fact_date::text as fact_date, due_date::text as due_date, attachment_id`;

const toTx = (r: Row): Transaction => ({
  id: r.id, kind: r.kind, status: r.status, amountCents: r.amount, counterparty: r.counterparty,
  category: r.category, paymentMethod: r.payment_method, factDate: r.fact_date, dueDate: r.due_date,
  attachmentId: r.attachment_id,
});

export type TxInput = Omit<Transaction, 'id' | 'status'>;
type Origin = { source: Source | 'app'; text?: string | null };

export async function listTransactions(q: Query, userId: string): Promise<Transaction[]> {
  return (await q(
    `select ${COLS} from transactions where user_id = $1 and deleted_at is null
     order by fact_date desc, created_at desc`, [userId])).map(toTx);
}

export async function getTransaction(q: Query, userId: string, id: string, includeDeleted = false) {
  const [r] = await q(
    `select ${COLS} from transactions where user_id = $1 and id = $2 ${includeDeleted ? '' : 'and deleted_at is null'}`,
    [userId, id]);
  return r ? toTx(r) : null;
}

async function log(q: Query, userId: string, id: string, type: string, o: Origin, before: unknown, after: unknown) {
  await q(
    `insert into events (user_id, transaction_id, type, source, original_text, before, after)
     values ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb)`,
    [userId, id, type, o.source, o.text ?? null, before && JSON.stringify(before), after && JSON.stringify(after)]);
}

export async function createTransaction(q: Query, userId: string, t: TxInput, o: Origin) {
  const [r] = await q(
    `insert into transactions (user_id, kind, amount_cents, counterparty, category, payment_method, fact_date, due_date, attachment_id)
     values ($1,$2,$3,$4,$5,$6,$7::date,$8::date,$9) returning ${COLS}`,
    [userId, t.kind, t.amountCents, t.counterparty, t.category, t.paymentMethod, t.factDate, t.dueDate, t.attachmentId]);
  const tx = toTx(r);
  await log(q, userId, tx.id, 'criado', o, null, tx);
  return tx;
}

export async function updateTransaction(
  q: Query, userId: string, before: Transaction, patch: Partial<TxInput>, o: Origin, type = 'editado',
) {
  const t = { ...before, ...patch };
  const [r] = await q(
    `update transactions set kind=$3, amount_cents=$4, counterparty=$5, category=$6, payment_method=$7,
       fact_date=$8::date, due_date=$9::date, attachment_id=$10, deleted_at=null
     where user_id=$1 and id=$2 returning ${COLS}`,
    [userId, before.id, t.kind, t.amountCents, t.counterparty, t.category, t.paymentMethod, t.factDate, t.dueDate, t.attachmentId]);
  const tx = toTx(r);
  await log(q, userId, tx.id, type, o, before, tx);
  return tx;
}

/** "A pagar" vira "Pago"; "a receber" vira "Recebido". O vencimento original fica guardado. */
export function settle(q: Query, userId: string, t: Transaction, o: Origin, extra: Partial<TxInput> = {}) {
  const kind: Kind = t.kind === 'a_pagar' ? 'saida' : 'entrada';
  return updateTransaction(q, userId, t, { factDate: todayISO(), ...extra, kind }, o, 'quitado');
}

export async function deleteTransaction(q: Query, userId: string, t: Transaction, o: Origin) {
  await q('update transactions set deleted_at = now() where user_id=$1 and id=$2', [userId, t.id]);
  await log(q, userId, t.id, 'excluido', o, t, null);
}

/**
 * Reverte o que a última mensagem lançou ou quitou, se nada foi alterado depois. Um áudio com três gastos é desfeito inteiro:
 * eventos da mesma transação do banco têm o mesmo xmin. O limite de tempo protege de uma migração que regrave a trilha toda.
 */
export async function undoLast(q: Query, userId: string, o: Origin): Promise<string | null> {
  const events = await q(
    `with last as (select xmin::text as tx, created_at from events where user_id=$1 order by id desc limit 1)
     select e.* from events e, last where e.user_id=$1 and e.xmin::text = last.tx and e.created_at > last.created_at - interval '10 seconds'
     order by e.id desc`, [userId]);
  if (!events.length || events.some((e) => e.type !== 'criado' && e.type !== 'quitado')) return null;
  const done: string[] = [];
  for (const e of events) {
    const cur = await getTransaction(q, userId, e.transaction_id);
    if (!cur) continue;
    if (e.type === 'criado') {
      await deleteTransaction(q, userId, cur, o);
      done.push(`removi ${describe(cur)}`);
    } else {
      const { id: _id, status: _status, ...old } = e.before as Transaction;
      const back = await updateTransaction(q, userId, cur, old, o, 'reaberto');
      done.push(`${describe(back)} voltou para "${back.status}"`);
    }
  }
  return done.length ? `Desfeito: ${done.join('; ')}.` : null;
}

export const describe = (t: Transaction) => {
  const who = t.counterparty ?? (t.category === 'Outros' ? null : t.category);
  return money(t.amountCents) + (who ? ` (${who})` : '');
};

export function summarize(all: Transaction[], openingBalance: number, today = todayISO()): Summary {
  const sum = (f: (t: Transaction) => boolean) => all.filter(f).reduce((s, t) => s + t.amountCents, 0);
  const month = today.slice(0, 7);
  const thisMonth = (t: Transaction) => t.factDate.startsWith(month);
  const monthIn = sum((t) => t.kind === 'entrada' && thisMonth(t));
  const monthOut = sum((t) => t.kind === 'saida' && thisMonth(t));
  const balance = openingBalance + sum((t) => t.kind === 'entrada') - sum((t) => t.kind === 'saida');
  const receivable = sum((t) => t.kind === 'a_receber');
  const payable = sum((t) => t.kind === 'a_pagar');
  const open = all.filter((t) => t.kind === 'a_pagar' || t.kind === 'a_receber');

  // Atrasados entram na conta de hoje; sem data ficam fora da linha do tempo.
  const forecast: Summary['forecast'] = [];
  let running = balance;
  for (let i = 0; i <= 30; i++) {
    const date = addDays(today, i);
    for (const t of open) {
      if (t.dueDate && (i === 0 ? t.dueDate <= date : t.dueDate === date))
        running += t.kind === 'a_receber' ? t.amountCents : -t.amountCents;
    }
    forecast.push({ date, balance: running });
  }

  const signals: Signal[] = [];
  const warn = (text: string) => signals.push({ tone: 'atencao', text });
  const good = (text: string) => signals.push({ tone: 'positivo', text });

  const late = open.filter((t) => t.kind === 'a_pagar' && t.dueDate && t.dueDate < today);
  const lateTotal = late.reduce((s, t) => s + t.amountCents, 0);
  if (late.length) warn(`${late.length === 1 ? '1 conta atrasada' : `${late.length} contas atrasadas`}, somando ${money(lateTotal)}.`);
  const lateIn = open.filter((t) => t.kind === 'a_receber' && t.dueDate && t.dueDate < today);
  if (lateIn.length) warn(`${money(lateIn.reduce((s, t) => s + t.amountCents, 0))} a receber já passou da data prevista.`);

  const week = open.filter((t) => t.kind === 'a_pagar' && t.dueDate && t.dueDate >= today && t.dueDate <= addDays(today, 7));
  const weekTotal = week.reduce((s, t) => s + t.amountCents, 0);
  if (week.length >= 3 || (weekTotal > 0 && weekTotal > balance * 0.5))
    warn(`${money(weekTotal)} em contas vencem nos próximos 7 dias.`);

  const negative = forecast.find((f) => f.balance < 0);
  if (balance < 0) warn(`O saldo atual está negativo em ${money(-balance)}.`);
  else if (negative) warn(`Com o que está previsto, o saldo fica negativo em ${shortDate(negative.date, today)}.`);
  if (monthOut > monthIn && monthOut > 0) warn(`No mês, saíram ${money(monthOut - monthIn)} a mais do que entraram.`);

  if (monthIn > monthOut) good(`No mês, entraram ${money(monthIn - monthOut)} a mais do que saíram.`);
  if (payable > 0 && balance >= payable) good(`O saldo atual cobre tudo que está a pagar e sobram ${money(balance - payable)}.`);
  if (!late.length && payable > 0) good('Nenhuma conta atrasada.');
  if (receivable > 0 && !lateIn.length) good(`${money(receivable)} previstos para entrar.`);

  return {
    today, balance, receivable, payable, projected: balance + receivable - payable,
    monthIn, monthOut, undated: open.filter((t) => !t.dueDate).length, forecast, signals,
  };
}
