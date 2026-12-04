// Planilha .xlsx sem dependência externa: várias abas, valores em reais, datas de verdade, fórmulas que o Excel recalcula e gráficos.
import { strToU8, zipSync } from 'fflate';

type Style = 'money' | 'date' | 'month' | 'pct' | 'int' | 'bold' | 'boldMoney' | 'boldPct' | 'title' | 'sub' | 'strong' | 'strongMoney' | 'head' | 'strongPct';
/** Texto e número simples, ou valor com formato. "f" é a fórmula; "v" fica como resultado já calculado. */
export type Cell = string | number | null | { v: number | string; s?: Style; f?: string };
export type Chart = {
  kind: 'bar' | 'line'; title: string;
  /** Coluna e linha (a partir de 0) dos cantos do gráfico. */
  from: [number, number]; to: [number, number];
  cats: { ref: string; values: number[] };
  series: { name: string; ref: string; values: number[]; color: string }[];
};
/**
 * Com "head", a aba é uma tabela: cabeçalho fixo na linha 1 e filtro.
 * Sem "head", as linhas começam na linha 1 e o desenho é livre (painel, balanço).
 */
export type SheetSpec = {
  name: string; widths: number[]; rows: Cell[][];
  head?: string[]; total?: Cell[];
  merges?: string[]; freeze?: { rows: number; cols?: number }; charts?: Chart[];
};

const STYLE: Record<Style, number> = {
  head: 1, money: 2, date: 3, month: 4, pct: 5, bold: 6, boldMoney: 7, int: 8, boldPct: 9,
  title: 10, sub: 11, strong: 12, strongMoney: 13, strongPct: 14,
};

