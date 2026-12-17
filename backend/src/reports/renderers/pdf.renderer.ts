import * as path from 'path';
import { ReportColumn, ReportCtx, ReportResult, ReportRow } from '../report.types';
import { fdt, thousands } from '../report.utils';

type PdfCtor = typeof import('pdfkit');
let pdfCtor: PdfCtor | null = null;

/**
 * Load pdfkit lazily. Its fontkit dependency is ESM-only: plain Node (require(esm)) loads it fine, but runtimes
 * without require(esm) support (e.g. the Jest module loader) cannot, so fall back to pdfkit's self-contained bundle.
 */
function loadPdfKit(): PdfCtor {
  if (pdfCtor) return pdfCtor;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    pdfCtor = require('pdfkit') as PdfCtor;
  } catch {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    pdfCtor = require(path.join(path.dirname(require.resolve('pdfkit')), 'pdfkit.standalone.js')) as PdfCtor;
  }
  return pdfCtor;
}

const FONT = 'Helvetica';
const BOLD = 'Helvetica-Bold';
const BODY = 7.5;
const PAD = 3;

/** Display text of a cell: numbers get thousands separators. */
export function cellText(c: ReportColumn, v: unknown): string {
  if (v == null || v === false) return '';
  const s = String(v);
  return c.type === 'money' || c.type === 'qty' ? thousands(s) : s;
}

/** Station block printed at the top of a report. */
export function stationHeader(ctx: ReportCtx): { name: string; lines: string[] } {
  if (ctx.consolidated) return { name: 'Consolidated Report', lines: [ctx.stations.map((s) => s.name).join(', ')] };
  const s = ctx.stations[0];
  return { name: s?.name ?? '', lines: [s?.address, s?.phone ? `Phone: ${s.phone}` : null, s?.ntn ? `NTN: ${s.ntn}` : null].filter((x): x is string => !!x) };
}

function fit(doc: PDFKit.PDFDocument, text: string, width: number): string {
  if (doc.widthOfString(text) <= width) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (doc.widthOfString(text.slice(0, mid) + '...') <= width) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo) + '...';
}

