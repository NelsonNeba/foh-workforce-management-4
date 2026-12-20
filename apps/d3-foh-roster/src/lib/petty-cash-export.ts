import XLSX from 'xlsx-js-style';
import { EXPORT_FILE_PREFIX, VENUE_NAME } from './types';
import { byHead, cashPosition, ledger, money, type CashEntry } from './petty-cash';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const monthName = (ym: string) => {
  const [year, month] = ym.split('-');
  return MONTH_NAMES[Number(month) - 1] + ' ' + year;
};

export type StatementRow = {
  date: string;
  purpose: string;
  head: string;
  paidTo: string;
  branch: string;
  in: number;
  out: number;
  balance: number | null;
};

/** The month as the accountant reads it: dated rows in ledger order, running balance, nothing re-ordered. */
export function statementRows(entries: CashEntry[], opening: number | null): StatementRow[] {
  return ledger(entries, opening).map(row => ({
    date: row.date,
    purpose: row.purpose,
    head: row.head ?? 'Uncategorised',
    paidTo: row.paidTo ?? '',
    branch: row.branch ?? '',
    in: row.in,
    out: row.out,
    balance: row.balance,
  }));
}

const esc = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * The statement as a printable A4 page: what the box started with, what moved, what is left, and who signed it.
 * Rendered to PDF by the platform, so it carries its own styles and no app classes.
 */
export function pettyCashHtml(input: {
  ym: string;
  entries: CashEntry[];
  opening: number | null;
  preparedBy?: string | null;
}): string {
  const { ym, entries, opening, preparedBy } = input;
  const rows = statementRows(entries, opening);
  const position = cashPosition(opening, entries);
  const heads = byHead(entries);
  const dashed = (value: number | null) => (value === null ? '—' : money(value));

  const body = rows
    .map(
      row => `<tr>
      <td class="d">${esc(row.date.slice(8, 10) + ' ' + MONTH_NAMES[Number(row.date.slice(5, 7)) - 1].slice(0, 3))}</td>
      <td class="p">${esc(row.purpose)}${row.paidTo ? ` <span class="muted">· ${esc(row.paidTo)}</span>` : ''}</td>
      <td>${esc(row.head)}</td>
      <td class="c">${esc(row.branch)}</td>
      <td class="n">${row.in ? money(row.in) : ''}</td>
      <td class="n">${row.out ? money(row.out) : ''}</td>
      <td class="n">${dashed(row.balance)}</td>
    </tr>`,
    )
    .join('');

  return `<!doctype html><html><head><meta charset="utf-8"><title>Petty cash ${esc(monthName(ym))}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 9.5pt; margin: 0; }
  h1 { font-size: 15pt; margin: 0 0 2px; }
  .sub { color: #555; font-size: 9pt; margin: 0 0 14px; }
  .figures { display: flex; gap: 10px; margin-bottom: 12px; }
  .figure { flex: 1; border: 1px solid #bbb; padding: 6px 8px; }
  .figure .k { font-size: 7.5pt; letter-spacing: .06em; text-transform: uppercase; color: #666; }
  .figure .v { font-size: 12pt; font-weight: bold; font-variant-numeric: tabular-nums; }
  table { width: 100%; border-collapse: collapse; }
  th { font-size: 7.5pt; text-transform: uppercase; letter-spacing: .05em; text-align: left; border-bottom: 1.5px solid #111; padding: 4px 3px; }
  td { border-bottom: 1px solid #ddd; padding: 3px; vertical-align: top; }
  td.d { white-space: nowrap; color: #444; }
  td.p { width: 44%; }
  td.n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  td.c { text-align: center; }
  .muted { color: #666; }
  tfoot td { font-weight: bold; border-top: 1.5px solid #111; border-bottom: none; }
  .heads { margin-top: 12px; }
  .heads td { border: none; padding: 2px 3px; }
  .sign { display: flex; gap: 40px; margin-top: 26px; }
  .sign div { flex: 1; border-top: 1px solid #111; padding-top: 4px; font-size: 8.5pt; color: #444; }
  .empty { padding: 18px; text-align: center; color: #666; border: 1px dashed #bbb; }
</style></head><body>
<h1>${esc(VENUE_NAME)} — Petty cash statement</h1>
<p class="sub">${esc(monthName(ym))} · ${rows.length} ${rows.length === 1 ? 'entry' : 'entries'} · amounts in AED</p>
<div class="figures">
  <div class="figure"><div class="k">Opening</div><div class="v">${dashed(position.opening)}</div></div>
  <div class="figure"><div class="k">Cash in</div><div class="v">${money(position.in)}</div></div>
  <div class="figure"><div class="k">Cash out</div><div class="v">${money(position.out)}</div></div>
  <div class="figure"><div class="k">Closing</div><div class="v">${dashed(position.closing)}</div></div>
</div>
${
  rows.length
    ? `<table><thead><tr><th>Date</th><th>Purpose</th><th>Head</th><th>Br.</th><th class="n">In</th><th class="n">Out</th><th class="n">Balance</th></tr></thead>
<tbody>${body}</tbody>
<tfoot><tr><td colspan="4">Total</td><td class="n">${money(position.in)}</td><td class="n">${money(position.out)}</td><td class="n">${dashed(position.closing)}</td></tr></tfoot></table>`
    : '<div class="empty">Nothing recorded in this month.</div>'
}
${
  heads.length
    ? `<table class="heads"><tbody>${heads
        .map(h => `<tr><td>${esc(h.head)}</td><td class="n">${money(h.out)}</td><td class="n muted">${Math.round(h.share * 100)}%</td></tr>`)
        .join('')}</tbody></table>`
    : ''
}
<div class="sign"><div>Prepared by${preparedBy ? ' — ' + esc(preparedBy) : ''}</div><div>Approved by</div><div>Date</div></div>
</body></html>`;
}

