import { createElement as h } from 'react';
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { system, withUser } from './db.ts';
import { getTransaction, listTransactions, summarize } from './finance.ts';
import { money, monthName, shortDate, todayISO } from './format.ts';
import { addMonths, byCategory, byMonth, monthsOf, parsePeriod, periodName, shortMonth, signed, type Period } from './report.ts';
import type { DocSpec, Transaction } from './types.ts';
import { col, date, money as cash, month as monthCell, ref, workbook, type Cell, type SheetSpec } from './xlsx.ts';

export type BuiltFile = { mime: string; name: string; data: Buffer };

type Table = { title?: string; head: string[]; widths: number[]; rows: string[][] };
type Model = {
  title: string; subtitle: string; owner: string; file: string;
  totals: [string, string][];
  /** Explicação em frases, só no PDF. A planilha traz apenas dados. */
  notes: string[];
  tables: Table[];
  /** Primeira aba da planilha; as demais trazem o histórico completo. */
  sheet?: SheetSpec;
};

const NOTE = 'Gerado pelo Profit a partir dos seus registros. Não é documento bancário nem comprovante de pagamento.';
const MIME = {
  pdf: 'application/pdf',
  png: 'image/png',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const who = (t: Transaction) => t.counterparty ?? t.category;
const full = (iso: string) => iso.split('-').reverse().join('/');
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '0%');
const done = (t: Transaction) => t.kind === 'entrada' || t.kind === 'saida';
/** Do mais antigo ao mais novo; a lista do banco vem do mais novo ao mais antigo. */
const oldestFirst = (all: Transaction[]) => all.filter(done).reverse();

