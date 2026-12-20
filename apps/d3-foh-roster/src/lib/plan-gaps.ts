/**
 * Reads a stretch of days and says where the rota has holes. One helper so the "build next week" notice
 * cannot drift from what it claims: it reports the FIRST blank day and how many there are, and treats an
 * entirely unbuilt stretch as a gap rather than as nothing to say — which is what the old inline version did.
 */
export type DayPlan = { date: string; onDuty: number };
export type Gap = { first: string | null; blank: string[]; allBlank: boolean };

export function planGap(days: DayPlan[]): Gap {
  const blank = days.filter(d => d.onDuty <= 0).map(d => d.date);
  return { first: blank[0] ?? null, blank, allBlank: days.length > 0 && blank.length === days.length };
}

/** The next `length` days from a date, inclusive: the horizon the notice looks at. */
export function horizon(from: string, length: number, addDays: (iso: string, n: number) => string): string[] {
  return Array.from({ length }, (_, i) => addDays(from, i));
}
