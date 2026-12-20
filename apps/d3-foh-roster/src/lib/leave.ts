import { addDays, isWeekend } from './rota';
import type { LeaveAdjustment, LeaveRequest } from './types';

/** Annual vacation is the only leave type that counts against a staff member's allowance. */
export const ANNUAL_LEAVE = 'Annual Vacation';

/** Days credited each month: a 30-day entitlement accrues 2.5/month. */
export const monthlyCredit = (allowance: number) => allowance / 12;

/** Sums totalDays across the episodes carrying one status. */
export const sumDaysByStatus = (episodes: { status: string; totalDays: number }[], status: string) =>
  episodes.filter(e => e.status === status).reduce((a, e) => a + e.totalDays, 0);

// ── date helpers (ISO YYYY-MM-DD, UTC day maths like the rest of the roster) ──
const monthOf = (date: string) => Number(date.slice(5, 7)) - 1;
const yearOf = (date: string) => Number(date.slice(0, 4));
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const addMonths = (date: string, n: number) => {
  const y = yearOf(date);
  const m = monthOf(date) + n;
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
};
const lastDay = (y: number, m: number) =>
  `${y}-${String(m + 1).padStart(2, '0')}-${String(daysInMonth(y, m)).padStart(2, '0')}`;
const minIso = (a: string, b: string) => (a < b ? a : b);
const maxIso = (a: string, b: string) => (a > b ? a : b);
const dayGap = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/**
 * When credits start for a person.
 *
 * An `Opening balance` adjustment ends the old flat-allowance era: everything up to its date is
 * represented by that row, so accrual begins the month after it. Without one (a new starter) the
 * clock starts at the hire month and that first month is prorated.
 */
export function accrualStart(adjustments: LeaveAdjustment[], hireDate: string): string {
  const opening = adjustments
    .filter(a => a.type === 'Opening balance' && a.date)
    .map(a => a.date)
    .sort()[0];
  if (opening) return addMonths(opening, 1);
  // The hire date itself, not the month start: the first month is then prorated by days employed.
  return hireDate ? hireDate : '';
}

/** Credits earned in one calendar year, prorating the first partial month and capping at the request's allowance. */
export function accruedInYear(allowance: number, from: string, year: number, asOf: string): number {
  if (!from) return 0;
  const start = maxIso(from, `${year}-01-01`);
  const end = minIso(asOf, `${year}-12-31`);
  if (start > end) return 0;
  const per = monthlyCredit(allowance);
  let credits = 0;
  let cursor = `${start.slice(0, 7)}-01`;
  for (let guard = 0; guard < 24 && cursor <= end; guard += 1) {
    const y = yearOf(cursor);
    const m = monthOf(cursor);
    const from2 = maxIso(cursor, start);
    const to2 = lastDay(y, m);
    const days = dayGap(from2, to2) + 1;
    credits += per * (days / daysInMonth(y, m));
    cursor = addMonths(cursor, 1);
  }
  return Math.min(allowance, credits);
}

/** Credits earned from the start of accrual up to `asOf`, year by year. */
export function accruedThrough(allowance: number, from: string, asOf: string): number {
  if (!from) return 0;
  let total = 0;
  for (let y = yearOf(from); y <= yearOf(asOf); y += 1) total += accruedInYear(allowance, from, y, asOf);
  return total;
}

const isAnnual = (r: LeaveRequest) => r.leaveType === ANNUAL_LEAVE;

/**
 * The date an `Opening balance` line takes over from: leave approved before it is already reflected
 * in that line, so counting it again would subtract the same days twice.
 */
export function ledgerFloor(adjustments: LeaveAdjustment[]): string {
  const opening = adjustments
    .filter(a => a.type === 'Opening balance' && a.date)
    .map(a => a.date)
    .sort()[0];
  return opening ?? '';
}

const afterFloor = (date: string, floor: string) => (floor ? date > floor : true);

/** Approved annual days whose episode starts after the ledger floor and on or before `asOf`. */
const approvedUpTo = (requests: LeaveRequest[], asOf: string, floor: string) =>
  requests
    .filter(r => isAnnual(r) && r.status === 'Approved' && r.fromDate <= asOf && afterFloor(r.fromDate, floor))
    .reduce((a, r) => a + r.totalDays, 0);

