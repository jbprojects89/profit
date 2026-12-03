import { createElement as h } from 'react';
import { strToU8, zipSync } from 'fflate';
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { system, withUser } from './db.ts';
import { getTransaction, listTransactions, summarize } from './finance.ts';
import { money, monthName, shortDate, todayISO } from './format.ts';
import type { DocSpec, Transaction } from './types.ts';

export type BuiltFile = { mime: string; name: string; data: Buffer };

type Model = {
  title: string; subtitle: string; owner: string; file: string;
  totals: [string, string][];
  head: string[]; widths: number[]; rows: string[][];
  /** Valores numéricos da planilha; quando ausente, usa as linhas de texto. */
  sheet?: (string | number)[][];
};

const NOTE = 'Gerado pelo Profit a partir dos seus registros. Não é documento bancário nem comprovante de pagamento.';
const MIME = {
  pdf: 'application/pdf',
  png: 'image/png',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const who = (t: Transaction) => t.counterparty ?? t.category;
const full = (iso: string) => iso.split('-').reverse().join('/');

export function buildModel(spec: DocSpec, all: Transaction[], opening: number, owner: string, one: Transaction | null): Model | null {
  const today = todayISO();
  const s = summarize(all, opening, today);
  if (spec.kind === 'extrato') {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(spec.ref) ? spec.ref : today.slice(0, 7);
    const done = all.filter((t) => t.kind === 'entrada' || t.kind === 'saida').reverse();
    const signed = (t: Transaction) => (t.kind === 'entrada' ? t.amountCents : -t.amountCents);
    const start = opening + done.filter((t) => t.factDate < `${month}-01`).reduce((n, t) => n + signed(t), 0);
    const items = done.filter((t) => t.factDate.startsWith(month));
    let run = start;
    const balances = items.map((t) => (run += signed(t)));
    const sum = (k: string) => items.filter((t) => t.kind === k).reduce((n, t) => n + t.amountCents, 0);
    return {
      title: 'Extrato', subtitle: monthName(month), owner, file: `extrato-${month}`,
      totals: [['Saldo anterior', money(start)], ['Entradas', money(sum('entrada'))], ['Saídas', money(sum('saida'))], ['Saldo final', money(run)]],
      head: ['Data', 'Descrição', 'Forma', 'Valor', 'Saldo'], widths: [52, 178, 110, 85, 85],
      rows: items.map((t, i) => [shortDate(t.factDate), who(t), t.paymentMethod ?? '', money(signed(t)), money(balances[i])]),
      sheet: [['Data', 'Descrição', 'Categoria', 'Forma', 'Valor', 'Saldo'],
        ...items.map((t, i) => [full(t.factDate), who(t), t.category, t.paymentMethod ?? '', signed(t) / 100, balances[i] / 100])],
    };
  }
  if (spec.kind === 'pagar' || spec.kind === 'receber') {
    const items = all.filter((t) => t.kind === `a_${spec.kind}`).sort((a, b) => (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));
    const late = items.filter((t) => t.dueDate && t.dueDate < today).reduce((n, t) => n + t.amountCents, 0);
    return {
      title: spec.kind === 'pagar' ? 'Contas a pagar' : 'Valores a receber', subtitle: `Posição em ${full(today)}`, owner,
      file: `a-${spec.kind}-${today}`,
      totals: [['Total em aberto', money(spec.kind === 'pagar' ? s.payable : s.receivable)], ['Atrasado', money(late)], ['Itens', String(items.length)]],
      head: ['Data prevista', 'Descrição', 'Categoria', 'Valor'], widths: [90, 200, 130, 90],
      rows: items.map((t) => [t.dueDate ? full(t.dueDate) : 'Sem data', who(t), t.category, money(t.amountCents)]),
      sheet: [['Data prevista', 'Descrição', 'Categoria', 'Valor'],
        ...items.map((t) => [t.dueDate ? full(t.dueDate) : 'Sem data', who(t), t.category, t.amountCents / 100])],
    };
  }
  if (spec.kind === 'resumo') {
    const byCat = new Map<string, number>();
    for (const t of all) if (t.kind === 'saida' && t.factDate.startsWith(today.slice(0, 7))) byCat.set(t.category, (byCat.get(t.category) ?? 0) + t.amountCents);
    return {
      title: 'Resumo financeiro', subtitle: `Posição em ${full(today)}`, owner, file: `resumo-${today}`,
      totals: [['Saldo atual', money(s.balance)], ['A receber', money(s.receivable)], ['A pagar', money(s.payable)], ['Projetado', money(s.projected)]],
      head: ['Gastos do mês por categoria', 'Valor', 'Parte'], widths: [290, 120, 100],
      rows: [...byCat].sort((a, b) => b[1] - a[1]).map(([c, v]) => [c, money(v), `${Math.round((v / s.monthOut) * 100)}%`]),
    };
  }
  if (!one) return null;
  return {
    title: 'Registro de lançamento', subtitle: one.status, owner, file: `lancamento-${one.id.slice(0, 8)}`,
    totals: [['Valor', money(one.amountCents)]],
    head: ['Campo', 'Informação'], widths: [170, 340],
    rows: ([
      ['Pessoa ou empresa', one.counterparty], ['Categoria', one.category], ['Forma de pagamento', one.paymentMethod],
      ['Data do fato', full(one.factDate)], ['Vencimento ou previsão', one.dueDate && full(one.dueDate)], ['Código', one.id],
    ] as [string, string | null][]).filter((r): r is [string, string] => Boolean(r[1])),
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
  const data = spec.format === 'pdf' ? await toPdf(m) : spec.format === 'png' ? await toPng(m) : toXlsx(m);
  return { mime: MIME[spec.format], name: `${m.file}.${spec.format}`, data };
}

/** As fontes padrão do PDF só têm caracteres latinos; o resto vira "?". */
function latin(font: PDFFont, s: string) {
  const ok = new Set(font.getCharacterSet());
  return [...s.replace(/[  ]/g, ' ').replace(/−/g, '-')].map((c) => (ok.has(c.codePointAt(0)!) ? c : '?')).join('');
}

function fit(font: PDFFont, raw: string, size: number, width: number) {
  let s = latin(font, raw);
  if (font.widthOfTextAtSize(s, size) <= width) return s;
  while (s && font.widthOfTextAtSize(`${s}...`, size) > width) s = s.slice(0, -1);
  return `${s}...`;
}

async function toPdf(m: Model) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${m.title} ${m.subtitle}`);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const green = rgb(0.05, 0.23, 0.17), gold = rgb(0.91, 0.7, 0.29), cream = rgb(0.98, 0.96, 0.91), ink = rgb(0.1, 0.16, 0.13), soft = rgb(0.38, 0.42, 0.39);
  const W = 595, H = 842, X = 42;
  const numeric = new Set(['Valor', 'Saldo', 'Parte']);
  let page = pdf.addPage([W, H]);
  let y = H - 130;

  page.drawRectangle({ x: 0, y: y + 10, width: W, height: 120, color: green });
  page.drawText('Profit', { x: X, y: H - 42, size: 13, font: bold, color: gold });
  page.drawText(latin(bold, m.title), { x: X, y: H - 74, size: 24, font: bold, color: cream });
  page.drawText(fit(font, `${m.subtitle}, ${m.owner}`, 11, W - 2 * X), { x: X, y: H - 96, size: 11, font, color: cream });

  const w = (W - 2 * X) / m.totals.length;
  m.totals.forEach(([label, value], i) => {
    page.drawText(latin(font, label), { x: X + i * w, y: y - 16, size: 9, font, color: soft });
    page.drawText(fit(bold, value, 13, w - 8), { x: X + i * w, y: y - 34, size: 13, font: bold, color: ink });
  });
  y -= 70;

  const line = (cells: string[], f: PDFFont, color = ink) => {
    let x = X;
    cells.forEach((c, i) => {
      const s = fit(f, c, 9.5, m.widths[i] - 8);
      const right = numeric.has(m.head[i]);
      page.drawText(s, { x: right ? x + m.widths[i] - f.widthOfTextAtSize(s, 9.5) : x, y, size: 9.5, font: f, color });
      x += m.widths[i];
    });
    page.drawLine({ start: { x: X, y: y - 7 }, end: { x: W - X, y: y - 7 }, thickness: 0.5, color: rgb(0.87, 0.85, 0.79) });
    y -= 22;
  };
  line(m.head, bold, soft);
  if (!m.rows.length) line(['', 'Nenhum registro no período.', ...m.head.slice(2).map(() => '')].slice(0, m.head.length), font);
  for (const r of m.rows) {
    if (y < 62) { page = pdf.addPage([W, H]); y = H - 50; line(m.head, bold, soft); }
    line(r, font);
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
  const rows = m.rows.slice(0, MAX);
  const total = m.widths.reduce((a, b) => a + b, 0);
  const row = (cells: string[], key: string, header = false) =>
    h('div', { key, style: { display: 'flex', borderBottom: '2px solid #e4ddcc', padding: '14px 0', fontSize: 25, color: header ? '#5f6a63' : '#16291f' } },
      cells.map((c, i) => h('div', { key: i, style: {
        display: 'flex', width: `${(m.widths[i] / total) * 100}%`, paddingRight: 10, overflow: 'hidden', whiteSpace: 'nowrap',
      } }, c.length > 30 ? `${c.slice(0, 29)}…` : c)));
  const extra = m.rows.length > MAX ? `Mais ${m.rows.length - MAX} linhas na versão em PDF.` : '';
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
        [row(m.head, 'h', true), ...(rows.length ? rows.map((r, i) => row(r, String(i))) : [h('div', { key: 'v', style: { display: 'flex', fontSize: 25, padding: '14px 0' } }, 'Nenhum registro no período.')])]),
      h('div', { style: { display: 'flex', flexDirection: 'column', padding: '24px 60px', fontSize: 19, color: '#5f6a63' } },
        ...(extra ? [h('div', { key: 'x', style: { display: 'flex' } }, extra)] : []), h('div', { key: 'n', style: { display: 'flex' } }, NOTE))),
    { width: 1200, height });
  return Buffer.from(await img.arrayBuffer());
}

const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);

function toXlsx(m: Model) {
  // Texto vai como inlineStr, então um nome iniciado por "=" nunca vira fórmula.
  const data = m.sheet ?? [m.head, ...m.rows];
  const cells = data.map((r) => `<row>${r.map((c) => (typeof c === 'number'
    ? `<c><v>${c}</v></c>` : `<c t="inlineStr"><is><t>${xml(c)}</t></is></c>`)).join('')}</row>`).join('');
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const ns = 'http://schemas.openxmlformats.org';
  return Buffer.from(zipSync({
    '[Content_Types].xml': strToU8(`${head}<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`),
    '_rels/.rels': strToU8(`${head}<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`${head}<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets><sheet name="Profit" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`${head}<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(`${head}<worksheet xmlns="${ns}/spreadsheetml/2006/main"><sheetData>${cells}</sheetData></worksheet>`),
  }));
}
