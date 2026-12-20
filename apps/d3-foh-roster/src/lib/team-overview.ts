import { absenceOn, addDays, dow, hoursForCode, isWeekend, monthCap, Rota } from './rota';
import type { RosterData, Staff } from './types';

/**
 * The team-overview numbers. Everything here is derived from records the app already stores, and
 * every derived figure reports its coverage: with a half-filled staff table a confident-looking
 * "3.3 years average" is worse than no number at all.
 *
 * Nothing in this file fabricates: where the data cannot answer (no leaver dates, no birth dates)
 * the function returns null or an empty list and the page says so.
 */

const ymd = (iso: string) => (iso ?? '').slice(0, 10);
const yOf = (iso: string) => Number(ymd(iso).slice(0, 4));
const dayMs = (iso: string) => Date.parse(`${ymd(iso)}T00:00:00Z`);
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const DAY = 86400000;

function occurrenceIn(year: number, m: string, d: string): string {
  // 29 February has to land somewhere in a common year, or the anniversary vanishes for three years.
  return m === '02' && d === '29' && !isLeap(year) ? `${year}-02-28` : `${year}-${m}-${d}`;
}

/** The next time this month/day falls on or after `today`. */
export function nextOccurrence(iso: string, today: string): string {
  if (!ymd(iso)) return '';
  const m = ymd(iso).slice(5, 7);
  const d = ymd(iso).slice(8, 10);
  const y = yOf(today);
  const first = occurrenceIn(y, m, d);
  return first >= ymd(today) ? first : occurrenceIn(y + 1, m, d);
}

export function daysUntil(iso: string, today: string): number {
  if (!iso) return Number.NaN;
  return Math.round((dayMs(iso) - dayMs(today)) / DAY);
}

export function headcount(staff: Staff[]) {
  return { employees: staff.length, active: staff.filter(s => !s.leftOn).length };
}

export function newHiresYtd(staff: Staff[], today: string): Staff[] {
  return staff.filter(s => s.hireDate && yOf(s.hireDate) === yOf(today));
}

export function leaversYtd(staff: Staff[], today: string): Staff[] {
  return staff.filter(s => s.leftOn && yOf(s.leftOn) === yOf(today));
}

/**
 * Leavers this year over everyone who was on the books during it.
 * Returns null when nobody has a leaver date — that is "not measured", not 0%.
 */
export function turnover(staff: Staff[], today: string): number | null {
  if (!staff.some(s => s.leftOn)) return null;
  const left = leaversYtd(staff, today).length;
  const active = staff.filter(s => !s.leftOn).length;
  const base = active + left;
  return base > 0 ? (left / base) * 100 : null;
}

/** Who is not available today, by reason. A block on the staff record outranks the painted cell. */
export function offToday(data: RosterData, today: string) {
  const rota = new Rota(data);
  const byKind: Record<string, number> = {};
  let total = 0;
  for (const s of data.staff) {
    if (s.leftOn && s.leftOn <= today) continue;
    const kind = absenceOn(s, today) || rota.kind(rota.get(s.id, today));
    if (!kind || kind === 'Working') continue;
    total += 1;
    byKind[kind] = (byKind[kind] ?? 0) + 1;
  }
  return { total, byKind };
}

export function pendingCounts(data: RosterData) {
  return {
    leave: data.leaveRequests.filter(r => r.status === 'Pending').length,
    swaps: data.swaps.filter(s => s.status === 'Pending').length,
  };
}

export function avgTenure(staff: Staff[], today: string) {
  const active = staff.filter(s => !s.leftOn);
  const dated = active.filter(s => s.hireDate);
  if (dated.length === 0) return { years: null as number | null, coverage: 0, total: active.length };
  const years = dated.reduce((a, s) => a + (dayMs(today) - dayMs(s.hireDate)) / (DAY * 365.25), 0) / dated.length;
  return { years, coverage: dated.length, total: active.length };
}

export type Upcoming = { name: string; date: string; inDays: number; years: number };