export function buildModel(spec: DocSpec, all: Transaction[], opening: number, owner: string, one: Transaction | null): Model | null {
  const today = todayISO();
  const s = summarize(all, opening, today);
  if (spec.kind === 'extrato') {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(spec.ref) ? spec.ref : today.slice(0, 7);
    const real = oldestFirst(all);
    const start = opening + real.filter((t) => t.factDate < `${month}-01`).reduce((n, t) => n + signed(t), 0);
    const items = real.filter((t) => t.factDate.startsWith(month));
    let run = start;
    const balances = items.map((t) => (run += signed(t)));
    const sum = (k: string) => items.filter((t) => t.kind === k).reduce((n, t) => n + t.amountCents, 0);
    return {
      title: 'Extrato', subtitle: monthName(month), owner, file: `extrato-${month}`,
      totals: [['Saldo anterior', money(start)], ['Entradas', money(sum('entrada'))], ['Saídas', money(sum('saida'))], ['Saldo final', money(run)]],
      notes: [`Em ${monthName(month)} entraram ${money(sum('entrada'))} e saíram ${money(sum('saida'))}, em ${items.length} lançamento${items.length === 1 ? '' : 's'}. O saldo foi de ${money(start)} para ${money(run)}.`],
      tables: [{ head: ['Data', 'Descrição', 'Forma', 'Valor', 'Saldo'], widths: [52, 178, 110, 85, 85],
        rows: items.map((t, i) => [shortDate(t.factDate), who(t), t.paymentMethod ?? '', money(signed(t)), money(balances[i])]) }],
      sheet: {
        name: `Extrato ${shortMonth(month).replace('/', ' ')}`,
        head: ['Data', 'Descrição', 'Categoria', 'Forma de pagamento', 'Valor', 'Saldo'], widths: [12, 28, 18, 22, 14, 14],
        rows: items.map((t, i) => [date(t.factDate), who(t), t.category, t.paymentMethod ?? '', cash(signed(t)), cash(balances[i])]),
      },
    };
  }
  if (spec.kind === 'pagar' || spec.kind === 'receber') {
    const items = all.filter((t) => t.kind === `a_${spec.kind}`).sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));
    const lateItems = items.filter((t) => t.dueDate && t.dueDate < today);
    const late = lateItems.reduce((n, t) => n + t.amountCents, 0);
    const name = spec.kind === 'pagar' ? 'Contas a pagar' : 'Valores a receber';
    const total = spec.kind === 'pagar' ? s.payable : s.receivable;
    return {
      title: name, subtitle: `Posição em ${full(today)}`, owner, file: `a-${spec.kind}-${today}`,
      totals: [['Total em aberto', money(total)], ['Atrasado', money(late)], ['Itens', String(items.length)]],
      notes: [items.length
        ? `São ${items.length} ${spec.kind === 'pagar' ? 'contas' : 'valores'} somando ${money(total)}.${lateItems.length ? ` ${lateItems.length} já passaram da data, somando ${money(late)}.` : ' Nenhum está atrasado.'}`
        : 'Nada em aberto nesta data.'],
      tables: [{ head: ['Data prevista', 'Descrição', 'Categoria', 'Valor'], widths: [90, 200, 130, 90],
        rows: items.map((t) => [t.dueDate ? full(t.dueDate) : 'Sem data', who(t), t.category, money(t.amountCents)]) }],
      sheet: {
        name, head: ['Data prevista', 'Descrição', 'Categoria', 'Valor', 'Situação'], widths: [14, 28, 18, 14, 12],
        rows: items.map((t) => [t.dueDate ? date(t.dueDate) : 'Sem data', who(t), t.category, cash(t.amountCents), situation(t, today)]),
        total: items.length ? ['Total', '', '', bold(cash(total, `SUBTOTAL(109,D2:D${items.length + 1})`)), ''] : undefined,
      },
    };
  }
  if (spec.kind === 'resumo') {
    const month = today.slice(0, 7);
    const cats = byCategory(all, [month]);
    return {
      title: 'Resumo financeiro', subtitle: `Posição em ${full(today)}`, owner, file: `resumo-${today}`,
      totals: [['Saldo atual', money(s.balance)], ['A receber', money(s.receivable)], ['A pagar', money(s.payable)], ['Projetado', money(s.projected)]],
      notes: [
        `O saldo atual é ${money(s.balance)}. Somando o que está a receber (${money(s.receivable)}) e tirando o que está a pagar (${money(s.payable)}), o saldo projetado fica em ${money(s.projected)}.`,
        `Em ${monthName(month)} entraram ${money(s.monthIn)} e saíram ${money(s.monthOut)}.${cats[0] ? ` A maior parte dos gastos foi com ${cats[0].name} (${pct(cats[0].value, s.monthOut)}).` : ''}`,
        ...s.signals.map((x) => `${x.tone === 'atencao' ? 'Atenção' : 'Bom sinal'}: ${x.text}`),
      ],
      tables: [{ title: 'Gastos do mês por categoria', head: ['Categoria', 'Valor', 'Parte'], widths: [290, 120, 100],
        rows: cats.map((c) => [c.name, money(c.value), pct(c.value, s.monthOut)]) }],
    };
  }
  if (spec.kind === 'relatorio') return report(all, opening, owner, parsePeriod(spec.ref, all, today), today);
  if (!one) return null;
  const facts = ([
    ['Pessoa ou empresa', one.counterparty], ['Categoria', one.category], ['Forma de pagamento', one.paymentMethod],
    ['Data do fato', full(one.factDate)], ['Vencimento ou previsão', one.dueDate && full(one.dueDate)], ['Código', one.id],
  ] as [string, string | null][]).filter((r): r is [string, string] => Boolean(r[1]));
  return {
    title: 'Registro de lançamento', subtitle: one.status, owner, file: `lancamento-${one.id.slice(0, 8)}`,
    totals: [['Valor', money(one.amountCents)]], notes: [],
    tables: [{ head: ['Campo', 'Informação'], widths: [170, 340], rows: facts }],
    sheet: { name: 'Lançamento', head: ['Campo', 'Informação'], widths: [24, 40],
      rows: [['Situação', one.status], ['Valor', cash(one.amountCents)], ...facts] },
  };
}

const situation = (t: Transaction, today: string) => (!t.dueDate ? 'Sem data' : t.dueDate < today ? 'Atrasado' : 'No prazo');

