// Perguntas sobre o dinheiro do usuário. Todas as respostas saem dos registros, por cálculo.
import { describe } from './finance.ts';
import { addDays, money, monthName, normalize, parseBRL, shortDate } from './format.ts';
import { categoryOf } from './parser.ts';
import { CATEGORIES, type Summary, type Transaction } from './types.ts';

export const SUGGESTED = [
  'Quanto gastei este mês?', 'Onde gastei mais?', 'Qual foi o maior gasto?', 'Quem me deve?',
  'O que vence esta semana?', 'Posso gastar 200?', 'Tenho conta atrasada?', 'Como registrar?',
];

export const isQuestion = (text: string) => {
  const n = normalize(text);
  return /^(quanto|quantos|qual|quais|quem|quando|posso|da pra|da para|onde|como|o que|maior|tenho (conta|algo|alguma))\b/.test(n) || n.endsWith('?');
};

const MONTHS = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

export function shiftMonth(month: string, by: number) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1, 12)).toISOString().slice(0, 7);
}

export function parseMonth(n: string, today: string): string | null {
  const cur = today.slice(0, 7);
  if (/\bmes passado\b/.test(n)) return shiftMonth(cur, -1);
  const i = MONTHS.findIndex((m) => new RegExp(`\\b${m}\\b`).test(n));
  if (i < 0) return null;
  const year = n.match(/\b(20\d{2})\b/)?.[1];
  const guess = `${year ?? cur.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`;
  return !year && guess > cur ? shiftMonth(guess, -12) : guess;
}

function period(n: string, today: string): { from: string; to: string; label: string } {
  const month = parseMonth(n, today);
  if (month) return { from: `${month}-01`, to: `${month}-31`, label: `em ${monthName(month)}` };
  if (/\bhoje\b/.test(n)) return { from: today, to: today, label: 'hoje' };
  if (/\bontem\b/.test(n)) return { from: addDays(today, -1), to: addDays(today, -1), label: 'ontem' };
  if (/\bsemana\b|\b7 dias\b/.test(n)) return { from: addDays(today, -6), to: today, label: 'nos últimos 7 dias' };
  if (/\b(este ano|no ano|neste ano)\b/.test(n)) return { from: `${today.slice(0, 4)}-01-01`, to: today, label: 'neste ano' };
  return { from: `${today.slice(0, 7)}-01`, to: today, label: 'neste mês' };
}

const total = (l: Transaction[]) => l.reduce((s, t) => s + t.amountCents, 0);
const list = (l: Transaction[], today: string) => l.slice(0, 10)
  .map((t) => `${t.dueDate ? shortDate(t.dueDate, today) : 'Sem data'}: ${describe(t)}`).join('\n');

