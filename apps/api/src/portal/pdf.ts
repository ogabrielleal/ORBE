/** Simple A4 report: title, lines of context and one table. Same input, same bytes, so a repeated report is recognised by its hash. */
export type ReportColumn = {label: string; width: number; right?: boolean};
export type Report = {title: string; subtitle: string[]; columns: ReportColumn[]; rows: string[][]; total?: string[]; footer: string};
const width = 595, height = 842, margin = 40, line = 15;

const clean = (text: string) => text.replace(/[\u2013\u2014]/g, '-').replace(/[\u201c\u201d]/g, '"').replace(/[\u2018\u2019]/g, "'").replace(/\u00a0/g, ' ').replace(/[^\x20-\x7e\u00a1-\u00ff]/g, '?');
const escape = (text: string) => clean(text).replace(/[\\()]/g, '\\$&');
/** Width in thousandths of the size. Exact for figures, which are aligned to the right, and close enough to cut long names. */
const measure = (text: string) => [...clean(text)].reduce((sum, c) => sum + (/[0-9$]/.test(c) ? 556 : /[.,:;/ ilj|!'I]/.test(c) ? 278 : c === '-' ? 333 : /[A-ZÀ-Þ]/.test(c) ? 722 : 556), 0);
function fit(text: string, size: number, space: number) {
  if (measure(text) * size / 1000 <= space) return text;
  let short = text;
  while (short.length > 1 && measure(short + '...') * size / 1000 > space) short = short.slice(0, -1);
  return short.trimEnd() + '...';
}

export function reportPdf(report: Report): Buffer {
  const pages: string[] = [], total = report.columns.reduce((n, c) => n + c.width, 0), scale = (width - margin * 2) / total;
  let content = '', y = 0;
  const text = (value: string, x: number, size: number, bold = false, color = '0.12 0.16 0.22') => { content += `BT ${color} rg /F${bold ? 2 : 1} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${escape(value)}) Tj ET\n`; };
  const row = (cells: string[], bold = false) => {
    let x = margin;
    report.columns.forEach((column, i) => {
      const space = column.width * scale - 8, value = fit(cells[i] ?? '', 9, space);
      text(value, column.right ? x + 4 + space - measure(value) * 9 / 1000 : x + 4, 9, bold); x += column.width * scale;
    });
    y -= line;
  };
  const rule = (gray: number) => { content += `${gray} G 0.6 w ${margin} ${(y + 11).toFixed(2)} m ${width - margin} ${(y + 11).toFixed(2)} l S\n`; };
  const open = (first: boolean) => {
    y = height - margin - 12;
    text(first ? report.title : report.title + ' (continuação)', margin, first ? 15 : 11, true, '0.06 0.17 0.27'); y -= 20;
    if (first) for (const item of report.subtitle) { text(fit(item, 9.5, width - margin * 2), margin, 9.5); y -= 14; }
    y -= 8;
    content += `0.93 0.95 0.96 rg ${margin} ${(y - 4).toFixed(2)} ${width - margin * 2} ${line} re f\n`;
    row(report.columns.map(c => c.label), true); y -= 2;
  };
  const close = () => { pages.push(content); content = ''; };
  open(true);
  for (const cells of report.rows) { if (y < margin + 34) { close(); open(false); } row(cells); }
  if (!report.rows.length) { text('Sem registros no período.', margin + 4, 9); y -= line; }
  if (report.total) { if (y < margin + 34) { close(); open(false); } rule(0.6); row(report.total, true); }
  close();

  const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  pages.forEach((page, i) => {
    const foot = `BT 0.4 0.45 0.5 rg /F1 7.5 Tf ${margin} 26 Td (${escape(fit(report.footer, 7.5, width - margin * 2 - 60))}) Tj ET\nBT /F1 7.5 Tf ${width - margin - 45} 26 Td (${i + 1} de ${pages.length}) Tj ET\n`, body = page + foot;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
      `<< /Length ${Buffer.byteLength(body, 'latin1')} >>\nstream\n${body}\nendstream`);
  });
  let file = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const offsets: number[] = [];
  objects.forEach((object, i) => { offsets.push(file.length); file += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const start = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return Buffer.from(file, 'latin1');
}
export const reais = (cents: bigint | string | number) => {
  const value = BigInt(cents), digits = String(value < 0n ? -value : value).padStart(3, '0');
  return `${value < 0n ? '-' : ''}${digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, '.')},${digits.slice(-2)}`;
};