/** Relatório de um período: números, tabelas e uma leitura em frases. */
function report(all: Transaction[], opening: number, owner: string, p: Period, today: string): Model {
  const months = monthsOf(p);
  const rows = byMonth(all, opening, months);
  const cats = byCategory(all, months);
  const income = rows.reduce((n, r) => n + r.income, 0);
  const spent = rows.reduce((n, r) => n + r.spent, 0);
  const start = rows[0].end - rows[0].result;
  const end = rows[rows.length - 1].end;
  const places = cats.flatMap((c) => c.items.map((g) => ({ ...g, cat: c.name }))).sort((a, b) => b.value - a.value);
  const prev = byMonth(all, opening, monthsOf({ from: addMonths(p.from, -months.length), to: addMonths(p.from, -1) }));
  const prevSpent = prev.reduce((n, r) => n + r.spent, 0);
  const worst = [...rows].sort((a, b) => b.spent - a.spent)[0];
  const notes = [
    `De ${monthName(p.from)} a ${monthName(p.to)} entraram ${money(income)} e saíram ${money(spent)}. ${income >= spent ? `Sobraram ${money(income - spent)}` : `Faltaram ${money(spent - income)}`}, e o saldo foi de ${money(start)} para ${money(end)}.`,
  ];
  if (months.length > 1 && spent) notes.push(`Em média, os gastos foram de ${money(Math.round(spent / months.length))} por mês. O mês que mais gastou foi ${monthName(worst.month)}, com ${money(worst.spent)}.`);
  if (cats[0]) notes.push(`A maior categoria foi ${cats[0].name}, com ${money(cats[0].value)} (${pct(cats[0].value, spent)} dos gastos)${cats[0].items[0] && cats[0].items[0].name !== 'Sem descrição' ? `; dentro dela, ${cats[0].items[0].name} somou ${money(cats[0].items[0].value)}` : ''}.`);
  if (prevSpent && spent) notes.push(`Comparado aos ${months.length === 1 ? 'mês anterior' : `${months.length} meses anteriores`}, os gastos ${spent > prevSpent ? 'subiram' : 'caíram'} ${pct(Math.abs(spent - prevSpent), prevSpent)}.`);
  notes.push('Entradas e saídas contam só o que já foi pago ou recebido. Contas em aberto ficam fora destes totais até serem quitadas. A planilha traz cada lançamento, com fórmulas que somam por mês e por categoria.');
  return {
    title: 'Relatório financeiro', subtitle: periodName(p), owner, file: `relatorio-${p.from}-a-${p.to}`,
    totals: [['Entradas', money(income)], ['Saídas', money(spent)], ['Resultado', money(income - spent)], ['Saldo no fim', money(end)]],
    notes,
    tables: [
      { title: 'Mês a mês', head: ['Mês', 'Entradas', 'Saídas', 'Resultado', 'Saldo'], widths: [115, 100, 100, 100, 96],
        rows: rows.map((r) => [monthName(r.month), money(r.income), money(r.spent), money(r.result), money(r.end)]) },
      { title: 'Gastos por categoria', head: ['Categoria', 'Lançamentos', 'Parte', 'Valor'], widths: [210, 100, 90, 111],
        rows: cats.map((c) => [c.name, String(c.count), pct(c.value, spent), money(c.value)]) },
      { title: 'Onde mais gastou', head: ['Descrição', 'Categoria', 'Vezes', 'Valor'], widths: [190, 150, 60, 111],
        rows: places.slice(0, 15).map((g) => [g.name, g.cat, String(g.count), money(g.value)]) },
    ],
  };
}

export async function buildDocument(userId: string, spec: DocSpec): Promise<BuiltFile | null> {
  const [u] = await system((q) => q('select name, opening_balance_cents::float8 as opening from users where id=$1', [userId]));
  const { all, one } = await withUser(userId, async (q) => ({
    all: await listTransactions(q, userId),
    one: spec.kind === 'lancamento' ? await getTransaction(q, userId, spec.ref) : null,
  }));
  const m = buildModel(spec, all, u.opening, u.name, one);
  if (!m) return null;
  const today = todayISO();
  const period = spec.kind === 'relatorio' ? parsePeriod(spec.ref, all, today) : parsePeriod('', all, today);
  const data = spec.format === 'pdf' ? await toPdf(m) : spec.format === 'png' ? await toPng(m)
    : workbook([...(m.sheet ? [m.sheet] : []), ...history(all, u.opening, period, today)]);
  return { mime: MIME[spec.format], name: `${m.file}.${spec.format}`, data };
}

