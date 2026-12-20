import { Rota } from './rota';
import type { Staff } from './types';

export type ShiftGroup = 'Opening' | 'Mid' | 'Closing' | 'Other' | 'Non-working';
export type ShiftChoice = {
  code: string;
  label: string;
  group: ShiftGroup;
  hours: number;
  notes: string[];
};

export const SHIFT_GROUP_ORDER: ShiftGroup[] = ['Opening', 'Mid', 'Closing', 'Other', 'Non-working'];

/**
 * The picker prints a short code: a clock range as "07-18" (the column is ~120px and the section heading
 * already says the time of day), and the long status words abbreviated, because "Bereavement" next to
 * "07-18" reads as a different kind of thing when the two do the same job. The full code stays in the
 * tooltip and the accessible name, so nothing is lost.
 */
const STATUS_SHORT: Record<string, string> = {
  'pending off': 'Pend. OFF',
  vacation: 'Vac.',
  maternity: 'Mat.',
  bereavement: 'Bereav.',
};

export const shortCode = (code: string) => {
  if (!code) return code;
  if (code.includes(':')) return code.replace(/:00/g, '');
  return STATUS_SHORT[code.trim().toLowerCase()] ?? code;
};

/** Where a shift sits in the day, read from its own hours — never from its label. */
export function groupOfTimes(t: { start: number; end: number } | null): ShiftGroup {
  if (!t) return 'Other';
  if (t.end >= 22 * 60) return 'Closing';
  if (t.start < 10 * 60) return 'Opening';
  return 'Mid';
}

/**
 * Every choice the picker shows, with the cost of taking it already worked out. The panel never
 * asks the manager to imagine what a shift does to rest, runs, cap or skills — it says so first.
 */
export function shiftChoices(rota: Rota, staff: Staff, date: string): ShiftChoice[] {
  return rota.data.codes.map(c => {
    const t = rota.times(c.code);
    return {
      code: c.code,
      label: c.label || c.code,
      group: c.isWorkingShift ? groupOfTimes(t) : 'Non-working',
      hours: c.isWorkingShift ? rota.paid(c.code) : 0,
      notes: rota.previewIssues(staff, date, c.code),
    };
  });
}

/** Groups in display order, dropping the ones with nothing in them. */
export function groupedChoices(choices: ShiftChoice[]) {
  return SHIFT_GROUP_ORDER.map(group => ({ group, items: choices.filter(c => c.group === group) })).filter(
    g => g.items.length > 0,
  );
}