export function answer(text: string, all: Transaction[], s: Summary): string | null {
  const n = normalize(text);
  const today = s.today;
  const open = (k: string) => all.filter((t) => t.kind === k).sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));

  if (/\bcomo\b.*\b(registr|lanc|funciona|us[oa])/.test(n))
    return 'Escreva como você fala: "paguei 85 no Pix para a padaria", "recebi 1.800 hoje" ou "tenho 350 para pagar dia 20". Se faltar algo, eu pergunto. Para dar baixa, diga "paguei a conta de luz".';

  if (/\b(posso|da pra|da para)\b.*\bgast/.test(n)) {
    const cents = parseBRL(n.match(/\d+(?:[.,]\d+)*/)?.[0] ?? '');
    if (!cents) return 'Diga o valor, por exemplo: "posso gastar 200?".';
    const low = s.forecast.reduce((a, b) => (b.balance < a.balance ? b : a));
    const left = low.balance - cents;
    return `Gastando ${money(cents)} hoje, seu menor saldo previsto nos próximos 30 dias seria ${money(left)}, em ${shortDate(low.date, today)}. ` +
      (left < 0 ? 'Faltaria dinheiro para o que já está previsto.' : 'O que já está previsto continuaria coberto.') +
      (s.undated ? ` Há ${s.undated} item(ns) sem data fora dessa conta.` : '');
  }
  if (/\batrasad|\bvencid/.test(n)) {
    const late = open('a_pagar').filter((t) => t.dueDate && t.dueDate < today);
    return late.length ? `Contas atrasadas: ${money(total(late))}\n${list(late, today)}` : 'Nenhuma conta atrasada.';
  }
  if (/\b(vence|vencem|vencendo)\b/.test(n)) {
    const to = /\bhoje\b/.test(n) ? today : /\bamanha\b/.test(n) ? addDays(today, 1) : /\bmes\b/.test(n) ? `${today.slice(0, 7)}-31` : addDays(today, 7);
    const due = open('a_pagar').filter((t) => t.dueDate && t.dueDate >= today && t.dueDate <= to);
    const until = to > addDays(today, 7) ? 'até o fim do mês' : `até ${shortDate(to, today)}`;
    return due.length ? `Vencem ${until}: ${money(total(due))}\n${list(due, today)}` : `Nada vence ${until}.`;
  }
  if (/\b(quem|quanto)\b.*\b(me dev|deve)/.test(n)) {
    const l = open('a_receber');
    return l.length ? `Você tem ${money(total(l))} a receber:\n${list(l, today)}` : 'Ninguém está registrado como devendo para você.';
  }
  if (/\bsaldo\b/.test(n)) return `Saldo atual: ${money(s.balance)}. Projetado: ${money(s.projected)}.`;

  const incoming = /\b(recebi|entrou|entraram|ganhei|recebido|vendi)\b/.test(n);
  const p = period(n, today);
  const inPeriod = all.filter((t) => t.kind === (incoming ? 'entrada' : 'saida') && t.factDate >= p.from && t.factDate <= p.to);

  if (/\bonde\b.*\bgast|\bcategoria/.test(n)) {
    const by = new Map<string, number>();
    for (const t of inPeriod) by.set(t.category, (by.get(t.category) ?? 0) + t.amountCents);
    const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const sum = total(inPeriod);
    return top.length
      ? `Seus gastos ${p.label}, por categoria:\n${top.map(([c, v]) => `${c}: ${money(v)} (${Math.round((v / sum) * 100)}%)`).join('\n')}`
      : `Nenhum gasto registrado ${p.label}.`;
  }
  if (/\bmaior\b/.test(n)) {
    const top = [...inPeriod].sort((a, b) => b.amountCents - a.amountCents)[0];
    return top ? `${incoming ? 'Maior entrada' : 'Maior gasto'} ${p.label}: ${describe(top)}, em ${shortDate(top.factDate, today)}.` : `Nenhum registro ${p.label}.`;
  }
  if (/\b(gastei|gasto|gastos|paguei|saiu|sairam|comprei|recebi|entrou|entraram|ganhei|vendi)\b/.test(n)) {
    // Primeiro procura um nome já usado; depois, uma categoria.
    const has = (w: string) => ` ${n.replace(/[?!.,]/g, ' ')} `.includes(` ${normalize(w)} `);
    const name = [...new Set(all.map((t) => t.counterparty).filter((c): c is string => Boolean(c)))]
      .sort((a, b) => b.length - a.length).find(has);
    const cat = name ? null : CATEGORIES.find(has) ?? (incoming ? null : categoryOf(n));
    const hit = inPeriod.filter((t) => (name ? normalize(t.counterparty ?? '') === normalize(name) : cat ? t.category === cat : true));
    const about = name ? ` com ${name}` : cat ? ` em ${cat}` : '';
    return hit.length
      ? `${incoming ? 'Entraram' : 'Você gastou'} ${money(total(hit))}${about} ${p.label}, em ${hit.length} lançamento${hit.length > 1 ? 's' : ''}.`
      : `Nenhum registro${about} ${p.label}.`;
  }
  return null;
}
