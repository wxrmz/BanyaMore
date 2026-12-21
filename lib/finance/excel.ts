import { deflateRawSync } from 'node:zlib';
import type { FinanceReport } from './engine.ts';
import { detailTitle, EXPENSE_COLUMNS, INCOME_COLUMNS, netIncomeRows, variableExpenseGroups } from './detail.ts';
import { financeSheet, numberedTitle, SHEET_COLUMNS, SHEET_FOOTER, SHEET_HEAD_FILL } from './sheet.ts';

const escapeXml = (value: string) => value
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const RUB_FORMAT = 164;
const INT_FORMAT = 1;
const DATE_TIME_FORMAT = 165;
const SIGNED_RUB_FORMAT = 166;
const excelDate = (value: string) => {
  const epochMs = Date.parse(value.replace(' ', 'T') + 'Z');
  return Number.isFinite(epochMs) ? epochMs / 86_400_000 + 25569 : null;
};

type CellStyle = { fill?: string; font?: keyof typeof FONTS; format?: number; border?: boolean; align?: 'center'; wrap?: boolean };
type Cell = string | number | null | { f: string; v: number };

const FONTS = { bold: 1, head: 2, month: 3, large: 4, small: 5 } as const;

const column = (index: number) => {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
};

class Styles {
  private fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  private fillIndex = new Map<string, number>();
  private xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private xfIndex = new Map<string, number>();

  id(style: CellStyle) {
    const key = JSON.stringify(style);
    const known = this.xfIndex.get(key);
    if (known !== undefined) return known;
    let fillId = 0;
    if (style.fill) {
      const argb = `FF${style.fill.slice(1).toUpperCase()}`;
      fillId = this.fillIndex.get(argb) ?? this.fills.push(`<fill><patternFill patternType="solid"><fgColor rgb="${argb}"/><bgColor indexed="64"/></patternFill></fill>`) - 1;
      this.fillIndex.set(argb, fillId);
    }
    const fontId = style.font ? FONTS[style.font] : 0;
    const format = style.format ?? 0;
    const attrs = `numFmtId="${format}" fontId="${fontId}" fillId="${fillId}" borderId="${style.border ? 1 : 0}" xfId="0"`
      + `${format ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${style.border ? ' applyBorder="1"' : ''}`;
    const id = this.xfs.push(style.align || style.wrap
      ? `<xf ${attrs} applyAlignment="1"><alignment ${style.align ? `horizontal="${style.align}"` : ''} vertical="center"${style.wrap ? ' wrapText="1"' : ''}/></xf>`
      : `<xf ${attrs}/>`) - 1;
    this.xfIndex.set(key, id);
    return id;
  }