const THIN = { style: 'thin', color: { rgb: '999999' } } as const;
const BORDER = { top: THIN, bottom: THIN, left: THIN, right: THIN };
const MONEY_FMT = '#,##0.00';

/** The month as a workbook the accountant can pivot: one sheet, plain numbers, no merged decorations. */
export function exportPettyCashExcel(entries: CashEntry[], opening: number | null, ym: string) {
  const rows = statementRows(entries, opening);
  const position = cashPosition(opening, entries);
  const heads = byHead(entries);

  const aoa: (string | number)[][] = [
    [VENUE_NAME + ' — Petty cash'],
    [monthName(ym)],
    [],
    ['Opening', position.opening ?? 'not set'],
    ['Cash in', position.in],
    ['Cash out', position.out],
    ['Closing', position.closing ?? 'not set'],
    [],
    ['Date', 'Purpose', 'Head', 'Paid to', 'Branch', 'Cash in', 'Cash out', 'Balance'],
    ...rows.map(row => [row.date, row.purpose, row.head, row.paidTo, row.branch, row.in, row.out, row.balance ?? '']),
    [],
    ['Total', '', '', '', '', position.in, position.out, position.closing ?? ''],
    [],
    ['By head', '', 'Cash out'],
    ...heads.map(head => [head.head, head.count, head.out]),
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 12 }, { wch: 46 }, { wch: 16 }, { wch: 16 }, { wch: 9 },
    { wch: 11 }, { wch: 11 }, { wch: 12 },
  ];

  // Bold the title and the header row, box the table, and format the money columns as money.
  const title = { font: { bold: true, sz: 13 } };
  const header = { font: { bold: true }, border: BORDER };
  const cell = { border: BORDER };
  const moneyCell = { border: BORDER, numFmt: MONEY_FMT };
  const total = { font: { bold: true }, border: BORDER, numFmt: MONEY_FMT };

  const set = (addr: string, style: Record<string, unknown>) => {
    const existing = ws[addr];
    if (existing) (existing as { s?: unknown }).s = style;
  };

  set('A1', title);
  set('A2', { font: { sz: 10, color: { rgb: '666666' } } });
  for (const col of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']) set(col + '9', header);

  const firstData = 10;
  const lastData = firstData + Math.max(rows.length, 1) - 1;
  for (let r = firstData; r <= lastData; r++) {
    for (const [i, col] of ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].entries()) {
      set(col + r, i >= 5 ? moneyCell : cell);
    }
  }
  const totalRow = lastData + 2;
  for (const col of ['A', 'F', 'G', 'H']) set(col + totalRow, total);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Petty cash ' + ym);
  XLSX.writeFile(wb, `${EXPORT_FILE_PREFIX}_Petty_Cash_${ym}.xlsx`);
}
