import type {
  CodeKind,
  DeptGroupFilter,
  Entry,
  GroupFilter,
  Holiday,
  LieuRow,
  RosterData,
  Settings,
  ShiftCode,
  Staff,
} from './types';

// ---------- dates (ISO yyyy-mm-dd, UTC-safe) ----------
export const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const toIso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toIso(d);
};
export const dow = (iso: string) => toDate(iso).getUTCDay(); // 0 Sun
export const isWeekend = (iso: string) => [0, 6].includes(dow(iso));
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const mondayOf = (iso: string) => addDays(iso, -((dow(iso) + 6) % 7));
export const monthStart = (ym: string) => `${ym}-01`;
export const monthEnd = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return toIso(new Date(Date.UTC(y, m, 0)));
};
export const monthDays = (ym: string) => rangeDays(monthStart(ym), monthEnd(ym));
export const rangeDays = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};
export const ymOf = (iso: string) => iso.slice(0, 7);
export const shiftYm = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number);
  return toIso(new Date(Date.UTC(y, m - 1 + n, 1))).slice(0, 7);
};
export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
export const shortDate = (iso: string) =>
  `${DOW[dow(iso)]} ${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3)}`;
/** Venue offset, set once per browser from getMe so client and server agree on "today". */
let venueOffset = 4;
export const setVenueOffset = (hours: number) => {
  if (Number.isFinite(hours)) venueOffset = hours;
};
export const todayIso = (utcOffsetHours = venueOffset) => {
  // Venue-local "today". The offset comes from Roster Settings (utcOffset, Dubai = 4),
  // so moving the venue does not silently shift every date boundary by a day.
  return toIso(new Date(Date.now() + utcOffsetHours * 3600_000));
};

/** The venue-local hour, 0–23, so a "now" marker agrees with the date the app calls today. */
export const venueHour = (utcOffsetHours = venueOffset) => new Date(Date.now() + utcOffsetHours * 3600_000).getUTCHours();

export const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

export const HOURS = Array.from({ length: 19 }, (_, i) => i + 5); // 05..23

export function groupMatches(staff: Staff, filter: DeptGroupFilter | GroupFilter) {
  if (filter === 'All') return true;
  if (filter === 'Floor') return staff.filterGroup === 'Floor';
  return staff.filterGroup === filter || staff.department === filter;
}

export function coverTarget(settings: Settings, date: string, key: string) {
  const c = settings.cover[key];
  if (!c) return 0;
  return isWeekend(date) ? c.weekend : c.weekday;
}

export function groupTarget(settings: Settings, date: string, group: DeptGroupFilter | GroupFilter) {
  if (group === 'All') return coverTarget(settings, date, 'Total');
  // One Floor department now, so one target: the opening/closing split lives in the shift code's
  // time, not in a per-person department.
  if (group === 'Floor') return coverTarget(settings, date, 'Floor');
  return coverTarget(settings, date, group);
}

export function computeLieu(
  staffId: string,
  holidays: Holiday[],
  holidayEntries: Entry[],
  lieu: LieuRow[],
  codes: Map<string, ShiftCode>,
  rate: number,
) {
  const hd = new Set(holidays.map(h => h.date));
  const phWorked = holidayEntries.filter(
    e => e.staffId === staffId && hd.has(e.date) && codes.get(e.code)?.isWorkingShift,
  ).length;
  const mine = lieu.filter(l => l.staffId === staffId);
  const sum = (t: string) => mine.filter(l => l.type === t).reduce((a, l) => a + l.amount, 0);
  const bf = sum('PH b/f');
  const adjust = sum('PH adjustment');
  const taken = sum('PH taken');
  const earned = phWorked * rate;
  return { phWorked, earned, bf, adjust, taken, balance: bf + earned + adjust - taken };
}

export type DayStats = ReturnType<Rota['day']>;

/** Hours a shift code counts for: its own clock times when it has them, break included. */
/**
 * The day-off request code: staff write it, a manager clears it. The Shift Codes row is 'Offset', so that is the
 * spelling the app writes. Matching stays case-insensitive, and 'Pending OFF' is still recognised, because a
 * cell written before the rename is the same request.
 */
export const PENDING_OFF = 'Offset';

export function isPendingOff(code: string | undefined | null): boolean {
  const c = (code ?? '').trim().toLowerCase();
  return c === 'offset' || c === 'pending off';
}

