// Planilha financeira completa: do primeiro lançamento até hoje, como um demonstrativo.
// "Lançamentos" é a base; Fluxo de caixa, Resultado mensal, categorias, Balanço e Painel somam a partir dela com fórmulas.
import { byCategory, byMonth, firstMonth, monthsOf, shortMonth, signed } from './report.ts';
import type { Transaction } from './types.ts';
import { col, date, money, month, ref, serial, type Cell, type Chart, type SheetSpec } from './xlsx.ts';

export const situation = (t: Transaction, today: string) => (!t.dueDate ? 'Sem data' : t.dueDate < today ? 'Atrasado' : 'No prazo');

const full = (iso: string) => iso.split('-').reverse().join('/');
const sum = (list: Transaction[], kind: string) => list.filter((t) => t.kind === kind).reduce((n, t) => n + t.amountCents, 0);
const styled = (c: Cell, s: 'boldMoney' | 'strongMoney' | 'boldPct' | 'strongPct' | 'pct'): Cell => ({ ...(c as { v: number }), s });
const pct = (v: number, f?: string): Cell => ({ v, s: 'pct', f });
const text = (v: string, s: 'title' | 'sub' | 'strong' | 'head' | 'bold'): Cell => ({ v, s });
const dateF = (m: string) => `DATE(${m.slice(0, 4)},${+m.slice(5)},1)`;

const N = {
  painel: 'Painel', balanco: 'Balanço', resultado: 'Resultado mensal', fluxo: 'Fluxo de caixa',
  cats: 'Gastos por categoria', onde: 'Onde gastou', lanc: 'Lançamentos', aberto: 'Em aberto',
};

