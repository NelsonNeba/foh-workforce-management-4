/**
 * Petty cash: the ledger arithmetic, kept out of the page so it can be tested.
 *
 * Everything here is pure. The page reads rows and calls these; the server only moves records.
 */

export const HEADS = [
  'Purchase',
  'Conveyance',
  'Repairs',
  'General',
  'Staff advance',
  'Salary & wages',
  'Temp staff',
  'Events',
  'Marketing',
  'Printing',
  'Suspense',
] as const;
export type Head = (typeof HEADS)[number];

export const BRANCHES = ['D3', 'JVC', 'Serkal'] as const;
export type Branch = (typeof BRANCHES)[number];

export type Receipt = { url: string; filename: string };

export type CashEntry = {
  id: string;
  date: string;
  purpose: string;
  branch: string | null;
  head: string | null;
  paidTo: string | null;
  in: number;
  out: number;
  receipts: Receipt[];
  note: string | null;
  createdAt?: string | null;
};

/** Two decimals, because the workbook's totals drift once floats are added in a different order. */
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const sumMoney = (values: number[]) => round2(values.reduce((total, value) => total + value, 0));

export const monthKey = (iso: string) => iso.slice(0, 7);

export const entriesIn = (entries: CashEntry[], ym: string) => entries.filter(e => monthKey(e.date) === ym);

/**
 * Date order, then the order the rows were entered. Within a day the sequence is a human fact the books rely on,
 * so it is carried by createdAt rather than guessed from the id.
 */
export function ledgerOrder(entries: CashEntry[]): CashEntry[] {
  return [...entries].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const at = a.createdAt ?? '';
    const bt = b.createdAt ?? '';
    if (at !== bt) return at < bt ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

export type LedgerRow = CashEntry & { balance: number | null };

/**
 * The running balance. With no opening figure the balances are null, not zero: a ledger that invents an opening
 * balance is a ledger nobody can audit.
 */
export function ledger(entries: CashEntry[], opening: number | null): LedgerRow[] {
  let running = opening;
  return ledgerOrder(entries).map(entry => {
    if (running === null) return { ...entry, balance: null };
    running = round2(running + entry.in - entry.out);
    return { ...entry, balance: running };
  });
}

export type CashPosition = {
  opening: number | null;
  in: number;
  out: number;
  movement: number;
  closing: number | null;
  entries: number;
};

export function cashPosition(opening: number | null, entries: CashEntry[]): CashPosition {
  const totalIn = sumMoney(entries.map(e => e.in));
  const totalOut = sumMoney(entries.map(e => e.out));
  const movement = round2(totalIn - totalOut);
  return {
    opening,
    in: totalIn,
    out: totalOut,
    movement,
    closing: opening === null ? null : round2(opening + movement),
    entries: entries.length,
  };
}

export type HeadTotal = { head: string; out: number; count: number; share: number };

export const UNCATEGORISED = 'Uncategorised';

/** Outflow by head, largest first; rows the books never categorised are their own bucket, never quietly folded in. */
export function byHead(entries: CashEntry[]): HeadTotal[] {
  const buckets = new Map<string, { out: number; count: number }>();
  for (const entry of entries) {
    if (entry.out <= 0 && entry.in <= 0) continue;
    const key = entry.head?.trim() || UNCATEGORISED;
    const bucket = buckets.get(key) ?? { out: 0, count: 0 };
    bucket.out = round2(bucket.out + entry.out);
    bucket.count += 1;
    buckets.set(key, bucket);
  }
  const total = sumMoney([...buckets.values()].map(b => b.out));
  return [...buckets.entries()]
    .map(([head, bucket]) => ({
      head,
      out: bucket.out,
      count: bucket.count,
      share: total > 0 ? bucket.out / total : 0,
    }))
    .sort((a, b) => b.out - a.out || a.head.localeCompare(b.head));
}

/** Money that left the box without a receipt on file. The whole point of the tab. */
export function needsReceipt(entries: CashEntry[]): CashEntry[] {
  return entries.filter(e => e.out > 0 && e.receipts.length === 0);
}

const HEAD_ALIASES: Record<string, Head> = {
  purchase: 'Purchase',
  purchases: 'Purchase',
  consumables: 'Purchase',
  consumbales: 'Purchase',
  conveyance: 'Conveyance',
  taxi: 'Conveyance',
  petrol: 'Conveyance',
  transport: 'Conveyance',
  repair: 'Repairs',
  repairs: 'Repairs',
  'repair maint': 'Repairs',
  'repairs maint': 'Repairs',
  maintenance: 'Repairs',
  general: 'General',
  'general exp': 'General',
  'general expense': 'General',
  'staff advance': 'Staff advance',
  advance: 'Staff advance',
  'eugene advance': 'Staff advance',
  'salary wages': 'Salary & wages',
  'salary payable': 'Salary & wages',
  'salary pay': 'Salary & wages',
  salary: 'Salary & wages',
  wages: 'Salary & wages',
  'temp staff': 'Temp staff',
  'temp  staff': 'Temp staff',
  'temp  stuff': 'Temp staff',
  event: 'Events',
  events: 'Events',
  'event exp': 'Events',
  marketing: 'Marketing',
  advertisement: 'Marketing',
  advertising: 'Marketing',
  printing: 'Printing',
  printin: 'Printing',
  suspense: 'Suspense',
  closing: 'Suspense',
};

/**
 * Heads the workbook wrote as a person's name. Joey, Kerwin and the rest were handed money and filed the receipts, so
 * they are recorded as who was paid, not as a category: inventing a category for them would hide that nobody
 * classified the spend.
 */
const PERSON_NAMES = new Set(['joey', 'kerwin', 'roani', 'heerminia', 'smucci', 'eugene']);

const tidy = (raw: string) => raw.trim().replace(/\s+/g, ' ').toLowerCase();

export function classifyHead(raw: string | null | undefined): { head: Head | null; paidTo: string | null } {
  if (!raw) return { head: null, paidTo: null };
  const key = tidy(raw);
  if (PERSON_NAMES.has(key)) return { head: null, paidTo: raw.trim() };
  const head = HEAD_ALIASES[key];
  return head ? { head, paidTo: null } : { head: null, paidTo: null };
}

export function normaliseHead(raw: string | null | undefined): Head | null {
  return classifyHead(raw).head;
}

export const money = (value: number | null | undefined) =>
  value === null || value === undefined ? '' : value.toFixed(2);

/** CSV for the accountant: amounts unformatted, so a spreadsheet cannot misread them. */
export function toCsv(entries: CashEntry[]): string {
  const quote = (value: string) => (/[",\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value);
  const rows = [
    ['Date', 'Purpose', 'Head', 'Paid to', 'Branch', 'Pay in', 'Pay out', 'Receipts', 'Balance', 'Note'],
    ...ledger(entries, null).map(row => [
      row.date,
      row.purpose,
      row.head ?? '',
      row.paidTo ?? '',
      row.branch ?? '',
      money(row.in),
      money(row.out),
      String(row.receipts.length),
      '',
      row.note ?? '',
    ]),
  ];
  return rows.map(cells => cells.map(quote).join(',')).join('\n');
}