/**
 * Codes a save cannot resolve against Shift Codes. Pseudo-codes the app writes itself are not unknown: they have
 * no row by design, so a manager saving a roster that contains one is not an error.
 */
export function unknownCodes(codes: (string | undefined)[], known: Iterable<string>): string[] {
  const set = new Set(known);
  const unique = [...new Set(codes.filter((c): c is string => !!c && c !== ''))];
  return unique.filter(c => !set.has(c) && !isPendingOff(c));
}

export function hoursForCode(
  c: { startTime?: string; endTime?: string; paidHours?: number; isWorkingShift?: boolean } | undefined,
): number {
  if (!c) return 0;
  if (c.isWorkingShift && c.startTime && c.endTime) {
    const start = toMin(c.startTime);
    let end = toMin(c.endTime);
    if (end <= start) end += 1440;
    return Math.round(((end - start) / 60) * 100) / 100;
  }
  return c.paidHours ?? 0;
}

/**
 * Applies saved entries to a cached month: the same cell is replaced, everything else is kept. The
 * schedule patches its query cache with this instead of refetching the month after every click.
 */
export function mergeEntries(existing: Entry[], saved: Entry[]): Entry[] {
  const byKey = new Map(saved.map(e => [`${e.staffId}|${e.date}`, e]));
  const kept = existing.filter(e => !byKey.has(`${e.staffId}|${e.date}`));
  return [...kept, ...byKey.values()];
}

export class Rota {
  codes = new Map<string, ShiftCode>();
  grid = new Map<string, Map<string, string>>();
  activeDates = new Set<string>();
  holidaySet: Set<string>;
  /** Holiday names, so a timesheet row can say which holiday it was. */
  holidayNames: Map<string, string>;
  /** Active staff only — what planning views count. */
  staff: Staff[];
  /** Every staff row, including leavers, so history and exports keep their shifts. */
  allStaff: Staff[];
  settings: Settings;

  constructor(
    public data: RosterData,
    overrides?: Entry[],
  ) {
    for (const c of data.codes) this.codes.set(c.code, c);
    this.allStaff = data.staff;
    this.staff = data.staff.filter(s => s.active);
    this.settings = data.settings;
    this.holidaySet = new Set(data.holidays.map(h => h.date));
    this.holidayNames = new Map(data.holidays.map(h => [h.date, h.name]));
    for (const e of [...data.entries, ...(overrides ?? [])]) this.set(e.staffId, e.date, e.code);
  }

  set(staffId: string, date: string, code: string) {
    if (!this.grid.has(staffId)) this.grid.set(staffId, new Map());
    this.grid.get(staffId)!.set(date, code);
    if (code) this.activeDates.add(date);
  }
  get(staffId: string, date: string) {
    return this.grid.get(staffId)?.get(date) ?? '';
  }
  isWork(code: string) {
    return !!this.codes.get(code)?.isWorkingShift;
  }
  /**
   * A code's kind. The Kind column is authoritative; a row saved before it existed falls back to
   * `isWorkingShift`, and an unknown or empty code counts as not working.
   */
  kind(code: string): CodeKind {
    const c = this.codes.get(code);
    if (!c) return 'Off';
    if (c.kind) return c.kind;
    return c.isWorkingShift ? 'Working' : 'Off';
  }
  works(staffId: string, date: string) {
    // A block on the staff record beats the painted cell: someone on maternity leave is not working
    // that day, whatever the grid still says.
    if (this.blockOn(staffId, date)) return false;
    return this.isWork(this.get(staffId, date));
  }

  /** The block on the staff record covering this day, or '' when none does. */
  blockOn(staffId: string, date: string) {
    const s = this.staff.find(x => x.id === staffId);
    return s ? absenceOn(s, date) : '';
  }

  /** What this day effectively is: a staff-record block outranks the cell. */
  effectiveCode(staffId: string, date: string) {
    return this.blockOn(staffId, date) || this.get(staffId, date);
  }

