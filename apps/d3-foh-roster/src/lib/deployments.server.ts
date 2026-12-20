import { createTableClient } from 'zitejs/runtime';
import { loadStaff } from './data.server';
import { stationOf } from './stations';
import type { Holder } from './deployments';

export type Deployment = Holder & { id: string; staffName: string };

/**
 * Station Deployments, read and written through a client built here by name.
 *
 * .zite/db.ts is generated from a schema mirror that only refreshes with ZITE_DB_TOKEN, which this sandbox does
 * not carry, so the typed accessor for this one table does not exist yet. createTableClient is the same factory
 * the generated file uses; when the mirror regenerates, this becomes a typed client with identical behaviour.
 */
type Row = { id: string; station?: string; date?: string; staff?: string | string[]; note?: string };

const table = () => createTableClient<Row, Omit<Row, 'id'>>('StationDeployments');

/** The people holding stations on a date, with names resolved; rows pointing at a deleted person are dropped. */
export async function loadDeployments(date: string): Promise<Deployment[]> {
  const { records } = await table().findAll({ filters: { date }, limit: 500 });
  const staff = await loadStaff();
  const names = new Map(staff.map(s => [s.id, s.name]));
  const rows: Deployment[] = [];
  for (const record of records) {
    const staffId = Array.isArray(record.staff) ? (record.staff[0] ?? '') : (record.staff ?? '');
    const staffName = names.get(staffId);
    // A station that is no longer on the list, or a holder who has left: drop the row rather than draw it wrong.
    const station = stationOf(record.station ?? '');
    if (!staffName || !station) continue;
    rows.push({ id: record.id, station, staffId, staffName, note: record.note ?? '' });
  }
  return rows;
}

/** Replaces the date's holders wholesale: the board always shows exactly what was last saved. */
export async function replaceDeployments(date: string, rows: Holder[]): Promise<number> {
  const existing = await table().findAll({ filters: { date }, limit: 500 });
  for (const record of existing.records) await table().delete({ id: record.id });
  for (const row of rows) {
    await table().create({ record: { station: row.station, date, staff: row.staffId, note: row.note ?? '' } });
  }
  return rows.length;
}