export function upcomingBirthdays(staff: Staff[], today: string, window = 30) {
  return staff
    .filter(s => s.dateOfBirth && !s.leftOn)
    .map(s => {
      const date = nextOccurrence(s.dateOfBirth, today);
      return { name: s.name, date, inDays: daysUntil(date, today), years: yOf(date) - yOf(s.dateOfBirth) };
    })
    .filter(x => x.inDays >= 0 && x.inDays <= window)
    .sort((a, b) => a.inDays - b.inDays);
}

/** Work anniversaries coming up; the first year counts as an anniversary on the day it is reached. */
export function anniversaries(staff: Staff[], today: string, window = 30): Upcoming[] {
  return staff
    .filter(s => s.hireDate && !s.leftOn)
    .map(s => {
      const date = nextOccurrence(s.hireDate, today);
      return { name: s.name, date, inDays: daysUntil(date, today), years: yOf(date) - yOf(s.hireDate) };
    })
    .filter(x => x.inDays >= 0 && x.inDays <= window && x.years >= 1)
    .sort((a, b) => a.inDays - b.inDays);
}

/**
 * Days taken this year, by type. Approved leave requests carry their own day count (already net of
 * public holidays); sickness comes from the episode rows, which are one per month.
 */
export function daysOffByType(data: RosterData, today: string) {
  const year = yOf(today);
  const byType = new Map<string, number>();
  for (const r of data.leaveRequests) {
    if (r.status !== 'Approved') continue;
    const touchesYear = yOf(r.fromDate) === year || yOf(r.toDate) === year;
    if (!touchesYear) continue;
    byType.set(r.leaveType, (byType.get(r.leaveType) ?? 0) + (r.totalDays || 0));
  }
  const sick = data.sick
    .filter(e => yOf(e.fromDate) === year || yOf(e.toDate) === year)
    .reduce((a, e) => a + (e.totalDays || 0), 0);
  if (sick > 0) byType.set('Sick', sick);
  return [...byType.entries()]
    .map(([type, days]) => ({ type, days }))
    .filter(x => x.days > 0)
    .sort((a, b) => b.days - a.days);
}

export function headcountByDepartment(data: RosterData, today: string) {
  const counts = new Map<string, number>();
  for (const s of data.staff) {
    if (s.leftOn && s.leftOn <= today) continue;
    const dept = s.department || 'Unassigned';
    counts.set(dept, (counts.get(dept) ?? 0) + 1);
  }
  return [...counts.entries()].map(([department, people]) => ({ department, people })).sort((a, b) => b.people - a.people);
}

export type Overview = ReturnType<typeof overview>;

export function overview(
  data: RosterData,
  today: string,
  opts: { birthdays: boolean; window?: number; periodDays?: number },
) {
  const window = opts.window ?? 30;
  const periodDays = opts.periodDays ?? 30;
  const from = addDays(today, -(periodDays - 1));
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(periodDays - 1));
  const kpis = periodKpis(data, from, today);
  // Coverage is the one number that must look forward: the past is history, the built roster is what a
  // manager can still fix.
  const upcoming = periodKpis(data, addDays(today, 1), addDays(today, periodDays));
  const previous = periodKpis(data, prevFrom, prevTo);
  const staff = data.staff;
  return {
    today,
    window,
    headcount: headcount(staff),
    newHires: newHiresYtd(staff, today).length,
    leavers: leaversYtd(staff, today).length,
    turnover: turnover(staff, today),
    off: offToday(data, today),
    pending: pendingCounts(data),
    tenure: avgTenure(staff, today),
    departments: headcountByDepartment(data, today),
    birthdays: opts.birthdays ? upcomingBirthdays(staff, today, window) : [],
    canSeeBirthdays: opts.birthdays,
    anniversaries: anniversaries(staff, today, window),
    daysOff: daysOffByType(data, today),
    kpis,
    upcoming,
    deltas: withDeltas(kpis, previous),
    previous,
    period: { days: periodDays, from, to: today },
    minRestHours: data.settings.minRestHours,
    coverage: {
      staff: staff.length,
      hireDates: staff.filter(s => s.hireDate).length,
      birthDates: staff.filter(s => s.dateOfBirth).length,
      leaverDates: staff.filter(s => s.leftOn).length,
      emails: staff.filter(s => s.email).length,
      rates: staff.filter(s => s.hourlyRate !== null).length,
      emergency: staff.filter(s => s.emergencyContact).length,
    },
  };
}