  effectiveKind(staffId: string, date: string) {
    const block = this.blockOn(staffId, date);
    return this.kind(block || this.get(staffId, date));
  }
  /**
   * Which part of the day a person works, read from their own shifts: the department split is gone
   * but the shift times are not. An explicit Opening/Closing in their role wins over the roster.
   */
  section(staffId: string, days: string[]): 'Opening' | 'Mid' | 'Closing' | '' {
    const role = this.staff.find(s => s.id === staffId)?.role ?? '';
    if (/opening/i.test(role)) return 'Opening';
    if (/closing/i.test(role)) return 'Closing';
    let open = 0;
    let mid = 0;
    let close = 0;
    for (const d of days) {
      const t = this.times(this.get(staffId, d));
      if (!t) continue;
      if (t.start <= 480) open += 1;
      else if (t.start >= 660) close += 1;
      else mid += 1;
    }
    if (open + mid + close === 0) return '';
    if (open >= close && open >= mid) return 'Opening';
    if (close >= mid) return 'Closing';
    return 'Mid';
  }

  times(code: string) {
    const c = this.codes.get(code);
    if (!c?.isWorkingShift || !c.startTime) return null;
    const start = toMin(c.startTime);
    let end = toMin(c.endTime);
    if (end <= start) end += 1440;
    return { start, end };
  }
  label(code: string) {
    return this.codes.get(code)?.label ?? '';
  }
  /**
   * Working hours for a code. For a shift with clock times this is the span on site - the break is part of the
   * working day, so 07:00-18:00 with an hour's break is 11 hours, not 10. The stored paidHours is only a
   * fallback for a working code with no times; keeping the two in step is what stops a shift printing hours
   * it does not have.
   */
  paid(code: string) {
    return hoursForCode(this.codes.get(code));
  }
  /** A day is a public holiday if the calendar says so OR the cell is a Holiday-kind code. The roster can
   * carry a PH the calendar does not know about (14 such cells exist today), and the person on it should not
   * silently lose the day's pay because the two records disagree. */
  phOn(staffId: string, date: string) {
    return this.isHoliday(date) || this.effectiveKind(staffId, date) === 'Holiday';
  }

  /** A Holiday-kind cell on a date that is NOT a public holiday: the person is spending a lieu day they were
   * owed for working a real one. Paid like a holiday, but it earns nothing and it is not a calendar holiday. */
  lieuOn(staffId: string, date: string) {
    return !this.isHoliday(date) && this.effectiveKind(staffId, date) === 'Holiday';
  }

  isHoliday(date: string) {
    return this.holidaySet.has(date);
  }

  holidayName(date: string) {
    return this.holidayNames.get(date) ?? '';
  }

  /** Hours of rest since yesterday's shift ended, when both days are worked. */
  restGap(staffId: string, date: string) {
    const t = this.times(this.get(staffId, date));
    const p = this.times(this.get(staffId, addDays(date, -1)));
    if (!t || !p) return null;
    return (t.start + 1440 - p.end) / 60;
  }
  runLength(staffId: string, date: string) {
    let n = 0;
    for (let d = date; n < 90 && this.works(staffId, d); d = addDays(d, -1)) n++;
    return n;
  }
  /** Working days in the Mon–Sun week up to and including the date. */
  weekCountTo(staffId: string, date: string) {
    let n = 0;
    for (let d = mondayOf(date); d <= date; d = addDays(d, 1)) if (this.works(staffId, d)) n++;
    return n;
  }
  weekTotal(staffId: string, monday: string) {
    let n = 0;
    for (let i = 0; i < 7; i++) if (this.works(staffId, addDays(monday, i))) n++;
    return n;
  }

  flags(s: Staff, date: string) {
    const code = this.get(s.id, date);
    const work = this.isWork(code);
    const rest = work ? this.restGap(s.id, date) : null;
    const run = work ? this.runLength(s.id, date) : 0;
    const max = this.settings.maxConsecutiveDays;
    return {
      // Flag only the day a run crosses the limit. A 10-day run used to outline three separate
      // cells, which reads as three problems and teaches people to ignore the outline.
      longRun: work && run === max + 1,
      run,
      shortRest: rest !== null && rest < this.settings.minRestHours,
      overCap: work && this.weekCountTo(s.id, date) > s.weeklyCapDays,
      ph: this.isHoliday(date),
      missing: !code && this.activeDates.has(date),
      rest,
    };
  }