/**
 * Abas do histórico. "Lançamentos" é a base; as outras abas somam a partir dela com SOMASES,
 * então mudar um valor lá atualiza meses, categorias e saldo no próprio Excel.
 */
export function history(all: Transaction[], opening: number, p: Period, today: string): SheetSpec[] {
  const months = monthsOf(p);
  const s = summarize(all, opening, today);
  const items = oldestFirst(all).filter((t) => t.factDate.slice(0, 7) >= p.from && t.factDate.slice(0, 7) <= p.to);
  const before = opening + oldestFirst(all).filter((t) => t.factDate < `${p.from}-01`).reduce((n, t) => n + signed(t), 0);
  const L = ref('Lançamentos'), n = items.length + 1;
  const desc = (t: Transaction) => t.counterparty ?? 'Sem descrição';

  let run = before;
  const lanc: SheetSpec = {
    name: 'Lançamentos',
    head: ['Data', 'Mês', 'Tipo', 'Categoria', 'Descrição', 'Forma de pagamento', 'Entrada', 'Saída', 'Saldo'],
    widths: [12, 11, 9, 18, 26, 22, 14, 14, 15],
    rows: items.map((t, i) => {
      run += signed(t);
      const r = i + 2;
      return [date(t.factDate), monthCell(t.factDate.slice(0, 7)), t.kind === 'entrada' ? 'Entrada' : 'Saída', t.category, desc(t), t.paymentMethod ?? '',
        t.kind === 'entrada' ? cash(t.amountCents) : null, t.kind === 'saida' ? cash(t.amountCents) : null,
        cash(run, i ? `I${r - 1}+G${r}-H${r}` : `${before / 100}+G${r}-H${r}`)];
    }),
    total: items.length ? ['Total', '', '', '', '', '', bold(cash(sumOf(items, 'entrada'), `SUBTOTAL(109,G2:G${n})`)), bold(cash(sumOf(items, 'saida'), `SUBTOTAL(109,H2:H${n})`)), ''] : undefined,
  };

  const mrows = byMonth(all, opening, months);
  const mes: SheetSpec = {
    name: 'Mês a mês', head: ['Mês', 'Entradas', 'Saídas', 'Resultado', 'Saldo no fim do mês'], widths: [12, 15, 15, 15, 20],
    rows: mrows.map((m, i) => {
      const r = i + 2;
      return [monthCell(m.month), cash(m.income, `SUMIFS(${L}!$G:$G,${L}!$B:$B,$A${r})`), cash(m.spent, `SUMIFS(${L}!$H:$H,${L}!$B:$B,$A${r})`),
        cash(m.result, `B${r}-C${r}`), cash(m.end, i ? `E${r - 1}+D${r}` : `${before / 100}+D${r}`)];
    }),
    total: ['Total', ...[(m: typeof mrows[0]) => m.income, (m: typeof mrows[0]) => m.spent, (m: typeof mrows[0]) => m.result].map((get, k) =>
      bold(cash(mrows.reduce((a, m) => a + get(m), 0), `SUM(${col(k + 1)}2:${col(k + 1)}${mrows.length + 1})`))), ''],
  };

  const cats = byCategory(all, months);
  const spent = cats.reduce((a, c) => a + c.value, 0);
  const last = cats.length + 1, tc = col(months.length + 1);
  const cat: SheetSpec = {
    name: 'Gastos por categoria', head: ['Categoria', ...months.map((m) => shortMonth(m)), 'Total', 'Parte'],
    widths: [20, ...months.map(() => 12), 14, 9],
    rows: cats.map((c, i) => {
      const r = i + 2;
      return [c.name, ...months.map((m) => cash(
        all.filter((t) => t.kind === 'saida' && t.category === c.name && t.factDate.startsWith(m)).reduce((a, t) => a + t.amountCents, 0),
        `SUMIFS(${L}!$H:$H,${L}!$D:$D,$A${r},${L}!$B:$B,DATE(${m.slice(0, 4)},${+m.slice(5)},1))`)),
      cash(c.value, `SUM(B${r}:${col(months.length)}${r})`), { v: c.share, s: 'pct', f: `IF(SUM($${tc}$2:$${tc}$${last})=0,0,${tc}${r}/SUM($${tc}$2:$${tc}$${last}))` }];
    }),
    total: cats.length ? ['Total', ...months.map((_, j) => bold(cash(mrows[j].spent, `SUM(${col(j + 1)}2:${col(j + 1)}${last})`))),
      bold(cash(spent, `SUM(${tc}2:${tc}${last})`)), { v: spent ? 1 : 0, s: 'boldPct' }] : undefined,
  };

  const places = cats.flatMap((c) => c.items.map((g) => ({ ...g, cat: c.name })));
  const lastSeen = (c: string, d: string) => items.filter((t) => t.kind === 'saida' && t.category === c && desc(t) === d).at(-1)?.factDate ?? today;
  const det: SheetSpec = {
    name: 'Onde gastou', head: ['Categoria', 'Descrição', 'Vezes', 'Total', 'Média', 'Última vez'], widths: [18, 26, 8, 14, 14, 12],
    rows: places.map((g, i) => {
      const r = i + 2;
      const crit = `${L}!$D:$D,$A${r},${L}!$E:$E,$B${r}`;
      return [g.cat, g.name, { v: g.count, s: 'int', f: `COUNTIFS(${crit},${L}!$C:$C,"Saída")` }, cash(g.value, `SUMIFS(${L}!$H:$H,${crit})`),
        cash(Math.round(g.value / g.count), `IF(C${r}=0,0,D${r}/C${r})`), date(lastSeen(g.cat, g.name))];
    }),
  };

  const open = all.filter((t) => t.kind === 'a_pagar' || t.kind === 'a_receber')
    .sort((a, b) => a.kind.localeCompare(b.kind) || (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));
  const aberto: SheetSpec = {
    name: 'Em aberto', head: ['Tipo', 'Data prevista', 'Descrição', 'Categoria', 'Valor', 'Situação'], widths: [11, 14, 26, 18, 14, 12],
    rows: open.map((t) => [t.kind === 'a_pagar' ? 'A pagar' : 'A receber', t.dueDate ? date(t.dueDate) : 'Sem data', desc(t), t.category, cash(t.amountCents), situation(t, today)]),
  };

  const rL = lanc.rows.length + 1;
  const resumo: SheetSpec = {
    name: 'Resumo', head: ['Item', 'Valor'], widths: [30, 18],
    rows: [
      ['Período', periodName(p)],
      ['Saldo no início do período', cash(before)],
      ['Entradas no período', cash(sumOf(items, 'entrada'), items.length ? `SUM(${L}!G2:G${rL})` : undefined)],
      ['Saídas no período', cash(sumOf(items, 'saida'), items.length ? `SUM(${L}!H2:H${rL})` : undefined)],
      ['Resultado do período', cash(sumOf(items, 'entrada') - sumOf(items, 'saida'), 'B4-B5')],
      ['Saldo no fim do período', cash(before + sumOf(items, 'entrada') - sumOf(items, 'saida'), 'B3+B6')],
      ['Gasto médio por mês', cash(Math.round(sumOf(items, 'saida') / months.length), `B5/${months.length}`)],
      ['Saldo atual', cash(s.balance)],
      ['A receber', cash(s.receivable)],
      ['A pagar', cash(s.payable)],
      ['Saldo projetado', cash(s.projected, 'B9+B10-B11')],
      ['Lançamentos no período', { v: items.length, s: 'int' }],
      ['Gerada em', date(today)],
    ],
  };
  return [resumo, mes, cat, det, lanc, aberto];
}