/** Inclusive list of ISO dates between two days. */
export function rangeDays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export type PeriodKpis = {
  days: number;
  scheduledHours: number;
  capacityHours: number;
  utilisation: number;
  coverMet: number;
  coverShort: number;
  coverCompliance: number;
  /** Days with at least one rostered cell. A day with no roster is not a day under target. */
  rosteredDays: number;
  unrosteredDays: number;
  sickDays: number;
  unauthorisedDays: number;
  leaveDays: number;
  leaveRate: number;
  absenceRate: number;
  restBreaches: number;
  hoursPerPerson: number;
  shortDays: string[];
};

/**
 * The management numbers for a period, computed from the roster itself. Hours are what the app knows;
 * there is no revenue in it, so there is no labour-cost percentage here and none is faked.
 */
/** The most common working-shift length, which is this venue's standard day. */
function standardDayHours(rota: Rota, fallback: number): number {
  const counts = new Map<number, number>();
  for (const c of rota.codes.values()) {
    if (!c.isWorkingShift) continue;
    const h = hoursForCode(c);
    if (h > 0) counts.set(h, (counts.get(h) ?? 0) + 1);
  }
  let best = 0;
  let bestCount = 0;
  for (const [hours, n] of counts) {
    if (n > bestCount) {
      best = hours;
      bestCount = n;
    }
  }
  return best || fallback;
}