/** A4 PDF: station header, title, table with repeating header row, totals, "Page x of y" and printed-on footer. */
export function renderPdf(result: ReportResult, ctx: ReportCtx): Promise<Buffer> {
  const landscape = result.columns.length > 7;
  const PDFDocument = loadPdfKit();
  const doc = new PDFDocument({
    size: 'A4', layout: landscape ? 'landscape' : 'portrait', bufferPages: true,
    margins: { top: 30, bottom: 36, left: 28, right: 28 }, info: { Title: result.title },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const left = doc.page.margins.left;
  const avail = doc.page.width - left - doc.page.margins.right;
  const bottomLimit = () => doc.page.height - doc.page.margins.bottom - 14;
  const cols = result.columns;
  const totals = result.totals;
  const totalsRow: ReportRow | null = totals ? { ...Object.fromEntries(cols.map((c) => [c.key, totals[c.key] ?? ''])), _bold: true } : null;
  if (totalsRow && !cols.some((c) => totals![c.key] && c.type === 'text')) {
    const firstText = cols.find((c) => c.type === 'text' || c.type === 'date');
    if (firstText) totalsRow[firstText.key] = 'Total';
  }

  // column widths from content
  doc.fontSize(BODY);
  const sample = [...result.rows.slice(0, 400), ...(totalsRow ? [totalsRow] : [])];
  const desired = cols.map((c) => {
    doc.font(BOLD);
    let w = doc.widthOfString(c.label);
    doc.font(FONT);
    for (const r of sample) w = Math.max(w, doc.widthOfString(cellText(c, r[c.key])));
    return Math.min(Math.max(w + PAD * 2, 28), c.type === 'text' ? 260 : 120);
  });
  let widths = [...desired];
  const sumW = widths.reduce((a, b) => a + b, 0);
  if (sumW > avail) {
    const fixed = cols.reduce((s, c, i) => s + (c.type === 'text' ? 0 : widths[i]), 0);
    const textTotal = sumW - fixed;
    const room = avail - fixed;
    if (room > cols.filter((c) => c.type === 'text').length * 30 && textTotal > 0) widths = widths.map((w, i) => (cols[i].type === 'text' ? Math.max(30, (w / textTotal) * room) : w));
    const s2 = widths.reduce((a, b) => a + b, 0);
    if (s2 > avail) widths = widths.map((w) => (w * avail) / s2);
  } else {
    const textIdx = cols.map((c, i) => (c.type === 'text' ? i : -1)).filter((i) => i >= 0);
    const extra = avail - sumW;
    if (textIdx.length) for (const i of textIdx) widths[i] += extra / textIdx.length;
    else widths = widths.map((w) => w + extra / widths.length);
  }
  const xs: number[] = [];
  widths.reduce((x, w, i) => ((xs[i] = x), x + w), left);
  const rowH = BODY + PAD * 2;

  // header block (first page)
  const head = stationHeader(ctx);
  let y = doc.page.margins.top;
  doc.font(BOLD).fontSize(14).text(head.name, left, y, { width: avail, align: 'center' });
  y = doc.y;
  doc.font(FONT).fontSize(8.5);
  for (const l of head.lines) {
    doc.text(l, left, y, { width: avail, align: 'center' });
    y = doc.y;
  }
  y += 4;
  doc.font(BOLD).fontSize(12).text(result.title, left, y, { width: avail, align: 'center' });
  y = doc.y;
  if (result.subtitle) {
    doc.font(FONT).fontSize(8.5).text(result.subtitle, left, y, { width: avail, align: 'center' });
    y = doc.y;
  }
  y += 6;

  const drawHeader = () => {
    doc.rect(left, y, avail, rowH).fill('#dde6f3');
    doc.fillColor('#000').font(BOLD).fontSize(BODY);
    cols.forEach((c, i) => doc.text(fit(doc, c.label, widths[i] - PAD * 2), xs[i] + PAD, y + PAD, { width: widths[i] - PAD * 2, align: c.align, lineBreak: false }));
    y += rowH;
    doc.moveTo(left, y).lineTo(left + avail, y).lineWidth(0.6).stroke('#555');
  };
  const drawRow = (r: ReportRow, isTotal = false) => {
    if (y + rowH > bottomLimit()) {
      doc.addPage();
      y = doc.page.margins.top;
      drawHeader();
    }
    if (isTotal) {
      doc.moveTo(left, y).lineTo(left + avail, y).lineWidth(0.8).stroke('#000');
      doc.rect(left, y, avail, rowH).fill('#f0f0f0');
      doc.fillColor('#000');
    }
    doc.font(r._bold ? BOLD : FONT).fontSize(BODY);
    cols.forEach((c, i) => {
      const t = cellText(c, r[c.key]);
      if (t) doc.text(fit(doc, t, widths[i] - PAD * 2), xs[i] + PAD, y + PAD, { width: widths[i] - PAD * 2, align: c.align, lineBreak: false });
    });
    y += rowH;
    doc.moveTo(left, y).lineTo(left + avail, y).lineWidth(0.2).stroke('#bbb');
  };

  drawHeader();
  if (!result.rows.length) {
    doc.font(FONT).fontSize(BODY).text('No records for the selected filters.', left, y + PAD, { width: avail, align: 'center' });
    y += rowH;
  }
  for (const r of result.rows) drawRow(r);
  if (totalsRow) drawRow(totalsRow, true);

  // footer on every page
  const printed = `Printed on ${fdt(new Date())} (PKT)`;
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bm = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const fy = doc.page.height - 24;
    doc.font(FONT).fontSize(7).fillColor('#444');
    doc.text(printed, left, fy, { width: avail / 2, align: 'left', lineBreak: false });
    doc.text(`Page ${i - range.start + 1} of ${range.count}`, left + avail / 2, fy, { width: avail / 2, align: 'right', lineBreak: false });
    doc.page.margins.bottom = bm;
  }
  doc.end();
  return done;
}