  day(date: string, group: DeptGroupFilter | GroupFilter = 'All') {
    const people = this.staff.filter(s => groupMatches(s, group));
    const on = people.filter(s => this.works(s.id, date));
    const byDept: Record<string, number> = {};
    const byLabel: Record<string, number> = { Opening: 0, Mid: 0, Closing: 0 };
    for (const s of on) {
      byDept[s.department] = (byDept[s.department] ?? 0) + 1;
      const l = this.label(this.get(s.id, date));
      if (l in byLabel) byLabel[l]++;
    }
    const managers = on.filter(s => s.isManager);
    const pics = on.filter(s => s.isPic);
    const hourly = HOURS.map(h => on.filter(s => this.covers(s.id, date, h)).length);
    const target = groupTarget(this.settings, date, group);
    // Managers are counted across all departments: one MOD covers the whole venue.
    const allManagers = this.staff.filter(s => s.isManager && this.works(s.id, date));
    return {
      date,
      on,
      onDuty: on.length,
      byDept,
      byLabel,
      managers: managers.length,
      managersAndPics: new Set([...managers, ...pics].map(s => s.id)).size,
      mod: allManagers.map(s => s.name),
      target,
      gap: on.length - target,
      hourly,
      tooFewManagers: allManagers.length < this.settings.minManagersPerDay,
      belowTarget: on.length < target,
    };
  }

  /** Counts only, with no hourly histogram — for gap checks that never draw the timeline. */
  brief(date: string, group: DeptGroupFilter | GroupFilter = 'All') {
    const people = this.staff.filter(s => groupMatches(s, group));
    const on = people.filter(s => this.works(s.id, date));
    const target = groupTarget(this.settings, date, group);
    const allManagers = this.staff.filter(s => s.isManager && this.works(s.id, date));
    return {
      date,
      onDuty: on.length,
      target,
      gap: on.length - target,
      managers: allManagers.length,
      belowTarget: on.length < target,
      tooFewManagers: allManagers.length < this.settings.minManagersPerDay,
    };
  }

  covers(staffId: string, date: string, hour: number) {
    const t = this.times(this.get(staffId, date));
    const slot = hour * 60;
    // A shift that runs past midnight already satisfies this: times() rolls its end past
    // 1440, so the 23:00 hour is covered. The old overnight branch was unreachable with
    // HOURS = 05..23 and has been removed.
    // Any overlap counts as coverage: a 09:30–10:30 shift covers both hourly bins it touches.
    return !!t && t.start < slot + 60 && t.end > slot;
  }

  lieu(staffId: string) {
    return computeLieu(
      staffId,
      this.data.holidays,
      this.data.holidayEntries,
      this.data.lieu,
      this.codes,
      this.settings.phLieuRate,
    );
  }

  /** Rule breaks a change would cause, checked before it is saved. */
  previewIssues(s: Staff, date: string, code: string) {
    const old = this.get(s.id, date);
    if (old === code) return [];
    const wasActive = this.activeDates.has(date);
    const mgrBefore = this.day(date).tooFewManagers;
    // A statement, not an expression: `a?.b() ?? c()` reads as a value and lint rightly called it out.
    const row = this.grid.get(s.id);
    if (row) row.set(date, code);
    else this.set(s.id, date, code);
    const issues: string[] = [];
    const min = this.settings.minRestHours;
    if (this.isWork(code)) {
      const before = this.restGap(s.id, date);
      const after = this.restGap(s.id, addDays(date, 1));
      if (before !== null && before < min) issues.push(`${before}h rest before`);
      if (after !== null && after < min) issues.push(`${after}h rest after`);
      let run = this.runLength(s.id, date);
      for (let d = addDays(date, 1); this.works(s.id, d) && run < 90; d = addDays(d, 1)) run++;
      if (run > this.settings.maxConsecutiveDays) issues.push(`${run}-day run`);
      const wk = this.weekTotal(s.id, mondayOf(date));
      if (wk > s.weeklyCapDays) issues.push(`week ${wk}/${s.weeklyCapDays} days`);
    }
    if (!mgrBefore && this.day(date).tooFewManagers) issues.push('leaves too few managers');
    this.grid.get(s.id)!.set(date, old);
    if (!wasActive) this.activeDates.delete(date);
    return issues;
  }