  xml() {
    const side = (name: string) => `<${name} style="thin"><color rgb="FF000000"/></${name}>`;
    return `${XML}<styleSheet xmlns="${MAIN_NS}">`
      + `<numFmts count="5"><numFmt numFmtId="167" formatCode="dd.mm.yyyy"/><numFmt numFmtId="168" formatCode="yyyy-mm-dd hh:mm"/><numFmt numFmtId="${RUB_FORMAT}" formatCode="#,##0.00&quot; ₽&quot;"/><numFmt numFmtId="${DATE_TIME_FORMAT}" formatCode="dd.mm.yyyy hh:mm"/><numFmt numFmtId="${SIGNED_RUB_FORMAT}" formatCode="+#,##0.00&quot; ₽&quot;;-#,##0.00&quot; ₽&quot;;#,##0.00&quot; ₽&quot;"/></numFmts>`
      + '<fonts count="6"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>'
      + '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="20"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>'
      + '<font><b/><sz val="16"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="8"/><name val="Calibri"/><family val="2"/></font></fonts>'
      + `<fills count="${this.fills.length}">${this.fills.join('')}</fills>`
      + `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${['left', 'right', 'top', 'bottom'].map(side).join('')}<diagonal/></border></borders>`
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>`
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  }
}

const cellXml = (ref: string, value: Cell, style: number) => {
  const s = style ? ` s="${style}"` : '';
  if (value === null) return `<c r="${ref}"${s}/>`;
  if (typeof value === 'object') return `<c r="${ref}"${s}><f>${value.f}</f><v>${Math.round(value.v * 100) / 100}</v></c>`;
  if (typeof value === 'number') return `<c r="${ref}"${s}><v>${Number.isFinite(value) ? value : 0}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
};

type SheetRows = Array<{ cells: Cell[]; styles: number[]; height?: number }>;

const sheetXml = (rows: SheetRows, widths: number[], extra: { print?: boolean; landscape?: boolean; multiPage?: boolean; merges?: string[] } = {}) => {
  const body = rows.map((row, r) => `<row r="${r + 1}"${row.height ? ` ht="${row.height}" customHeight="1"` : ''}>${
    row.cells.map((value, c) => cellXml(`${column(c)}${r + 1}`, value, row.styles[c] ?? 0)).join('')}</row>`).join('');
  return `${XML}<worksheet xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">`
    + (extra.print ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : '')
    + '<sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="13"/>'
    + `<cols>${widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${body}</sheetData>`
    + (extra.merges?.length ? `<mergeCells count="${extra.merges.length}">${extra.merges.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>` : '')
    + '<pageMargins left="0.4" right="0.4" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>'
    + (extra.print ? `<pageSetup paperSize="9" orientation="${extra.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="${extra.multiPage ? 0 : 1}"/>` : '')
    + '</worksheet>';
};

export function financeWorkbookFiles(report: FinanceReport, previous?: FinanceReport | null, view?: 'expenses' | 'income'): Array<[string, string]> {
  const styles = new Styles();
  const sheet = financeSheet(report, previous);
  const columns = [...SHEET_COLUMNS, ...(previous ? ['Всего (пред. период)', 'Разница'] : [])];
  const blanks = columns.map(() => null);
  const edge = (title: string, titleFont: 'month' | 'head', height: number) => ({
    cells: [title, ...columns],
    styles: [styles.id({ fill: SHEET_HEAD_FILL, font: titleFont, border: true, align: 'center' }),
      ...columns.map(() => styles.id({ fill: SHEET_HEAD_FILL, font: 'head', border: true, align: 'center' }))],
    height,
  });
  const reportRows: SheetRows = [edge(sheet.title, 'month', 30)];
  const totalRow = new Map<string, number>();
  const merges: string[] = [];
  let firstDataRow = 0;
  for (const row of sheet.rows) {
    const r = reportRows.length + 1;
    if (!row.amounts) {
      reportRows.push({ cells: [row.title, ...blanks], styles: [row.title, ...columns].map(() => styles.id({ fill: row.fill, font: row.large ? 'large' : 'bold', border: true, align: 'center' })), height: row.large ? 30 : undefined });
      merges.push(`A${r}:${column(columns.length)}${r}`);
      firstDataRow = r + 1;
      continue;
    }
    const centered = row.kind !== 'row';
    const text = styles.id({ fill: row.fill, font: row.kind === 'total' ? 'small' : 'bold', border: true, align: centered ? 'center' : undefined, wrap: true });
    const money = styles.id({ fill: row.fill, font: 'bold', border: true, format: RUB_FORMAT });
    const { cash, cashless, total } = row.amounts;
    let values: Cell[];
    if (row.kind === 'row') {
      values = [cash, cashless, { f: `B${r}+C${r}`, v: total }];
    } else if (row.kind === 'total') {
      totalRow.set(row.block ?? '', r);
      values = firstDataRow < r
        ? ['B', 'C', 'D'].map((col, i) => ({ f: `SUM(${col}${firstDataRow}:${col}${r - 1})`, v: [cash, cashless, total][i] }))
        : [cash, cashless, total];
    } else {
      const refs = row.key === 'total:expenses'
        ? ['fixed', 'variable', 'credit'].map((id) => totalRow.get(id)).filter((n) => n !== undefined)
        : [totalRow.get('revenue'), r - 1, totalRow.get('unmapped')].filter((n) => n !== undefined);
      values = ['B', 'C', 'D'].map((col, i) => refs.length ? { f: refs.map((n) => `${col}${n}`).join('+'), v: [cash, cashless, total][i] } : [cash, cashless, total][i]);
    }
    if (row.previous) values.push(row.previous.total, { f: `D${r}-E${r}`, v: total - row.previous.total });
    reportRows.push({ cells: [numberedTitle(row), ...values], styles: [text, ...values.map(() => money)], height: row.kind === 'summary' ? 18 : undefined });
  }
  reportRows.push(edge(SHEET_FOOTER, 'head', 18));
  for (const warning of report.warnings) {
    const row = reportRows.length + 1;
    merges.push(`A${row}:${column(columns.length - 1)}${row}`);
    reportRows.push({ cells: [warning], styles: [styles.id({ fill: '#ffe699', wrap: true })], height: 28 });
  }
  const rowTitles = new Map(report.blocks.flatMap((block) => block.rows.map((row) => [row.key, row.title] as const)));
  const bold = styles.id({ font: 'bold' });
  const plainMoney = styles.id({ format: RUB_FORMAT });
  const int = styles.id({ format: INT_FORMAT });
  const date = styles.id({ format: DATE_TIME_FORMAT });
  const opHeader = ['Дата и время', 'Операция', 'Статья YCLIENTS', 'ID статьи', 'Сумма', 'Оплата', 'Касса', 'Комментарий', 'Источник', 'ID операции', 'Строка отчёта'];
  const operationRows: SheetRows = [
    { cells: opHeader, styles: opHeader.map(() => bold) },
    ...report.operations.map((op) => ({
      cells: [excelDate(op.vladDateTime), op.name, op.articleTitle, op.articleId, op.amount, op.payment === 'cash' ? 'Наличные' : 'Безналичные',
        op.accountTitle, op.comment, op.source, op.id, op.row ? rowTitles.get(op.row) ?? op.row : 'Нераспределено'],
      styles: [date, 0, 0, 0, plainMoney, 0, 0, 0, 0, int, 0],
    })),
  ];
  const centered = (fill: string) => styles.id({ fill, font: 'bold', border: true, align: 'center', wrap: true });
  const expenseHeader = { cells: EXPENSE_COLUMNS, styles: EXPENSE_COLUMNS.map(() => centered('#DDEBF7')), height: 20 };
  const expenseRows: SheetRows = [
    { cells: [detailTitle(report.from, report.to, true)], styles: [centered('#FFFFFF')], height: 20 },
    expenseHeader,
  ];
  const expenseMerges = ['A1:J1'];
  const expenseTotal = (title: string, value: number, fill: string) => {
    const n = expenseRows.length + 1;
    expenseMerges.push(`A${n}:D${n}`, `F${n}:J${n}`);
    expenseRows.push({
      cells: [title, null, null, null, value],
      styles: [...Array(4).fill(styles.id({ fill, font: 'bold', border: true, align: 'center' })),
        styles.id({ fill, font: 'bold', border: true, format: RUB_FORMAT, align: 'center' })],
      height: 18,
    });
  };
  const body = styles.id({ font: 'bold', border: true, wrap: true });
  const currency = styles.id({ border: true, font: 'bold', format: SIGNED_RUB_FORMAT, align: 'center' });
  const id = styles.id({ border: true, font: 'bold', format: INT_FORMAT, align: 'center' });
  const lines = (text: string, width: number) => text.split(/\r?\n/).reduce((n, line) => n + Math.max(1, Math.ceil(line.length / width)), 0);
  variableExpenseGroups(report).forEach((group, index) => {
    const section = index % 2 ? '#F8CBAD' : '#F9D0A5';
    const n = expenseRows.length + 1;
    expenseMerges.push(`A${n}:J${n}`);
    expenseRows.push({ cells: [group.title], styles: [centered(section)], height: 18 });
    const dateStyle = styles.id({ border: true, font: 'bold', align: 'center', format: group.key === 'variable.statement' ? 167 : 168 });
    for (const op of group.operations) {
      expenseRows.push({
        cells: [excelDate(op.vladDateTime), op.name, op.articleTitle, op.articleId, op.amount, op.payment === 'cash' ? 'Наличные' : 'Безналичные',
          op.accountTitle, op.comment, op.source, op.id],
        styles: [dateStyle, body, body, body, currency, body, body, body, body, id],
        height: Math.min(409, 16 * Math.max(lines(op.name, 22), lines(op.articleTitle, 24), lines(op.accountTitle, 16), lines(op.comment, 34)) + 3),
      });
    }
    expenseTotal('ИТОГО', group.total, section);
  });
  expenseTotal('ОБЩИЙ ИТОГ', -report.totals.variable.total, '#FF7979');
  expenseRows.push(expenseHeader);
  const incomeRows: SheetRows = [
    { cells: [detailTitle(report.from, report.to)], styles: [centered('#FFFFFF')], height: 42 },
    { cells: INCOME_COLUMNS, styles: INCOME_COLUMNS.map(() => centered('#D9E1F2')), height: 24 },
  ];
  const incomeMerges = ['A1:E1', 'A4:E4'];
  netIncomeRows(report).forEach(({ title, values, fill }, index) => {
    const total = title.startsWith('ИТОГО');
    const label = styles.id({ fill, font: 'bold', border: true, wrap: true, align: index === 0 ? 'center' : undefined });
    const amount = styles.id({ fill, font: 'bold', border: true, format: RUB_FORMAT });
    incomeRows.push({ cells: [title, ...values], styles: [label, ...values.map(() => amount)], height: total ? 22 : 16 });
    if (index === 0) incomeRows.push({ cells: ['РАСХОДНАЯ ЧАСТЬ'], styles: [centered('#FFD966')], height: 18 });
  });
  for (const warning of report.warnings) {
    const index = incomeRows.length + 1;
    incomeMerges.push(`A${index}:E${index}`);
    incomeRows.push({ cells: [warning], styles: [styles.id({ fill: '#ffe699', wrap: true })], height: 28 });
  }
  const expenseSheet = { name: 'Переменные расходы', xml: sheetXml(expenseRows, [17, 24, 26, 10, 15, 13, 18, 36, 14, 12], { print: true, landscape: true, multiPage: true, merges: expenseMerges }), repeat: true };
  const incomeSheet = { name: 'Чистый доход', xml: sheetXml(incomeRows, [33, 31, 45, 40, 22], { print: true, landscape: true, merges: incomeMerges }) };
  const operationsSheet = (rows: SheetRows) => ({ name: 'Операции', xml: sheetXml(rows, [20, 32, 28, 10, 14, 13, 26, 32, 24, 14, 26]) });
  const variableKeys = new Set(report.blocks.find(block => block.id === 'variable')?.rows.map(row => row.key));
  const sheets = view === 'expenses' ? [expenseSheet, operationsSheet(operationRows.filter((_, i) =>
    i === 0 || variableKeys.has(report.operations[i - 1].row ?? '')))] : view === 'income' ? [incomeSheet] : [
    { name: 'Финотчёт', xml: sheetXml(reportRows, previous ? [36, 17, 19, 19, 21, 18] : [36, 33, 49, 43], { print: true, merges }) },
    operationsSheet(operationRows),
    expenseSheet, incomeSheet,
  ];
  if (!view && report.bathRevenue?.length) {
    const headers = ['Баня', 'Оплаты по аренде', 'Скидки КПП', 'Выручка до КПП'];
    const amount = styles.id({ border: true, format: RUB_FORMAT });
    const details: SheetRows = [
      { cells: [`YCLIENTS · ${report.from} — ${report.to} · выручка бань до скидок КПП`], styles: [centered('#D9E1F2')], height: 28 },
      { cells: headers, styles: headers.map(() => centered('#E2EFDA')), height: 22 },
    ];
    for (const bath of report.bathRevenue) {
      const n = details.length + 1;
      details.push({ cells: [bath.title, bath.paid, bath.kpp, { f: `ROUND(B${n}+C${n},2)`, v: bath.gross }],
        styles: [body, amount, amount, amount], height: 20 });
    }
    const ranges = ['A1:D1'];
    for (const message of [...report.warnings, 'Скидки уже включены в выручку. Отдельные компенсации отражены только в расходах.']) {
      const n = details.length + 1;
      ranges.push(`A${n}:D${n}`);
      details.push({ cells: [message], styles: [centered('#FFF2CC')], height: 34 });
    }
    sheets.push({ name: 'Акции КПП', xml: sheetXml(details, [19, 24, 21, 26], { print: true, merges: ranges }) });
  }
  const sheetType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml';
  const relsNs = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const printTitles = sheets.flatMap((entry, index) => 'repeat' in entry && entry.repeat
    ? [`<definedName name="_xlnm.Print_Titles" localSheetId="${index}">'Переменные расходы'!$1:$2</definedName>`] : []).join('');
  return [
    ['[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${sheetType}"/>`).join('')
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', `${XML}<Relationships xmlns="${relsNs}"><Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${XML}<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><sheets>`
      + sheets.map(({ name }, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
      + `</sheets>${printTitles ? `<definedNames>${printTitles}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="${relsNs}">`
      + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="rId${sheets.length + 1}" Type="${REL_NS}/styles" Target="styles.xml"/></Relationships>`],
    ...sheets.map(({ xml }, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, xml]),
    ['xl/styles.xml', styles.xml()],
  ];
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export const crc32 = (data: Uint8Array) => {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

export function zipFiles(files: Array<[string, string]>) {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of files) {
    const data = Buffer.from(content, 'utf8');
    const packed = deflateRawSync(data);
    const fileName = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(fileName.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt16LE(0x21, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(fileName.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, fileName, packed);
    central.push(entry, fileName);
    offset += local.length + fileName.length + packed.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}

export const financeReportToXlsx = (report: FinanceReport, previous?: FinanceReport | null, view?: 'expenses' | 'income') => zipFiles(financeWorkbookFiles(report, previous, view));
