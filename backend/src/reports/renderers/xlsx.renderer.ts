import ExcelJS from 'exceljs';
import { ReportCtx, ReportResult } from '../report.types';
import { fdt } from '../report.utils';
import { stationHeader } from './pdf.renderer';

const NUM = /^-?\d+(\.\d+)?$/;

/** Excel export: title rows, bold frozen header, numeric cells with number formats, totals row. */
export async function renderXlsx(result: ReportResult, ctx: ReportCtx): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Petrol Pump ERP';
  const ws = wb.addWorksheet(result.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  const cols = result.columns;
  const n = Math.max(cols.length, 1);
  const head = stationHeader(ctx);

  const titleLines: [string, number, boolean][] = [
    [head.name, 14, true],
    ...head.lines.map((l): [string, number, boolean] => [l, 10, false]),
    [result.title, 13, true],
    [result.subtitle, 10, false],
    [`Printed on ${fdt(new Date())} (PKT)`, 9, false],
  ];
  for (const [text, size, bold] of titleLines) {
    const row = ws.addRow([text]);
    ws.mergeCells(row.number, 1, row.number, n);
    row.getCell(1).font = { size, bold };
    row.getCell(1).alignment = { horizontal: 'center' };
  }
  ws.addRow([]);

  const header = ws.addRow(cols.map((c) => c.label));
  header.eachCell((cell, i) => {
    cell.font = { bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDDE6F3' } };
    cell.alignment = { horizontal: cols[i - 1].align };
    cell.border = { bottom: { style: 'thin' } };
  });
  ws.views = [{ state: 'frozen', ySplit: header.number }];

  const widths = cols.map((c) => c.label.length);
  const put = (values: Record<string, unknown>, bold: boolean, total = false) => {
    const row = ws.addRow(
      cols.map((c, i) => {
        const v = values[c.key];
        if (v == null || v === '' || v === false) return null;
        const s = String(v);
        widths[i] = Math.max(widths[i], s.length + (c.type === 'money' || c.type === 'qty' ? 4 : 0));
        return (c.type === 'money' || c.type === 'qty') && NUM.test(s) ? Number(s) : s;
      }),
    );
    row.eachCell({ includeEmpty: true }, (cell, i) => {
      const c = cols[i - 1];
      if (c.type === 'money') cell.numFmt = '#,##0.00';
      if (c.type === 'qty') cell.numFmt = '#,##0.000';
      cell.alignment = { horizontal: c.align };
      if (bold) cell.font = { bold: true };
      if (total) cell.border = { top: { style: 'thin' }, bottom: { style: 'double' } };
    });
  };
  for (const r of result.rows) put(r, !!r._bold);
  if (result.totals) {
    const t: Record<string, unknown> = { ...result.totals };
    if (!cols.some((c) => c.type === 'text' && t[c.key])) {
      const first = cols.find((c) => c.type === 'text' || c.type === 'date');
      if (first) t[first.key] = 'Total';
    }
    put(t, true, true);
  }
  cols.forEach((_, i) => (ws.getColumn(i + 1).width = Math.min(Math.max(widths[i] + 2, 8), 60)));
  ws.pageSetup = { paperSize: 9, orientation: cols.length > 7 ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  const ab = await wb.xlsx.writeBuffer();
  return Buffer.from(ab as ArrayBuffer);
}