export const col = (i: number): string => (i >= 26 ? col(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
/** 2026-12-04 vira o número de série do Excel. */
export const serial = (iso: string) => (Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86_400_000;
export const money = (cents: number, f?: string): Cell => ({ v: cents / 100, s: 'money', f });
export const date = (iso: string): Cell => ({ v: serial(iso), s: 'date' });
export const month = (m: string): Cell => ({ v: serial(`${m}-01`), s: 'month' });
/** Nome de aba entre aspas, para fórmulas que apontam para ela. */
export const ref = (sheet: string) => `'${sheet.replace(/'/g, "''")}'`;

const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
const sheetName = (s: string) => s.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31);

function cell(c: Cell, at: string, base = 0): string {
  if (c === null || c === '') return '';
  // Texto vai como inlineStr, então um nome iniciado por "=" nunca vira fórmula.
  if (typeof c === 'string') return `<c r="${at}" t="inlineStr"${base ? ` s="${base}"` : ''}><is><t xml:space="preserve">${xml(c)}</t></is></c>`;
  if (typeof c === 'number') return `<c r="${at}"${base ? ` s="${base}"` : ''}><v>${c}</v></c>`;
  const s = c.s ? STYLE[c.s] : base;
  const attr = `r="${at}"${s ? ` s="${s}"` : ''}`;
  if (typeof c.v === 'string') {
    if (c.f) return `<c ${attr} t="str"><f>${xml(c.f)}</f><v>${xml(c.v)}</v></c>`;
    return `<c ${attr} t="inlineStr"><is><t xml:space="preserve">${xml(c.v)}</t></is></c>`;
  }
  const v = Number.isFinite(c.v) ? Math.round(c.v * 10000) / 10000 : 0;
  return `<c ${attr}>${c.f ? `<f>${xml(c.f)}</f>` : ''}<v>${v}</v></c>`;
}

function sheetXml(sh: SheetSpec, first: boolean, drawing: boolean) {
  const table = Boolean(sh.head);
  const n = Math.max(sh.widths.length, sh.head?.length ?? 0, ...sh.rows.map((r) => r.length), 1);
  const lines: string[] = [];
  if (sh.head) lines.push(`<row r="1">${sh.head.map((h, i) => cell(h, `${col(i)}1`, STYLE.head)).join('')}</row>`);
  const off = table ? 2 : 1;
  sh.rows.forEach((r, j) => lines.push(`<row r="${j + off}">${r.map((c, i) => cell(c, `${col(i)}${j + off}`)).join('')}</row>`));
  const last = sh.rows.length + off - 1;
  if (sh.total) lines.push(`<row r="${last + 1}">${sh.total.map((c, i) => cell(c ?? '', `${col(i)}${last + 1}`, STYLE.bold)).join('')}</row>`);
  const end = `${col(n - 1)}${Math.max(1, sh.total ? last + 1 : last)}`;
  const fr = sh.freeze ?? (table ? { rows: 1 } : null);
  const pane = fr && (fr.rows || fr.cols)
    ? `<pane${fr.cols ? ` xSplit="${fr.cols}"` : ''}${fr.rows ? ` ySplit="${fr.rows}"` : ''} topLeftCell="${col(fr.cols ?? 0)}${(fr.rows ?? 0) + 1}" activePane="${fr.rows && fr.cols ? 'bottomRight' : fr.rows ? 'bottomLeft' : 'topRight'}" state="frozen"/>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
    + `<dimension ref="A1:${end}"/>`
    + `<sheetViews><sheetView workbookViewId="0"${first ? ' tabSelected="1"' : ''}${table ? '' : ' showGridLines="0"'}>${pane}</sheetView></sheetViews>`
    + `<sheetFormatPr defaultRowHeight="18"/>`
    + `<cols>${sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${lines.join('')}</sheetData>`
    + (table && sh.rows.length ? `<autoFilter ref="A1:${col(n - 1)}${last}"/>` : '')
    + (sh.merges?.length ? `<mergeCells count="${sh.merges.length}">${sh.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '')
    + `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>`
    + `<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>`
    + (drawing ? '<drawing r:id="rId1"/>' : '')
    + `</worksheet>`;
}

const C_NS = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

function chartXml(ch: Chart) {
  const cats = `<c:cat><c:numRef><c:f>${xml(ch.cats.ref)}</c:f><c:numCache><c:formatCode>mmm/yyyy</c:formatCode><c:ptCount val="${ch.cats.values.length}"/>${ch.cats.values.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('')}</c:numCache></c:numRef></c:cat>`;
  const ser = ch.series.map((s, i) => {
    const val = `<c:val><c:numRef><c:f>${xml(s.ref)}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${s.values.length}"/>${s.values.map((v, k) => `<c:pt idx="${k}"><c:v>${v}</c:v></c:pt>`).join('')}</c:numCache></c:numRef></c:val>`;
    const head = `<c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:v>${xml(s.name)}</c:v></c:tx>`;
    return ch.kind === 'bar'
      ? `<c:ser>${head}<c:spPr><a:solidFill><a:srgbClr val="${s.color}"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>${cats}${val}</c:ser>`
      : `<c:ser>${head}<c:spPr><a:ln w="28575" cap="rnd"><a:solidFill><a:srgbClr val="${s.color}"/></a:solidFill><a:round/></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="6"/><c:spPr><a:solidFill><a:srgbClr val="${s.color}"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr></c:marker>${cats}${val}<c:smooth val="0"/></c:ser>`;
  }).join('');
  const plot = ch.kind === 'bar'
    ? `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${ser}<c:gapWidth val="70"/><c:overlap val="-10"/><c:axId val="101"/><c:axId val="102"/></c:barChart>`
    : `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${ser}<c:marker val="1"/><c:axId val="101"/><c:axId val="102"/></c:lineChart>`;
  const text = (sz: number, color: string) => `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${sz}"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="pt-BR"/></a:p></c:txPr>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace ${C_NS}><c:roundedCorners val="0"/><c:chart>`
    + `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1300" b="1"/></a:pPr><a:r><a:rPr lang="pt-BR" sz="1300" b="1"><a:solidFill><a:srgbClr val="0D3B2C"/></a:solidFill></a:rPr><a:t>${xml(ch.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`
    + `<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${plot}`
    + `<c:catAx><c:axId val="101"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:numFmt formatCode="mmm/yyyy" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="C9C1AE"/></a:solidFill></a:ln></c:spPr>${text(900, '5F6A63')}<c:crossAx val="102"/><c:crosses val="autoZero"/><c:auto val="0"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="1"/></c:catAx>`
    + `<c:valAx><c:axId val="102"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E6DFCF"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="&quot;R$&quot; #,##0" sourceLinked="0"/><c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/><c:spPr><a:ln><a:noFill/></a:ln></c:spPr>${text(900, '5F6A63')}<c:crossAx val="101"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>`
    + `<c:spPr><a:noFill/></c:spPr></c:plotArea>`
    + `<c:legend><c:legendPos val="b"/><c:overlay val="0"/>${text(1000, '16291F')}</c:legend><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>`
    + `<c:spPr><a:solidFill><a:srgbClr val="FFFDF8"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="E6DFCF"/></a:solidFill></a:ln></c:spPr></c:chartSpace>`;
}

function drawingXml(charts: Chart[], first: number) {
  const anchor = (ch: Chart, i: number) => `<xdr:twoCellAnchor editAs="oneCell">`
    + `<xdr:from><xdr:col>${ch.from[0]}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${ch.from[1]}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>`
    + `<xdr:to><xdr:col>${ch.to[0]}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${ch.to[1]}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>`
    + `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${i + 2}" name="Gráfico ${first + i}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>`
    + `<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart r:id="rId${i + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" ${C_NS}>${charts.map(anchor).join('')}</xdr:wsDr>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00;[Red]\\-&quot;R$&quot;\\ #,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="mmm/yyyy"/></numFmts>
<fonts count="5"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FFFFFDF8"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="20"/><color rgb="FF0D3B2C"/><name val="Calibri"/><family val="2"/></font><font><sz val="10"/><color rgb="FF5F6A63"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0D3B2C"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF6F0E3"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FF0D3B2C"/></top><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="15">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="10" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="10" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="10" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

export function workbook(sheets: SheetSpec[]): Buffer {
  const ns = 'http://schemas.openxmlformats.org';
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const rel = (items: [string, string][]) => strToU8(`${head}<Relationships xmlns="${ns}/package/2006/relationships">${items.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/${type}" Target="${target}"/>`).join('')}</Relationships>`);
  const files: Record<string, Uint8Array> = {};
  const types: string[] = [];
  let chartNo = 0, drawingNo = 0;
  sheets.forEach((s, i) => {
    const charts = s.charts ?? [];
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s, i === 0, charts.length > 0));
    types.push(`<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`);
    if (!charts.length) return;
    const d = ++drawingNo;
    files[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = rel([['drawing', `../drawings/drawing${d}.xml`]]);
    files[`xl/drawings/drawing${d}.xml`] = strToU8(drawingXml(charts, chartNo + 1));
    types.push(`<Override PartName="/xl/drawings/drawing${d}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
    const ids = charts.map((ch) => {
      const c = ++chartNo;
      files[`xl/charts/chart${c}.xml`] = strToU8(chartXml(ch));
      types.push(`<Override PartName="/xl/charts/chart${c}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
      return c;
    });
    files[`xl/drawings/_rels/drawing${d}.xml.rels`] = rel(ids.map((c) => ['chart', `../charts/chart${c}.xml`]));
  });
  files['[Content_Types].xml'] = strToU8(`${head}<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${types.join('')}</Types>`);
  files['_rels/.rels'] = rel([['officeDocument', 'xl/workbook.xml']]);
  files['xl/workbook.xml'] = strToU8(`${head}<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${xml(sheetName(s.name))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`);
  files['xl/_rels/workbook.xml.rels'] = rel([...sheets.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`] as [string, string]), ['styles', 'styles.xml']]);
  files['xl/styles.xml'] = strToU8(STYLES);
  return Buffer.from(zipSync(files));
}