/** Pending annual days in the same window: held, but not yet spent. */
const pendingUpTo = (requests: LeaveRequest[], asOf: string, floor: string) =>
  requests
    .filter(r => isAnnual(r) && r.status === 'Pending' && r.fromDate <= asOf && afterFloor(r.fromDate, floor))
    .reduce((a, r) => a + r.totalDays, 0);

/** Approved plus pending: what one balance cannot be spent twice on. */
const committedUpTo = (requests: LeaveRequest[], asOf: string, floor: string) =>
  approvedUpTo(requests, asOf, floor) + pendingUpTo(requests, asOf, floor);

const adjustmentsUpTo = (adjustments: LeaveAdjustment[], asOf: string) =>
  adjustments.filter(a => a.date <= asOf).reduce((a, x) => a + x.days, 0);

export type LeaveSummary = {
  /** Annual entitlement for the year, e.g. 30. */
  allowance: number;
  monthlyCredit: number;
  /** First month that earns a credit. */
  accrualStart: string;
  /// Credits earned in the leave year being reported (default: the year of `asOf`).
  accruedThisYear: number;
  /** Balance carried into this leave year (unspent days never expire). */
  carriedIn: number;
  takenThisYear: number;
  pendingThisYear: number;
  adjustmentsThisYear: number;
  /** Everything earned so far minus everything approved: what can be taken today. */
  balance: number;
  /** balance plus the rest of this year's accrual — the booking limit, since a holiday may be booked in advance. */
  available: number;
  /** Next month a credit lands, '' once the year is full. */
  nextAccrual: string;
};

/**
 * The one annual-leave readout.
 *
 * Balance is a running total, not a yearly pot: credits accumulate, unused days carry over without a
 * cap, and adjustments (opening balances, corrections, settlements) are lines in the ledger so the
 * number is explainable rather than "whatever the formula says".
 */
export function summarizeAnnualLeave(
  staff: { annualLeaveAllowance: number; hireDate: string },
  requests: LeaveRequest[],
  adjustments: LeaveAdjustment[],
  asOf: string,
): LeaveSummary {
  const allowance = staff.annualLeaveAllowance || 0;
  const from = accrualStart(adjustments, staff.hireDate);
  const year = yearOf(asOf);
  const jan1 = `${year}-01-01`;
  const dec31 = `${year}-12-31`;
  const prevEnd = `${year - 1}-12-31`;

  const accruedThisYear = accruedInYear(allowance, from, year, asOf);
  const accruedTotal = accruedThrough(allowance, from, asOf);
  const adjTotal = adjustmentsUpTo(adjustments, asOf);
  const floor = ledgerFloor(adjustments);
  const balance = accruedTotal + adjTotal - approvedUpTo(requests, asOf, floor);

  const carriedIn =
    (from && from < jan1 ? accruedThrough(allowance, from, prevEnd) : 0) +
    adjustmentsUpTo(adjustments, prevEnd) -
    approvedUpTo(requests, prevEnd, floor);

  const inYear = (r: LeaveRequest) => isAnnual(r) && r.fromDate >= jan1 && r.fromDate <= dec31;
  const takenThisYear = requests.filter(r => inYear(r) && r.status === 'Approved').reduce((a, r) => a + r.totalDays, 0);
  const pendingThisYear = requests.filter(r => inYear(r) && r.status === 'Pending').reduce((a, r) => a + r.totalDays, 0);
  const adjustmentsThisYear = adjustments.filter(a => a.date >= jan1 && a.date <= dec31).reduce((a, x) => a + x.days, 0);

  const accruedYearToDate = accruedInYear(allowance, from, year, asOf);
  const canAdvance = from && year >= yearOf(from);
  const advance = canAdvance ? Math.max(0, allowance - accruedYearToDate) : 0;

  let nextAccrual = '';
  if (from && accruedYearToDate < allowance && asOf < dec31) {
    const next = addMonths(`${asOf.slice(0, 7)}-01`, 1);
    nextAccrual = next <= dec31 && next >= from ? next : '';
  }

  return {
    allowance,
    monthlyCredit: monthlyCredit(allowance),
    accrualStart: from,
    accruedThisYear,
    carriedIn,
    takenThisYear,
    pendingThisYear,
    adjustmentsThisYear,
    balance,
    available: balance + advance - pendingThisYear,
    nextAccrual,
  };
}

