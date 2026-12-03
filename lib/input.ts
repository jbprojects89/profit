import type { TxInput } from './finance.ts';
import { isISODate } from './format.ts';
import { CATEGORIES, KINDS, METHODS } from './types.ts';

/** Valida um lançamento vindo de formulário; devolve a mensagem de erro se algo não serve. */
export function readInput(b: any): Omit<TxInput, 'attachmentId'> | string {
  const kind = KINDS.find((k) => k === b?.kind);
  const category = CATEGORIES.find((k) => k === b?.category);
  const paymentMethod = b?.paymentMethod ? METHODS.find((k) => k === b.paymentMethod) : null;
  if (!kind || !category || paymentMethod === undefined) return 'Confira tipo, categoria e forma de pagamento.';
  if (!Number.isSafeInteger(b.amountCents) || b.amountCents <= 0 || b.amountCents > 1e11) return 'Informe um valor maior que zero.';
  if (!isISODate(b.factDate) || (b.dueDate && !isISODate(b.dueDate))) return 'Confira as datas.';
  return {
    kind, category, paymentMethod, amountCents: b.amountCents, factDate: b.factDate, dueDate: b.dueDate || null,
    counterparty: String(b.counterparty ?? '').trim().slice(0, 80) || null,
  };
}
