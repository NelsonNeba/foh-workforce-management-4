/**
 * The last copy of the schedule month, kept in the browser.
 *
 * A reload always starts with an empty query cache, and the backend's first call after an idle gap has been
 * measured at up to 2.1 s. So the page paints this instead of a skeleton, and the fresh copy replaces it a
 * moment later. It is a cache: nothing here is authoritative, and a parse failure is treated as no cache.
 */
const PREFIX = 'd3-schedule:v1:';
const KEEP = 3;

const keyFor = (from: string, to: string) => `${PREFIX}${from}|${to}`;

export type CachedSchedule<T> = { payload: T; savedAt: number };

export function readScheduleCache<T>(from: string, to: string): CachedSchedule<T> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(keyFor(from, to));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedSchedule<T>;
    if (!parsed?.payload || typeof parsed.savedAt !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeScheduleCache<T>(from: string, to: string, payload: T) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(keyFor(from, to), JSON.stringify({ payload, savedAt: Date.now() }));
    // Keep the last few months only; the keys carry ISO dates, so sorting is chronological.
    const keys = Object.keys(window.localStorage)
      .filter(k => k.startsWith(PREFIX))
      .sort();
    for (const stale of keys.slice(0, Math.max(0, keys.length - KEEP))) window.localStorage.removeItem(stale);
  } catch {
    /* private mode or a full quota: the page still works, it just will not paint instantly next time */
  }
}