/** Booking limit at a requested start date: the balance then, plus what has still to accrue that year. */
export function bookableFor(
  staff: { annualLeaveAllowance: number; hireDate: string },
  requests: LeaveRequest[],
  adjustments: LeaveAdjustment[],
  startDate: string,
): number {
  const allowance = staff.annualLeaveAllowance || 0;
  const from = accrualStart(adjustments, staff.hireDate);
  const floor = ledgerFloor(adjustments);
  const balanceThen =
    accruedThrough(allowance, from, startDate) +
    adjustmentsUpTo(adjustments, startDate) -
    committedUpTo(requests, startDate, floor);
  const year = yearOf(startDate);
  const accruedThen = accruedInYear(allowance, from, year, startDate);
  const advance = from && year >= yearOf(from) ? Math.max(0, allowance - accruedThen) : 0;
  return balanceThen + advance;
}

export const leaveUsedByStaff = (requests: LeaveRequest[]) => {
  const used = new Map<string, number>();
  for (const r of requests) {
    if (!isAnnual(r) || r.status !== 'Approved') continue;
    used.set(r.staffId, (used.get(r.staffId) ?? 0) + r.totalDays);
  }
  return used;
};

/**
 * Request lengths the law sets, not the venue: Federal Decree-Law No. 33 of 2021 as published by MOHRE.
 *   Art. 30    maternity - 60 days, the first 45 on full wage and the remaining 15 on half wage
 *   Art. 32(1)(a) bereavement - 5 days on the death of a spouse, 3 for a parent, child, sibling,
 *                 grandchild or grandparent. The default is the 3-day case; the dialog says so.
 *   Art. 32(1)(b) parental - 5 working days, to be taken within 6 months of the birth
 * Annual vacation is the venue's 30 days a year (Art. 29).
 */
/** Why a type opens at the length it does, in the words of the decree. */
export const LEAVE_LAW_NOTES: Record<string, string> = {
  'Annual Vacation': '30 days a year (Art. 29).',
  'Lieu Day': 'One day owed back for working a public holiday — extend it by hand if several are being taken.',
  'Unpaid Leave': 'One day by default — set the end date for a longer absence.',
  Maternity: '60 days — the first 45 on full pay, the remaining 15 on half pay (Art. 30).',
  Parental: '5 working days, to be taken within 6 months of the birth (Art. 32).',
  Bereavement:
    '5 days for a spouse, 3 for a parent, child, sibling, grandchild or grandparent (Art. 32). The 3-day case is pre-filled.',
};

export const LEAVE_DEFAULT_DAYS: Record<string, number> = {
  'Annual Vacation': 30,
  Maternity: 60,
  Parental: 5,
  Bereavement: 3,
  // A lieu day is a single day owed back, and unpaid leave is usually one day at a time - both are
  // extended by hand when the case is longer.
  'Lieu Day': 1,
  'Unpaid Leave': 1,
};

/** The length to pre-fill for a type; anything without a statutory length keeps what the user has. */
export function defaultLeaveDays(type: string, current = 1): number {
  return LEAVE_DEFAULT_DAYS[type] ?? current;
}

/** End date for a request of `spanDays` from `start`. Parental leave is counted in WORKING days by the law,
 * so it steps over the weekend; every other type is a calendar span. */
export function leaveEndDate(type: string, start: string, spanDays: number): string {
  if (type === 'Parental') {
    // Count only working days, starting with the start date itself - a weekend start would otherwise buy
    // one fewer day than the law gives.
    let d = start;
    let counted = 0;
    for (;;) {
      if (!isWeekend(d)) counted += 1;
      if (counted >= LEAVE_DEFAULT_DAYS.Parental) return d;
      d = addDays(d, 1);
    }
  }
  return addDays(start, Math.max(1, Math.floor(spanDays)) - 1);
}

/** Working days in a span, weekends excluded - the unit the law counts parental leave in. */
export function workingDaysBetween(from: string, to: string): number {
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (!isWeekend(d)) n += 1;
  return n;
}

/** The episode an open range would collide with, if any. Overlapping episodes used to be accepted, and the
 * Absence Log then summed both sets of days while Team Overview deduplicated them - two answers, one record. */
export function findOverlap<T extends { fromDate: string; toDate: string; episodeKey?: string }>(
  existing: T[],
  from: string,
  to: string,
  ownKey = '',
): T | null {
  return (
    existing.find(
      e => (!ownKey || e.episodeKey !== ownKey) && from <= e.toDate.slice(0, 10) && to >= e.fromDate.slice(0, 10),
    ) ?? null
  );
}