  /** Off-duty people who could cover this date without breaking rest or cap rules. */
  reliefCandidates(date: string, group: DeptGroupFilter | GroupFilter, code: string) {
    return this.staff
      .filter(s => groupMatches(s, group))
      .filter(s => {
        const k = this.kind(this.get(s.id, date));
        // Off and public-holiday people can cover; anyone on leave or sick cannot.
        return k !== 'Working' && k !== 'Vacation' && k !== 'Sick';
      })
      .map(s => {
        const t = this.times(code)!;
        const prev = this.times(this.get(s.id, addDays(date, -1)));
        const next = this.times(this.get(s.id, addDays(date, 1)));
        const restBefore = prev ? (t.start + 1440 - prev.end) / 60 : null;
        const restAfter = next ? (next.start + 1440 - t.end) / 60 : null;
        const weekDays = this.weekTotal(s.id, mondayOf(date)) + 1;
        let run = 1;
        for (let d = addDays(date, -1); this.works(s.id, d) && run < 90; d = addDays(d, -1)) run++;
        for (let d = addDays(date, 1); this.works(s.id, d) && run < 90; d = addDays(d, 1)) run++;
        const min = this.settings.minRestHours;
        const issues: string[] = [];
        if (restBefore !== null && restBefore < min) issues.push(`${restBefore}h rest before`);
        if (restAfter !== null && restAfter < min) issues.push(`${restAfter}h rest after`);
        if (weekDays > s.weeklyCapDays) issues.push(`week → ${weekDays}/${s.weeklyCapDays} days`);
        if (run > this.settings.maxConsecutiveDays) issues.push(`${run}-day run`);
        return { staff: s, current: this.get(s.id, date), weekDays, issues, eligible: issues.length === 0 };
      })
      .sort((a, b) => Number(b.eligible) - Number(a.eligible) || a.weekDays - b.weekDays);
  }
}

export function sortStaff(staff: Staff[]) {
  const order = ['Floor', 'Coffee', 'Bar'];
  return [...staff].sort(
    (a, b) =>
      order.indexOf(a.department) - order.indexOf(b.department) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  );
}

/**
 * Paid hours across a set of dates - the number on My Shifts, the timesheet and the exports.
 *
 * Deduplicates the date list on purpose: callers used to pass every roster entry, which repeated this
 * person's hours once per colleague and reported 1820h for a month. A public holiday not worked is a
 * paid day, not a zero, which is why the holiday branch exists.
 */
export function paidHoursIn(
  rota: Rota,
  staffId: string,
  dates: Iterable<string>,
  holidays: Iterable<string>,
  phPaidHours: number,
): number {
  const hol = new Set(holidays);
  let total = 0;
  for (const d of new Set(dates)) {
    const worked = rota.works(staffId, d);
    total += worked ? rota.paid(rota.effectiveCode(staffId, d)) : hol.has(d) || rota.phOn(staffId, d) ? phPaidHours : 0;
  }
  return total;
}

/**
 * Sick days lost in a range: the union of what the episode log says and what the grid shows, counted only on
 * days the person was due in. Analytics used the cells alone, so an episode that was never painted vanished
 * from the ledger while the Absence Log and Team Overview counted it.
 */
export function sickDaysInRange(rota: Rota, staffId: string, days: string[]): number {
  const logged = new Set<string>();
  for (const e of rota.data.sick) {
    if (e.staffId !== staffId) continue;
    for (let d = e.fromDate; d <= e.toDate; d = addDays(d, 1)) logged.add(d);
  }
  const person = rota.allStaff.find(s => s.id === staffId);
  const scheduled = (d: string) => {
    const pattern = person?.patternA?.[dow(d)];
    if (pattern) return rota.isWork(pattern);
    return !isWeekend(d);
  };
  const lost = new Set<string>();
  for (const d of days) {
    if (!scheduled(d)) continue;
    if (logged.has(d) || rota.effectiveKind(staffId, d) === 'Sick') lost.add(d);
  }
  return lost.size;
}

/** Hours actually worked across a set of dates - shift hours on days the person was on the floor.
 * Distinct from paidHoursIn(), which also pays public holidays not worked. */
export function workedHoursIn(rota: Rota, staffId: string, dates: Iterable<string>): number {
  let total = 0;
  for (const d of new Set(dates)) if (rota.works(staffId, d)) total += rota.paid(rota.effectiveCode(staffId, d));
  return total;
}