export function history(all: Transaction[], opening: number, owner: string, today: string): SheetSpec[] {
  const now = today.slice(0, 7);
  const months = monthsOf({ from: firstMonth(all, today), to: now });
  const items = all.filter((t) => t.kind === 'entrada' || t.kind === 'saida').reverse();
  const L = ref(N.lanc), A = ref(N.aberto), F = ref(N.fluxo), B = ref(N.balanco), G = ref(N.cats);
  const nL = items.length + 1;
  const desc = (t: Transaction) => t.counterparty ?? 'Sem descrição';

  // Lançamentos: um por linha, do mais antigo ao mais novo, com o saldo correndo.
  let run = opening;
  const lanc: SheetSpec = {
    name: N.lanc,
    head: ['Data', 'Mês', 'Tipo', 'Categoria', 'Descrição', 'Forma de pagamento', 'Entrada', 'Saída', 'Saldo'],
    widths: [12, 11, 9, 18, 26, 22, 14, 14, 15],
    rows: items.map((t, i) => {
      run += signed(t);
      const r = i + 2;
      return [date(t.factDate), month(t.factDate.slice(0, 7)), t.kind === 'entrada' ? 'Entrada' : 'Saída', t.category, desc(t), t.paymentMethod ?? '',
        t.kind === 'entrada' ? money(t.amountCents) : null, t.kind === 'saida' ? money(t.amountCents) : null,
        money(run, i ? `I${r - 1}+G${r}-H${r}` : `${opening / 100}+G${r}-H${r}`)];
    }),
    total: items.length ? ['Total', '', '', '', '', '', styled(money(sum(items, 'entrada'), `SUBTOTAL(109,G2:G${nL})`), 'boldMoney'),
      styled(money(sum(items, 'saida'), `SUBTOTAL(109,H2:H${nL})`), 'boldMoney'), ''] : undefined,
  };

  // Em aberto: contas a pagar e valores a receber.
  const open = all.filter((t) => t.kind === 'a_pagar' || t.kind === 'a_receber')
    .sort((a, b) => a.kind.localeCompare(b.kind) || (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'));
  const aberto: SheetSpec = {
    name: N.aberto, head: ['Tipo', 'Data prevista', 'Descrição', 'Categoria', 'Valor', 'Situação'], widths: [11, 14, 26, 18, 14, 12],
    rows: open.map((t) => [t.kind === 'a_pagar' ? 'A pagar' : 'A receber', t.dueDate ? date(t.dueDate) : 'Sem data', desc(t), t.category, money(t.amountCents), situation(t, today)]),
  };

  // Fluxo de caixa: saldo inicial, entradas, saídas e saldo final de cada mês.
  const mrows = byMonth(all, opening, months);
  const nF = mrows.length + 1;
  const inAll = mrows.reduce((a, m) => a + m.income, 0), outAll = mrows.reduce((a, m) => a + m.spent, 0);
  const fluxo: SheetSpec = {
    name: N.fluxo, head: ['Mês', 'Saldo inicial', 'Entradas', 'Saídas', 'Resultado', 'Saldo final', 'Taxa de poupança'], widths: [12, 16, 16, 16, 16, 16, 17],
    rows: mrows.map((m, i) => {
      const r = i + 2;
      return [month(m.month), money(m.end - m.result, i ? `F${r - 1}` : `${opening / 100}`),
        money(m.income, `SUMIFS(${L}!$G:$G,${L}!$B:$B,$A${r})`), money(m.spent, `SUMIFS(${L}!$H:$H,${L}!$B:$B,$A${r})`),
        money(m.result, `C${r}-D${r}`), money(m.end, `B${r}+E${r}`), pct(m.income ? m.result / m.income : 0, `IF(C${r}=0,0,E${r}/C${r})`)];
    }),
    total: ['Total', '', styled(money(inAll, `SUM(C2:C${nF})`), 'boldMoney'), styled(money(outAll, `SUM(D2:D${nF})`), 'boldMoney'),
      styled(money(inAll - outAll, `SUM(E2:E${nF})`), 'boldMoney'), styled(money(mrows[mrows.length - 1].end, `F${nF}`), 'boldMoney'),
      styled(pct(inAll ? (inAll - outAll) / inAll : 0, `IF(C${nF + 1}=0,0,E${nF + 1}/C${nF + 1})`), 'boldPct')],
  };

  // Resultado mensal: receitas e despesas por categoria, mês a mês, como um demonstrativo de resultado.
  const cats = (kind: string) => [...new Set(items.filter((t) => t.kind === kind).map((t) => t.category))]
    .map((name) => ({ name, total: items.filter((t) => t.kind === kind && t.category === name).reduce((a, t) => a + t.amountCents, 0) }))
    .sort((a, b) => b.total - a.total).map((c) => c.name);
  const value = (kind: string, cat: string | null, m: string) => items
    .filter((t) => t.kind === kind && (!cat || t.category === cat) && t.factDate.startsWith(m)).reduce((a, t) => a + t.amountCents, 0);
  const tc = col(months.length + 1);
  const rows: Cell[][] = [];
  const line = (label: Cell, cells: (m: string, j: number, r: number) => Cell, totalCell: (r: number) => Cell) => {
    const r = rows.length + 2;
    rows.push([label, ...months.map((m, j) => cells(m, j, r)), totalCell(r)]);
    return r;
  };
  const block = (kind: 'entrada' | 'saida', title: string, totalLabel: string) => {
    rows.push([text(title, 'strong')]);
    const colLetter = kind === 'entrada' ? 'G' : 'H';
    const first = rows.length + 2;
    for (const c of cats(kind)) {
      line(c, (m, _j, r) => money(value(kind, c, m), `SUMIFS(${L}!$${colLetter}:$${colLetter},${L}!$D:$D,$A${r},${L}!$B:$B,${dateF(m)})`),
        (r) => money(months.reduce((a, m) => a + value(kind, c, m), 0), `SUM(B${r}:${col(months.length)}${r})`));
    }
    const last = rows.length + 1;
    return line(text(totalLabel, 'bold'),
      (m, j) => styled(money(value(kind, null, m), last >= first ? `SUM(${col(j + 1)}${first}:${col(j + 1)}${last})` : '0'), 'boldMoney'),
      () => styled(money(sum(items, kind), last >= first ? `SUM(${tc}${first}:${tc}${last})` : '0'), 'boldMoney'));
  };
  const rRec = block('entrada', 'Receitas', 'Total de receitas');
  rows.push([]);
  const rDesp = block('saida', 'Despesas', 'Total de despesas');
  rows.push([]);
  const rRes = line(text('Resultado do mês', 'bold'), (m, j) => styled(money(value('entrada', null, m) - value('saida', null, m), `${col(j + 1)}${rRec}-${col(j + 1)}${rDesp}`), 'boldMoney'),
    (r) => styled(money(inAll - outAll, `${tc}${rRec}-${tc}${rDesp}`), 'boldMoney'));
  line('Taxa de poupança', (m, j) => {
    const i = value('entrada', null, m);
    return pct(i ? (i - value('saida', null, m)) / i : 0, `IF(${col(j + 1)}${rRec}=0,0,${col(j + 1)}${rRes}/${col(j + 1)}${rRec})`);
  }, () => pct(inAll ? (inAll - outAll) / inAll : 0, `IF(${tc}${rRec}=0,0,${tc}${rRes}/${tc}${rRec})`));
  line(text('Saldo no fim do mês', 'strong'), (m, j) => styled(money(mrows[j].end, `${F}!F${j + 2}`), 'strongMoney'),
    () => styled(money(mrows[mrows.length - 1].end, `${F}!F${nF}`), 'strongMoney'));
  const resultado: SheetSpec = {
    name: N.resultado, widths: [26, ...months.map(() => 13), 15], freeze: { rows: 1, cols: 1 },
    rows: [[text('Conta', 'head'), ...months.map((m) => text(shortMonth(m), 'head')), text('Total', 'head')], ...rows],
  };

  // Gastos por categoria, mês a mês.
  const byCat = byCategory(all, months);
  const spent = byCat.reduce((a, c) => a + c.value, 0);
  const lastC = byCat.length + 1, ct = col(months.length + 1), cp = col(months.length + 2);
  const catSheet: SheetSpec = {
    name: N.cats, head: ['Categoria', ...months.map((m) => shortMonth(m)), 'Total', 'Parte'], widths: [20, ...months.map(() => 12), 14, 10],
    freeze: { rows: 1, cols: 1 },
    rows: byCat.map((c, i) => {
      const r = i + 2;
      return [c.name, ...months.map((m) => money(value('saida', c.name, m), `SUMIFS(${L}!$H:$H,${L}!$D:$D,$A${r},${L}!$B:$B,${dateF(m)})`)),
        money(c.value, `SUM(B${r}:${col(months.length)}${r})`), pct(c.share, `IF(SUM($${ct}$2:$${ct}$${lastC})=0,0,${ct}${r}/SUM($${ct}$2:$${ct}$${lastC}))`)];
    }),
    total: byCat.length ? ['Total', ...months.map((_, j) => styled(money(mrows[j].spent, `SUM(${col(j + 1)}2:${col(j + 1)}${lastC})`), 'boldMoney')),
      styled(money(spent, `SUM(${ct}2:${ct}${lastC})`), 'boldMoney'), { v: spent ? 1 : 0, s: 'boldPct' }] : undefined,
  };

  // Onde gastou: cada lugar ou pessoa dentro da categoria.
  const places = byCat.flatMap((c) => c.items.map((g) => ({ ...g, cat: c.name })));
  const lastSeen = (c: string, d: string) => items.filter((t) => t.kind === 'saida' && t.category === c && desc(t) === d).at(-1)?.factDate ?? today;
  const onde: SheetSpec = {
    name: N.onde, head: ['Categoria', 'Descrição', 'Vezes', 'Total', 'Média por vez', 'Parte dos gastos', 'Última vez'], widths: [18, 26, 8, 14, 15, 16, 12],
    rows: places.map((g, i) => {
      const r = i + 2;
      const crit = `${L}!$D:$D,$A${r},${L}!$E:$E,$B${r}`;
      return [g.cat, g.name, { v: g.count, s: 'int', f: `COUNTIFS(${crit},${L}!$C:$C,"Saída")` }, money(g.value, `SUMIFS(${L}!$H:$H,${crit})`),
        money(Math.round(g.value / g.count), `IF(C${r}=0,0,D${r}/C${r})`), pct(spent ? g.value / spent : 0, `IF(SUM($D$2:$D$${places.length + 1})=0,0,D${r}/SUM($D$2:$D$${places.length + 1}))`),
        date(lastSeen(g.cat, g.name))];
    }),
  };

  // Balanço patrimonial: o que você tem e vai receber (ativo) contra o que vai pagar (passivo).
  const bal: Cell[][] = [];
  const cash = opening + sum(items, 'entrada') - sum(items, 'saida');
  const toReceive = open.filter((t) => t.kind === 'a_receber'), toPay = open.filter((t) => t.kind === 'a_pagar');
  bal.push([text('Balanço patrimonial', 'title')]);
  bal.push([text(`${owner}. Posição em ${full(today)}.`, 'sub')]);
  bal.push([]);
  bal.push([text('Ativo', 'head'), text('Data prevista', 'head'), text('Situação', 'head'), text('Valor', 'head')]);
  const rCash = bal.length + 1;
  bal.push(['Saldo disponível em conta', '', '', money(cash, items.length ? `${opening / 100}+SUM(${L}!G2:G${nL})-SUM(${L}!H2:H${nL})` : `${opening / 100}`)]);
  for (const t of toReceive) bal.push([`A receber: ${desc(t)}`, t.dueDate ? date(t.dueDate) : 'Sem data', situation(t, today), money(t.amountCents)]);
  const rAtivo = bal.length + 1;
  const ativo = cash + sum(toReceive, 'a_receber');
  bal.push([text('Total do ativo', 'bold'), text('', 'bold'), text('', 'bold'), styled(money(ativo, `SUM(D${rCash}:D${rAtivo - 1})`), 'boldMoney')]);
  bal.push([]);
  bal.push([text('Passivo', 'head'), text('Data prevista', 'head'), text('Situação', 'head'), text('Valor', 'head')]);
  const pStart = bal.length + 1;
  if (!toPay.length) bal.push(['Nenhuma conta a pagar', '', '', money(0)]);
  for (const t of toPay) bal.push([`A pagar: ${desc(t)}`, t.dueDate ? date(t.dueDate) : 'Sem data', situation(t, today), money(t.amountCents)]);
  const rPassivo = bal.length + 1;
  const passivo = sum(toPay, 'a_pagar');
  bal.push([text('Total do passivo', 'bold'), text('', 'bold'), text('', 'bold'), styled(money(passivo, `SUM(D${pStart}:D${rPassivo - 1})`), 'boldMoney')]);
  bal.push([]);
  const rPL = bal.length + 1;
  bal.push([text('Patrimônio líquido (ativo menos passivo)', 'bold'), text('', 'bold'), text('', 'bold'), styled(money(ativo - passivo, `D${rAtivo}-D${rPassivo}`), 'boldMoney')]);
  bal.push(['Parte do ativo comprometida com contas', '', '', pct(ativo ? passivo / ativo : 0, `IF(D${rAtivo}=0,0,D${rPassivo}/D${rAtivo})`)]);
  bal.push(['Contas atrasadas', '', '', money(toPay.filter((t) => situation(t, today) === 'Atrasado').reduce((a, t) => a + t.amountCents, 0),
    `SUMIFS(${A}!$E:$E,${A}!$A:$A,"A pagar",${A}!$F:$F,"Atrasado")`)]);
  const balanco: SheetSpec = { name: N.balanco, widths: [40, 15, 13, 17], rows: bal, merges: ['A1:D1', 'A2:D2'] };

  // Painel: indicadores do mês e do período inteiro, balanço resumido, gráficos e maiores gastos.
  const cur = mrows[mrows.length - 1];
  const day = +today.slice(8, 10);
  const days = Math.max(1, Math.round(serial(today) - serial(`${months[0]}-01`)) + 1);
  const curCats = byCategory(all, [now]);
  const p: Cell[][] = [
    [text('Planilha financeira', 'title')],
    [text(`${owner}. Histórico de ${shortMonth(months[0])} a ${shortMonth(now)}, gerado em ${full(today)}.`, 'sub')],
    [],
    [text('Indicadores', 'head'), text(`Mês atual (${shortMonth(now)})`, 'head'), text('Todo o período', 'head'), '', text(`Balanço em ${full(today)}`, 'head'), text('Valor', 'head')],
    ['Receitas', money(cur.income, `${F}!C${nF}`), money(inAll, `${F}!C${nF + 1}`), '', 'Saldo disponível em conta', money(cash, `${B}!D${rCash}`)],
    ['Despesas', money(cur.spent, `${F}!D${nF}`), money(outAll, `${F}!D${nF + 1}`), '', 'Valores a receber', money(ativo - cash, `${B}!D${rAtivo}-${B}!D${rCash}`)],
    [text('Resultado', 'strong'), styled(money(cur.result, 'B5-B6'), 'strongMoney'), styled(money(inAll - outAll, 'C5-C6'), 'strongMoney'), '',
      text('Total do ativo', 'strong'), styled(money(ativo, `${B}!D${rAtivo}`), 'strongMoney')],
    ['Taxa de poupança', pct(cur.income ? cur.result / cur.income : 0, 'IF(B5=0,0,B7/B5)'), pct(inAll ? (inAll - outAll) / inAll : 0, 'IF(C5=0,0,C7/C5)'), '',
      'Contas a pagar (passivo)', money(passivo, `${B}!D${rPassivo}`)],
    ['Gasto médio por dia', money(Math.round(cur.spent / day), `B6/${day}`), money(Math.round(outAll / days), `C6/${days}`), '',
      text('Patrimônio líquido', 'strong'), styled(money(ativo - passivo, `${B}!D${rPL}`), 'strongMoney')],
    ['Gasto médio por mês', '', money(Math.round(outAll / months.length), `C6/${months.length}`), '',
      'Contas atrasadas', money(toPay.filter((t) => situation(t, today) === 'Atrasado').reduce((a, t) => a + t.amountCents, 0), `${B}!D${rPL + 2}`)],
    ['Maior categoria de gasto', curCats[0]?.name ?? '-', byCat[0]?.name ?? '-', '', 'Saldo no fim do mês anterior', money(mrows.length > 1 ? mrows[mrows.length - 2].end : opening, `${F}!B${nF}`)],
    ['Lançamentos registrados', { v: items.filter((t) => t.factDate.startsWith(now)).length, s: 'int', f: `COUNTIFS(${L}!$B:$B,${dateF(now)})` },
      { v: items.length, s: 'int', f: `COUNT(${L}!A2:A${Math.max(2, nL)})` }, '', 'Variação do saldo no mês', money(cur.result, `${F}!E${nF}`)],
  ];
  // Gráficos ocupam as linhas 14 a 32.
  while (p.length < 33) p.push([]);
  p.push([text('Maiores categorias de gasto', 'head'), text('Total', 'head'), text('Parte', 'head'), '', text('Onde mais gastou', 'head'), text('Total', 'head')]);
  const topPlaces = [...places].sort((a, b) => b.value - a.value);
  for (let i = 0; i < Math.max(Math.min(8, byCat.length), Math.min(8, topPlaces.length), 1); i++) {
    const c = byCat[i], g = topPlaces[i];
    p.push([
      c ? { v: c.name, f: `${G}!A${i + 2}` } : (i ? '' : 'Nenhum gasto ainda'), c ? money(c.value, `${G}!${ct}${i + 2}`) : '', c ? pct(c.share, `${G}!${cp}${i + 2}`) : '', '',
      g ? `${g.name} (${g.cat})` : '', g ? money(g.value) : '',
    ]);
  }
  const catRef = `${F}!$A$2:$A$${nF}`;
  const charts: Chart[] = [
    { kind: 'bar', title: 'Receitas e despesas por mês', from: [0, 13], to: [3, 32], cats: { ref: catRef, values: months.map((m) => serial(`${m}-01`)) },
      series: [{ name: 'Receitas', ref: `${F}!$C$2:$C$${nF}`, values: mrows.map((m) => m.income / 100), color: '0F7A50' },
        { name: 'Despesas', ref: `${F}!$D$2:$D$${nF}`, values: mrows.map((m) => m.spent / 100), color: 'C4532F' }] },
    { kind: 'line', title: 'Saldo no fim de cada mês', from: [4, 13], to: [6, 32], cats: { ref: catRef, values: months.map((m) => serial(`${m}-01`)) },
      series: [{ name: 'Saldo final', ref: `${F}!$F$2:$F$${nF}`, values: mrows.map((m) => m.end / 100), color: '0D3B2C' }] },
  ];
  const painel: SheetSpec = { name: N.painel, widths: [30, 19, 17, 3, 34, 17], rows: p, merges: ['A1:F1', 'A2:F2'], charts };

  return [painel, balanco, resultado, fluxo, catSheet, onde, lanc, aberto];
}