const bold = (c: Cell): Cell => ({ ...(c as { v: number }), s: 'boldMoney' });
const sumOf = (items: Transaction[], kind: string) => items.filter((t) => t.kind === kind).reduce((n, t) => n + t.amountCents, 0);

/** As fontes padrão do PDF só têm caracteres latinos; o resto vira "?". */
function latin(font: PDFFont, s: string) {
  const ok = new Set(font.getCharacterSet());
  return [...s.replace(/[  ]/g, ' ').replace(/−/g, '-')].map((c) => (ok.has(c.codePointAt(0)!) ? c : '?')).join('');
}

function fit(font: PDFFont, raw: string, size: number, width: number) {
  let s = latin(font, raw);
  if (font.widthOfTextAtSize(s, size) <= width) return s;
  while (s && font.widthOfTextAtSize(`${s}...`, size) > width) s = s.slice(0, -1);
  return `${s}...`;
}

function wrap(font: PDFFont, raw: string, size: number, width: number) {
  const lines: string[] = [];
  let cur = '';
  for (const word of latin(font, raw).split(/\s+/)) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && font.widthOfTextAtSize(next, size) > width) { lines.push(cur); cur = word; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

const NUMERIC = new Set(['Valor', 'Saldo', 'Parte', 'Entradas', 'Saídas', 'Resultado', 'Vezes', 'Lançamentos']);

async function toPdf(m: Model) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${m.title} ${m.subtitle}`);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const green = rgb(0.05, 0.23, 0.17), gold = rgb(0.91, 0.7, 0.29), cream = rgb(0.98, 0.96, 0.91), ink = rgb(0.1, 0.16, 0.13), soft = rgb(0.38, 0.42, 0.39);
  const paper = rgb(0.96, 0.94, 0.89);
  const W = 595, H = 842, X = 42;
  let page = pdf.addPage([W, H]);
  let y = H - 130;
  const room = (need: number) => { if (y - need < 62) { page = pdf.addPage([W, H]); y = H - 50; return true; } return false; };

  page.drawRectangle({ x: 0, y: y + 10, width: W, height: 120, color: green });
  page.drawText('Profit', { x: X, y: H - 42, size: 13, font: bold, color: gold });
  page.drawText(latin(bold, m.title), { x: X, y: H - 74, size: 24, font: bold, color: cream });
  page.drawText(fit(font, `${m.subtitle}, ${m.owner}`, 11, W - 2 * X), { x: X, y: H - 96, size: 11, font, color: cream });

  const w = (W - 2 * X) / m.totals.length;
  m.totals.forEach(([label, value], i) => {
    page.drawText(latin(font, label), { x: X + i * w, y: y - 16, size: 9, font, color: soft });
    page.drawText(fit(bold, value, 13, w - 8), { x: X + i * w, y: y - 34, size: 13, font: bold, color: ink });
  });
  y -= 62;

  // Leitura em frases: o PDF explica; a planilha só traz os números.
  if (m.notes.length) {
    const lines = m.notes.map((n) => wrap(font, n, 10, W - 2 * X - 28));
    const height = lines.reduce((a, l) => a + l.length * 14 + 6, 0) + 30;
    room(height);
    page.drawRectangle({ x: X, y: y - height + 10, width: W - 2 * X, height, color: paper });
    page.drawText(latin(bold, 'Leitura do período'), { x: X + 14, y: y - 8, size: 11, font: bold, color: green });
    y -= 28;
    for (const l of lines) { for (const s of l) { page.drawText(s, { x: X + 14, y, size: 10, font, color: ink }); y -= 14; } y -= 6; }
    y -= 18;
  }

  for (const t of m.tables) {
    const line = (cells: string[], f: PDFFont, color = ink) => {
      let x = X;
      cells.forEach((c, i) => {
        const s = fit(f, c, 9.5, t.widths[i] - 8);
        const right = NUMERIC.has(t.head[i]);
        page.drawText(s, { x: right ? x + t.widths[i] - 8 - f.widthOfTextAtSize(s, 9.5) : x, y, size: 9.5, font: f, color });
        x += t.widths[i];
      });
      page.drawLine({ start: { x: X, y: y - 7 }, end: { x: W - X, y: y - 7 }, thickness: 0.5, color: rgb(0.87, 0.85, 0.79) });
      y -= 22;
    };
    room(t.title ? 90 : 60);
    if (t.title) { page.drawText(latin(bold, t.title), { x: X, y, size: 12, font: bold, color: green }); y -= 22; }
    line(t.head, bold, soft);
    if (!t.rows.length) line(['', 'Nenhum registro no período.', ...t.head.slice(2).map(() => '')].slice(0, t.head.length), font);
    for (const r of t.rows) {
      if (room(22)) line(t.head, bold, soft);
      line(r, font);
    }
    y -= 14;
  }
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    p.drawText(latin(font, NOTE), { x: X, y: 30, size: 7.5, font, color: soft });
    p.drawText(`${i + 1}/${pages.length}`, { x: W - X - 16, y: 30, size: 7.5, font, color: soft });
  });
  return Buffer.from(await pdf.save());
}

async function toPng(m: Model) {
  const { ImageResponse } = await import('next/og.js');
  const MAX = 22;
  const t = m.tables[0];
  const rows = t.rows.slice(0, MAX);
  const total = t.widths.reduce((a, b) => a + b, 0);
  const row = (cells: string[], key: string, header = false) =>
    h('div', { key, style: { display: 'flex', borderBottom: '2px solid #e4ddcc', padding: '14px 0', fontSize: 25, color: header ? '#5f6a63' : '#16291f' } },
      cells.map((c, i) => h('div', { key: i, style: {
        display: 'flex', width: `${(t.widths[i] / total) * 100}%`, paddingRight: 10, overflow: 'hidden', whiteSpace: 'nowrap',
        justifyContent: NUMERIC.has(t.head[i]) ? 'flex-end' : 'flex-start',
      } }, c.length > 30 ? `${c.slice(0, 29)}…` : c)));
  const extra = t.rows.length > MAX ? `Mais ${t.rows.length - MAX} linhas na versão em PDF.` : '';
  const height = 520 + Math.max(1, rows.length) * 64 + (extra ? 50 : 0);
  const img = new ImageResponse(
    h('div', { style: { display: 'flex', flexDirection: 'column', width: '100%', height: '100%', background: '#faf5ea' } },
      h('div', { style: { display: 'flex', flexDirection: 'column', background: '#0d3b2c', color: '#faf5ea', padding: '48px 60px' } },
        h('div', { style: { display: 'flex', fontSize: 28, color: '#e8b24a' } }, 'Profit'),
        h('div', { style: { display: 'flex', fontSize: 58 } }, m.title),
        h('div', { style: { display: 'flex', fontSize: 28 } }, `${m.subtitle}, ${m.owner}`)),
      h('div', { style: { display: 'flex', padding: '34px 60px 18px' } },
        m.totals.map(([l, v]) => h('div', { key: l, style: { display: 'flex', flexDirection: 'column', flexGrow: 1 } },
          h('div', { style: { display: 'flex', fontSize: 23, color: '#5f6a63' } }, l),
          h('div', { style: { display: 'flex', fontSize: 32, color: '#16291f' } }, v)))),
      h('div', { style: { display: 'flex', flexDirection: 'column', padding: '0 60px' } },
        [row(t.head, 'h', true), ...(rows.length ? rows.map((r, i) => row(r, String(i))) : [h('div', { key: 'v', style: { display: 'flex', fontSize: 25, padding: '14px 0' } }, 'Nenhum registro no período.')])]),
      h('div', { style: { display: 'flex', flexDirection: 'column', padding: '24px 60px', fontSize: 19, color: '#5f6a63' } },
        ...(extra ? [h('div', { key: 'x', style: { display: 'flex' } }, extra)] : []), h('div', { key: 'n', style: { display: 'flex' } }, NOTE))),
    { width: 1200, height });
  return Buffer.from(await img.arrayBuffer());
}
