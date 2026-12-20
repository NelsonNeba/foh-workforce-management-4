import { createTableClient } from 'zitejs/runtime';
import type { CashEntry, Receipt } from './petty-cash';

/**
 * Petty Cash and its monthly opening balances, read and written through clients built here by name.
 *
 * .zite/db.ts is generated from a schema mirror that only refreshes with ZITE_DB_TOKEN, which this sandbox does not
 * carry, so the typed accessors for these two tables do not exist yet. createTableClient is the same factory the
 * generated file uses; when the mirror regenerates this becomes a typed client with identical behaviour.
 */
type CashRow = {
  id: string;
  date?: string;
  purpose?: string;
  branch?: string;
  head?: string;
  paidTo?: string;
  payIn?: number;
  payOut?: number;
  receipts?: unknown;
  note?: string;
  created?: string;
};

type OpeningRow = { id: string; month?: string; opening?: number; note?: string; locked?: boolean };

// The table id, not the name: createTableClient resolves names through the generated schema map, and a table created
// through the MCP tools is not in it yet. Ids work either way.
const CASH = 'tpz2RX2ufuR';
const OPENING = 't5CVVxZzCJg';

const table = () => createTableClient<CashRow, Omit<CashRow, 'id'>>(CASH);
const openingTable = () => createTableClient<OpeningRow, Omit<OpeningRow, 'id'>>(OPENING);

const day = (value: unknown) => String(value ?? '').slice(0, 10);

/** Stored receipts come back as ZiteAttachment[]; keep only what the page needs and survive a bad shape. */
function receiptList(value: unknown): Receipt[] {
  if (!Array.isArray(value)) return [];
  const out: Receipt[] = [];
  for (const item of value) {
    if (typeof item === 'string') {
      out.push({ url: item, filename: '' });
    } else if (item && typeof item === 'object') {
      const row = item as Record<string, unknown>;
      const url = typeof row.url === 'string' ? row.url : '';
      if (!url) continue;
      const filename = String(row.filename ?? row.originalName ?? row.name ?? '');
      out.push({ url, filename });
    }
  }
  return out;
}

function toEntry(record: CashRow): CashEntry {
  return {
    id: record.id,
    date: day(record.date),
    purpose: String(record.purpose ?? ''),
    branch: record.branch ? String(record.branch) : null,
    head: record.head ? String(record.head) : null,
    paidTo: record.paidTo ? String(record.paidTo) : null,
    in: Number(record.payIn ?? 0) || 0,
    out: Number(record.payOut ?? 0) || 0,
    receipts: receiptList(record.receipts),
    note: record.note ? String(record.note) : null,
    createdAt: record.created ? String(record.created) : null,
  };
}

export async function loadCash(from: string, to: string): Promise<CashEntry[]> {
  const { records } = await table().findAll({ limit: 2000 });
  return records
    .map(toEntry)
    .filter(entry => entry.date && entry.date >= from && entry.date <= to);
}

export type CashInput = {
  date: string;
  purpose: string;
  branch: string | null;
  head: string | null;
  paidTo: string | null;
  in: number;
  out: number;
  note: string | null;
};

export async function createCash(input: CashInput): Promise<string> {
  const created = await table().create({
    record: {
      date: input.date,
      purpose: input.purpose,
      branch: input.branch ?? undefined,
      head: input.head ?? undefined,
      paidTo: input.paidTo ?? undefined,
      payIn: input.in > 0 ? input.in : undefined,
      payOut: input.out > 0 ? input.out : undefined,
      note: input.note ?? undefined,
    },
  });
  return String((created as { id?: string }).id ?? '');
}

export async function updateCash(id: string, input: CashInput): Promise<void> {
  await table().update({
    id,
    record: {
      date: input.date,
      purpose: input.purpose,
      branch: input.branch ?? undefined,
      head: input.head ?? undefined,
      paidTo: input.paidTo ?? undefined,
      payIn: input.in > 0 ? input.in : undefined,
      payOut: input.out > 0 ? input.out : undefined,
      note: input.note ?? undefined,
    },
  });
}

export async function deleteCash(id: string): Promise<void> {
  await table().delete({ id });
}

/**
 * A write replaces an attachments field's whole list, so the current files are read back and the new one appended.
 * Reading first is what keeps the earlier receipts attached.
 */
export async function appendReceipt(id: string, receipt: Receipt): Promise<Receipt[]> {
  const record = await table().findOne({ id });
  if (!record) throw new Error('That entry no longer exists.');
  const existing = receiptList((record as CashRow).receipts);
  const next = [...existing, { url: receipt.url, filename: receipt.filename }];
  await table().update({ id, record: { receipts: next } });
  return next;
}

export async function dropReceipt(id: string, url: string): Promise<Receipt[]> {
  const record = await table().findOne({ id });
  if (!record) throw new Error('That entry no longer exists.');
  const next = receiptList((record as CashRow).receipts).filter(receipt => receipt.url !== url);
  await table().update({ id, record: { receipts: next } });
  return next;
}

/** The opening balance for a month, or null when nobody has set it — never a zero standing in for unknown. */
export async function loadOpening(ym: string): Promise<{
  id: string | null;
  amount: number | null;
  note: string | null;
  locked: boolean;
}> {
  const { records } = await openingTable().findAll({ limit: 200 });
  const match = records.find(row => day(row.month).slice(0, 7) === ym);
  if (!match) return { id: null, amount: null, note: null, locked: false };
  return {
    id: match.id,
    amount: match.opening === undefined || match.opening === null ? null : Number(match.opening),
    note: match.note ? String(match.note) : null,
    locked: !!match.locked,
  };
}

/** Which month a row belongs to, so a write can be refused when that month is locked. */
export async function monthOfEntry(id: string): Promise<string | null> {
  const record = await table().findOne({ id });
  if (!record) return null;
  const date = day((record as CashRow).date);
  return date ? date.slice(0, 7) : null;
}

/** Locking is stored as a row on the opening table, created if that month has none yet. */
export async function setLock(ym: string, locked: boolean): Promise<void> {
  const existing = await loadOpening(ym);
  if (existing.id) {
    await openingTable().update({ id: existing.id, record: { locked } });
    return;
  }
  await openingTable().create({ record: { month: ym + '-01', locked } });
}

export async function saveOpening(ym: string, amount: number | null): Promise<void> {
  const existing = await loadOpening(ym);
  if (existing.id) {
    await openingTable().update({ id: existing.id, record: { opening: amount ?? undefined } });
    return;
  }
  if (amount === null) return;
  await openingTable().create({ record: { month: ym + '-01', opening: amount } });
}