export function periodKpis(data: RosterData, from: string, to: string): PeriodKpis {
  const days = rangeDays(from, to);
  const sliced: RosterData = { ...data, entries: data.entries.filter(e => e.date >= from && e.date <= to) };
  const rota = new Rota(sliced);
  // The standard day is the shift the venue actually runs, break included. Pricing capacity at the old
  // settings value made utilisation read over 100% the moment hours started counting the break.
  const standardDay = standardDayHours(rota, data.settings.phPaidHours || 10);

  let scheduledHours = 0;
  for (const s of data.staff) {
    if (s.leftOn && s.leftOn <= to) continue;
    for (const d of days) if (rota.works(s.id, d)) scheduledHours += rota.paid(rota.effectiveCode(s.id, d));
  }
  const active = data.staff.filter(s => !s.leftOn || s.leftOn > to);
  // Holidays come off capacity the same way they come off a monthly cap; without this, a month with two
  // weekday holidays looked like the venue was under-using its people by ~40 hours per five-day person.
  const holidayDates = data.holidays.map(h => h.date);
  const capacityDays = active.reduce((a, s) => a + monthCap(days, holidayDates, s.weeklyCapDays), 0);
  const capacityHours = capacityDays * standardDay;

  let coverMet = 0;
  let rosteredDays = 0;
  const shortDays: string[] = [];
  for (const d of days) {
    // A day the roster does not cover at all is missing data, not a shortfall. Counting it as short
    // would accuse the venue of understaffing October when nobody had entered October yet.
    const rostered = sliced.entries.some(e => e.date === d);
    const target = isWeekend(d) ? (data.settings.cover?.Total?.weekend ?? 0) : (data.settings.cover?.Total?.weekday ?? 0);
    if (!rostered || !target) continue;
    rosteredDays += 1;
    const on = rota.day(d).onDuty;
    if (on >= target) coverMet += 1;
    else shortDays.push(d);
  }

  // Sickness is a log, not only a painted cell: an episode that was never written to the grid still
  // costs days, and a multi-month episode is several rows that must count once.
  // A day off sick only costs a day if the person was due in. Sick on a rest day is not absence, and
  // counting it made the rate depend on which days the illness happened to cover.
  const wasScheduled = (s: (typeof data.staff)[number], d: string) => {
    const pattern = s.patternA?.[dow(d)];
    if (pattern) return rota.isWork(pattern);
    return !isWeekend(d);
  };
  const loggedSick = new Map<string, Set<string>>();
  for (const e of data.sick) {
    const person = data.staff.find(x => x.id === e.staffId);
    if (!person) continue;
    const overlapFrom = e.fromDate > from ? e.fromDate : from;
    const overlapTo = e.toDate < to ? e.toDate : to;
    if (overlapFrom > overlapTo) continue;
    const set = loggedSick.get(e.staffId) ?? new Set<string>();
    for (const d of rangeDays(overlapFrom, overlapTo)) if (wasScheduled(person, d)) set.add(d);
    loggedSick.set(e.staffId, set);
  }
  let sickDays = 0;
  for (const set of loggedSick.values()) sickDays += set.size;

  let leaveDays = 0;
  let unauthorisedDays = 0;
  let workedDays = 0;
  let restBreaches = 0;
  for (const s of data.staff) {
    for (const d of days) {
      const kind = rota.effectiveKind(s.id, d);
      if (!kind) continue;
      if (kind === 'Sick') {
        // Painted sick that no episode explains still counts once - but only on a day they were due in.
        if (wasScheduled(s, d) && !loggedSick.get(s.id)?.has(d)) sickDays += 1;
        continue;
      }
      if (kind === 'Absent') {
        // Unauthorised absence: nobody turned up and nothing was agreed. The only kind the app records
        // as a disciplinary fact rather than an entitlement.
        if (wasScheduled(s, d)) unauthorisedDays += 1;
        continue;
      }
      if (kind === 'Vacation' || kind === 'Maternity' || kind === 'Parental' || kind === 'Bereavement') {
        leaveDays += 1;
        continue;
      }
      if (kind !== 'Working') continue;
      workedDays += 1;
      const rest = rota.restGap(s.id, d);
      if (rest !== null && rest < data.settings.minRestHours) restBreaches += 1;
    }
  }

  // The denominator is every day somebody was due in, however it turned out: worked, sick, unauthorised
  // or booked off. Planned leave is reported separately - a holiday is not absenteeism.
  const expected = workedDays + sickDays + unauthorisedDays + leaveDays;
  return {
    days: days.length,
    scheduledHours: Math.round(scheduledHours),
    capacityHours: Math.round(capacityHours),
    utilisation: capacityHours > 0 ? (scheduledHours / capacityHours) * 100 : 0,
    coverMet,
    coverShort: shortDays.length,
    coverCompliance: rosteredDays > 0 ? (coverMet / rosteredDays) * 100 : 0,
    rosteredDays,
    unrosteredDays: days.length - rosteredDays,
    sickDays,
    leaveDays,
    unauthorisedDays,
    leaveRate: expected > 0 ? (leaveDays / expected) * 100 : 0,
    absenceRate: expected > 0 ? ((sickDays + unauthorisedDays) / expected) * 100 : 0,
    restBreaches,
    hoursPerPerson: active.length ? scheduledHours / active.length : 0,
    shortDays,
  };
}

export type Deltas = {
  utilisation: number | null;
  coverCompliance: number | null;
  absenceRate: number | null;
  scheduledHours: number | null;
  restBreaches: number | null;
};

/** Current period against the one immediately before it, so a tile can say "up 6 points". */
export function withDeltas(current: PeriodKpis, previous: PeriodKpis | null): Deltas {
  // No roster in the previous period leaves nothing to compare against; a zero would read as an
  // improvement of a hundred percent.
  if (!previous || previous.rosteredDays === 0)
    return { utilisation: null, coverCompliance: null, absenceRate: null, scheduledHours: null, restBreaches: null };
  return {
    utilisation: current.utilisation - previous.utilisation,
    coverCompliance: current.coverCompliance - previous.coverCompliance,
    absenceRate: current.absenceRate - previous.absenceRate,
    scheduledHours: current.scheduledHours - previous.scheduledHours,
    restBreaches: current.restBreaches - previous.restBreaches,
  };
}