/** Expected working days for a month: the weekly cap scaled to the month, less public holidays that fall
 * on a weekday - nobody is behind target because the country took a day off. */
export function monthCap(days: string[], holidays: Iterable<string>, weeklyCapDays: number): number {
  const hol = new Set(holidays);
  const weekdayHolidays = days.filter(d => hol.has(d) && !isWeekend(d)).length;
  return Math.max(0, Math.round((days.length / 7) * weeklyCapDays) - weekdayHolidays);
}

export function personMonth(rota: Rota, s: Staff, days: string[]) {
  const counts = {
    days: 0,
    off: 0,
    vacation: 0,
    leave: 0,
    sick: 0,
    absent: 0,
    ph: 0,
    paidHours: 0,
    weekend: 0,
    closing: 0,
    early: 0,
  };
  const rests: number[] = [];
  let flips = 0;
  let pairs = 0;
  let maxRun = 0;
  for (const d of days) {
    const c = rota.effectiveCode(s.id, d);
    const kind = rota.effectiveKind(s.id, d);
    if (kind === 'Working') {
      counts.days++;
      counts.paidHours += rota.paid(c);
      if (isWeekend(d)) counts.weekend++;
      // Opening / closing come from the shift's own hours, not its label: renaming "Opening" in
      // Setup used to zero this column without a word.
      const t = rota.times(c)!;
      if (t.end >= 22 * 60) counts.closing++;
      if (t.start <= 6 * 60 + 30) counts.early++;
      const r = rota.restGap(s.id, d);
      if (r !== null) {
        rests.push(r);
        const a = rota.times(c)!.start;
        const b = rota.times(rota.get(s.id, addDays(d, -1)))!.start;
        pairs++;
        if (Math.abs(a - b) >= 180) flips++;
      }
      maxRun = Math.max(maxRun, rota.runLength(s.id, d));
    } else if (kind === 'Off') counts.off++;
    else if (kind === 'Vacation') counts.vacation++;
    else if (kind === 'Maternity' || kind === 'Parental' || kind === 'Bereavement') counts.leave++;
    else if (kind === 'Sick') counts.sick++;
    else if (kind === 'Absent') counts.absent++;
    else if (kind === 'Holiday') counts.ph++;
  }
  const shortRests = rests.filter(r => r < rota.settings.minRestHours).length;
  let max7Short = 0;
  let max14Hours = 0;
  for (let i = 0; i < days.length; i++) {
    let sr = 0;
    let hrs = 0;
    for (let j = 0; j < 14; j++) {
      const d = addDays(days[i], -j);
      const c = rota.get(s.id, d);
      if (j < 7) {
        const r = rota.isWork(c) ? rota.restGap(s.id, d) : null;
        if (r !== null && r < rota.settings.minRestHours) sr++;
      }
      if (rota.isWork(c)) hrs += rota.paid(c);
    }
    max7Short = Math.max(max7Short, sr);
    max14Hours = Math.max(max14Hours, hrs);
  }
  return {
    ...counts,
    avgRest: rests.length ? rests.reduce((a, b) => a + b, 0) / rests.length : null,
    shortRests,
    max7Short,
    volatility: pairs ? flips / pairs : 0,
    max14Hours,
    weekendShare: counts.days ? counts.weekend / counts.days : 0,
    maxRun,
  };
}

/** Weeks (Mon starts) that touch the given days. */
export function weeksTouching(days: string[]) {
  return [...new Set(days.map(mondayOf))];
}

/** Sick days on the schedule that no episode covers, grouped into runs. */
export function unclassifiedRuns(rota: Rota, days: string[]) {
  const runs: { staffId: string; from: string; to: string }[] = [];
  // allStaff, not staff: a leaver's unexplained sick days still need classifying.
  for (const s of rota.allStaff) {
    const eps = rota.data.sick.filter(e => e.staffId === s.id);
    let cur: { staffId: string; from: string; to: string } | null = null;
    for (const d of days) {
      // effectiveKind, not the raw cell: a block wins over the grid, so a Sick cell inside a maternity block is
      // a maternity day and must not be demanded as an unclassified sick day.
      const unclassified = rota.effectiveKind(s.id, d) === 'Sick' && !eps.some(e => e.fromDate <= d && d <= e.toDate);
      if (unclassified && cur && cur.to === addDays(d, -1)) cur.to = d;
      else if (unclassified) runs.push((cur = { staffId: s.id, from: d, to: d }));
      else cur = null;
    }
  }
  return runs;
}

