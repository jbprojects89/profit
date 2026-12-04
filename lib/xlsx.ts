// Planilha .xlsx sem dependência externa: várias abas, valores em reais, datas de verdade e fórmulas que o Excel recalcula.
import { strToU8, zipSync } from 'fflate';

type Style = 'money' | 'date' | 'month' | 'pct' | 'int' | 'bold' | 'boldMoney' | 'boldPct';
/** Texto e número simples, ou valor com formato. "f" é a fórmula; "v" fica como resultado já calculado. */
export type Cell = string | number | null | { v: number | string; s?: Style; f?: string };
export type SheetSpec = { name: string; head: string[]; widths: number[]; rows: Cell[][]; total?: Cell[] };

const STYLE: Record<Style | 'head', number> = { head: 1, money: 2, date: 3, month: 4, pct: 5, bold: 6, boldMoney: 7, int: 8, boldPct: 9 };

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
  if (typeof c.v === 'string') return `<c ${attr} t="inlineStr"><is><t xml:space="preserve">${xml(c.v)}</t></is></c>`;
  const v = Number.isFinite(c.v) ? Math.round(c.v * 100) / 100 : 0;
  return `<c ${attr}>${c.f ? `<f>${xml(c.f)}</f>` : ''}<v>${v}</v></c>`;
}

function sheetXml(sh: SheetSpec, first: boolean) {
  const n = sh.head.length;
  const rows = [
    `<row r="1">${sh.head.map((h, i) => cell(h, `${col(i)}1`, STYLE.head)).join('')}</row>`,
    ...sh.rows.map((r, j) => `<row r="${j + 2}">${r.map((c, i) => cell(c, `${col(i)}${j + 2}`)).join('')}</row>`),
  ];
  const last = sh.rows.length + 1;
  if (sh.total) rows.push(`<row r="${last + 1}">${sh.total.map((c, i) => cell(c ?? '', `${col(i)}${last + 1}`, STYLE.bold)).join('')}</row>`);
  const end = `${col(n - 1)}${sh.total ? last + 1 : last}`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
    + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
    + `<dimension ref="A1:${end}"/>`
    + `<sheetViews><sheetView workbookViewId="0"${first ? ' tabSelected="1"' : ''}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + `<sheetFormatPr defaultRowHeight="18"/>`
    + `<cols>${sh.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${rows.join('')}</sheetData>`
    + (sh.rows.length ? `<autoFilter ref="A1:${col(n - 1)}${last}"/>` : '')
    + `<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>`
    + `</worksheet>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00;[Red]\\-&quot;R$&quot;\\ #,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="mmm/yyyy"/></numFmts>
<fonts count="3"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><color rgb="FFFFFDF8"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0D3B2C"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF6F0E3"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FF0D3B2C"/></top><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="10">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="9" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

export function workbook(sheets: SheetSpec[]): Buffer {
  const ns = 'http://schemas.openxmlformats.org';
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`${head}<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`),
    '_rels/.rels': strToU8(`${head}<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`${head}<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${xml(sheetName(s.name))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`${head}<Relationships xmlns="${ns}/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': strToU8(STYLES),
  };
  sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s, i === 0)); });
  return Buffer.from(zipSync(files));
}
