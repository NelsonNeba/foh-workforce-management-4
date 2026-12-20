import { addDays } from './rota';

/**
 * Federal Decree-Law No. 33 of 2021, Article 31: sick leave is at most 90 continuous or intermittent days
 * per year - the first 15 on full pay, the next 30 on half pay, the rest unpaid. Paid entitlement starts
 * after probation, and the worker must notify the employer within three days.
 *
 * This module models the TIER ONLY. No wages, no rates: the app says where a day sits in the entitlement and
 * leaves the arithmetic to whoever pays.
 */
export const SICK_DAYS_FULL = 15;
export const SICK_DAYS_HALF = 30;
export const SICK_DAYS_MAX = 90;

export type SickTier = 'Full pay' | 'Half pay' | 'Unpaid' | 'Over 90 days';

/** Where the nth sick day of a leave year falls. 1-15 full, 16-45 half, 46-90 unpaid. */
export function sickTierForDay(n: number): SickTier {
  if (n <= SICK_DAYS_FULL) return 'Full pay';
  if (n <= SICK_DAYS_FULL + SICK_DAYS_HALF) return 'Half pay';
  if (n <= SICK_DAYS_MAX) return 'Unpaid';
  return 'Over 90 days';
}

/**
 * Sick days used in a leave year, counted from the episode log itself.
 *
 * Episodes are stored one row per calendar month, so summing totalDays would double count a long absence
 * that spans a month end; this counts each DATE once. Painted cells are deliberately not used: the log is
 * the record, exactly as it is for the Absence Log's stat tiles.
 */
export function sickDaysUsed(
  episodes: readonly { staffId: string; fromDate: string; toDate: string }[],
  staffId: string,
  year: string,
): number {
  const seen = new Set<string>();
  for (const e of episodes) {
    if (e.staffId !== staffId || e.fromDate > e.toDate) continue;
    for (let d = e.fromDate; d <= e.toDate; d = addDays(d, 1)) if (d.startsWith(year)) seen.add(d);
  }
  return seen.size;
}

/** Days in the leave year strictly before `date` - i.e. what the day after them would be numbered. */
export function sickDaysBefore(
  episodes: readonly { staffId: string; fromDate: string; toDate: string }[],
  staffId: string,
  date: string,
): number {
  const seen = new Set<string>();
  const year = date.slice(0, 4);
  for (const e of episodes) {
    if (e.staffId !== staffId || e.fromDate > e.toDate) continue;
    for (let d = e.fromDate; d <= e.toDate && d < date; d = addDays(d, 1)) if (d.startsWith(year)) seen.add(d);
  }
  return seen.size;
}

/** True when a date is inside the six months after hire, when Article 31(2) withholds paid sick leave. */
export function withinProbation(hireDate: string, date: string): boolean {
  if (!hireDate) return false;
  const end = new Date(`${hireDate.slice(0, 10)}T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 6);
  const endIso = end.toISOString().slice(0, 10);
  return date >= hireDate.slice(0, 10) && date <= endIso;
}

/**
 * Spells: how many separate absences, not how many days. Two colds cost more trust than one long one, so the
 * Absence Log reports spells beside days - and Bradform, spells^2 x days, is the standard way to weight them.
 * A multi-month episode is several rows with one episode key, so spells dedupe on the key.
 */
export function sickSpells(
  episodes: readonly { staffId: string; fromDate: string; toDate: string; episodeKey?: string }[],
  staffId: string,
  year: string,
): number {
  const seen = new Set<string>();
  for (const e of episodes) {
    if (e.staffId !== staffId || e.fromDate > e.toDate) continue;
    if (!e.toDate.startsWith(year) && !e.fromDate.startsWith(year)) continue;
    seen.add(e.episodeKey || `${e.staffId}|${e.fromDate}`);
  }
  return seen.size;
}

/** Bradford factor: spells squared times days. The score a manager acts on. */
export function bradford(spells: number, days: number): number {
  return spells * spells * days;
}