const SECTION_RANK: Record<string, number> = { Opening: 0, Mid: 1, Closing: 2, '': 3 };

/** Roster order: opening first, mid, then closing — the shape the old department split gave for free. */
export function sortBySection<T extends { id: string }>(staff: T[], rota: Rota, days: string[]): T[] {
  return [...staff].sort((a, b) => {
    const rank = SECTION_RANK[rota.section(a.id, days)] - SECTION_RANK[rota.section(b.id, days)];
    return rank;
  });
}

/**
 * Roster rows grouped into bands: a department, or a department split by part of day. The Floor team is
 * one department now, so its two halves are a view of the shifts rather than a stored field.
 */
export type RosterSegment<T> = { key: string; label: string; department: string; section: string; staff: T[] };

export function rosterSegments<T extends { id: string; department: string }>(
  people: T[],
  rota: Rota,
  days: string[],
  departments: readonly string[],
  labelSection?: string,
  onlySplit?: readonly string[],
): RosterSegment<T>[] {
  const out: RosterSegment<T>[] = [];
  const order = ['Opening', 'Mid', 'Closing', ''];
  for (const dep of departments) {
    const rows = people.filter(p => p.department === dep);
    if (rows.length === 0) continue;
    const buckets = new Map<string, T[]>();
    for (const p of rows) {
      const sec = rota.section(p.id, days);
      buckets.set(sec, [...(buckets.get(sec) ?? []), p]);
    }
    const present = order.filter(k => (buckets.get(k) ?? []).length > 0);
    // Only split a team whose halves are real: heading a band for one or two people is noise, and a
    // department that happens to have one early starter should stay one band.
    const maySplit = !onlySplit || onlySplit.includes(dep);
    const split = maySplit && present.length > 1 && present.every(k => (buckets.get(k) ?? []).length >= 3);
    if (!split) {
      const label = labelSection && maySplit ? `${dep} · ${labelSection}` : dep;
      // Not split: the band is the whole department, so it carries no section.
      out.push({ key: dep, label, department: dep, section: '', staff: rows });
      continue;
    }
    for (const k of present) {
      out.push({
        key: `${dep}|${k}`,
        label: `${dep} · ${k || 'No shifts'}`,
        department: dep,
        section: k,
        staff: buckets.get(k) ?? [],
      });
    }
  }
  return out;
}
/** Which departments really divide by part of day — judged on the whole team, not on a filtered view. */
export function sectionedDepartments<T extends { id: string; department: string }>(
  people: T[],
  rota: Rota,
  days: string[],
  departments: readonly string[],
): string[] {
  return [
    ...new Set(
      rosterSegments(people, rota, days, departments)
        .filter(seg => seg.section)
        .map(seg => seg.department),
    ),
  ];
}

/** The block recorded on the staff record that covers this day, or '' if none does. */
export function absenceOn(s: Staff, date: string): string {
  if (!s.absenceKind || !s.absenceFrom) return '';
  const to = s.absenceTo || s.absenceFrom;
  return date >= s.absenceFrom && date <= to ? s.absenceKind : '';
}

/** Last day parental leave may be taken: six months after the birth. */
export function parentalWindowEnd(s: Staff): string {
  if (!s.birthDate) return '';
  const d = new Date(`${s.birthDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  d.setUTCMonth(d.getUTCMonth() + 6);
  return d.toISOString().slice(0, 10);
}

/** Kinds that make a person unavailable, as opposed to a rest day or a public holiday. */
export const AWAY_KINDS = ['Vacation', 'Sick', 'Maternity', 'Parental', 'Bereavement'] as const;

/** The reason this person is away on this day, or '' - a staff-record block outranks the cell. */
export function awayOn(rota: Rota, staffId: string, date: string): string {
  const kind = String(rota.blockOn(staffId, date) || rota.effectiveKind(staffId, date));
  return (AWAY_KINDS as readonly string[]).includes(kind) ? kind : '';
}

/** How to say that reason to the person in a sentence. */
export function awayText(kind: string): string {
  if (kind === 'Sick') return 'marked sick';
  if (kind === 'Vacation') return 'on leave';
  return `on ${kind.toLowerCase()} leave`;
}
