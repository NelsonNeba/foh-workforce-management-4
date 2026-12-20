import { Rota, addDays, dow, isWeekend, mondayOf } from './rota';
import { assignmentFor } from './leave-plan';
import type { RosterData } from './types';

export type RotaWarning = {
  date: string;
  staffName: string;
  kind: 'rest' | 'cap' | 'run' | 'cover' | 'plan' | 'unknown-code';
  message: string;
};

/**
 * Every rule the app knows, applied to a set of cell writes — whether they came from a grid edit, a
 * leave approval or a swap. Returns warnings, never blocks: a manager fixing a rota at 6am must not
 * fight a dialog, but the app should say out loud what the change costs.
 *
 * Pure: takes the roster state and the intended changes, so the caller can run it before or after a
 * write and the tests can run it with no database.
 */
export function collectWarnings(
  data: RosterData,
  changes: { staffId: string; date: string; code: string }[],
): RotaWarning[] {
  if (changes.length === 0) return [];
  const rota = new Rota(data);
  for (const c of changes) rota.set(c.staffId, c.date, c.code);

  const out: RotaWarning[] = [];
  const seen = new Set<string>();
  const push = (w: RotaWarning) => {
    const key = `${w.kind}|${w.date}|${w.staffName}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(w);
  };

  for (const c of changes) {
    const person = data.staff.find(s => s.id === c.staffId);
    if (!person) continue;
    const kind = rota.kind(c.code);
    if (kind !== 'Working') {
      // Leave outside the person's assigned months is worth saying, even on a grid edit.
      if (kind === 'Vacation') {
        const ym = c.date.slice(0, 7);
        if (!assignmentFor(data.leavePlan, c.staffId, ym)) {
          push({
            date: c.date,
            staffName: person.name,
            kind: 'plan',
            message: `${person.name} has no assigned leave month for ${ym}`,
          });
        }
      }
      continue;
    }
    const rest = rota.restGap(c.staffId, c.date);
    if (rest !== null && rest < data.settings.minRestHours) {
      push({
        date: c.date,
        staffName: person.name,
        kind: 'rest',
        message: `${person.name} has ${rest}h rest before this shift (needs ${data.settings.minRestHours}h)`,
      });
    }
    const run = rota.runLength(c.staffId, c.date);
    if (run > data.settings.maxConsecutiveDays) {
      push({
        date: c.date,
        staffName: person.name,
        kind: 'run',
        message: `${person.name} is on day ${run} in a row (limit ${data.settings.maxConsecutiveDays})`,
      });
    }
    const week = rota.weekTotal(c.staffId, mondayOf(c.date));
    if (week > person.weeklyCapDays) {
      push({
        date: c.date,
        staffName: person.name,
        kind: 'cap',
        message: `${person.name} is on ${week} days that week (cap ${person.weeklyCapDays})`,
      });
    }
  }

  // Cover, once per group per day: the same shortfall repeated down a column is one problem.
  const dates = [...new Set(changes.map(c => c.date))].sort();
  const groups = Object.keys(data.settings.cover ?? {}).filter(g => g !== 'Total');
  for (const date of dates) {
    const weekend = isWeekend(date);
    // works() respects a staff-record block, so someone on maternity is not counted as cover.
    const working = data.staff.filter(s => s.active && rota.works(s.id, date));
    for (const group of [...groups, 'Total']) {
      const target = data.settings.cover?.[group]?.[weekend ? 'weekend' : 'weekday'] ?? 0;
      if (!target) continue;
      // Cover targets are per DEPARTMENT (Floor, Coffee, Bar), not per
      // filter group - the settings keys are the department names.
      const count = group === 'Total' ? working.length : working.filter(s => s.department === group).length;
      if (count < target) {
        push({
          date,
          staffName: group === 'Total' ? 'Whole floor' : group,
          kind: 'cover',
          message: `${group} has ${count} on ${date.slice(5)} ${dow(date) >= 0 ? '' : ''}(needs ${target})`.replace(
            '  ',
            ' ',
          ),
        });
      }
    }
  }

  return out.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
}

/** Days that are holidays are not spent from an allowance — used by the leave request and approval. */
export function holidaySet(dates: { date: string }[]): Set<string> {
  return new Set(dates.map(h => h.date));
}

export function chargedDays(from: string, to: string, holidays: Set<string>): { total: number; hol: number } {
  let total = 0;
  let hol = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    total += 1;
    if (holidays.has(d)) hol += 1;
  }
  return { total, hol };
}
