import type { LeavePlanEntry, LeaveRequest } from './types';

/**
 * The leave plan: which calendar months each person may take annual leave in, and how many days
 * that month allows. A month with no cap is still an assignment — it grants the month, not a limit.
 *
 * Pure functions only, so the gate and the plan grid read the same rules and both are testable.
 */

/** Days in a range split by calendar month: 28 Feb → 3 Mar gives { "2026-02": 1, "2026-03": 3 }. */
export function daysPerMonth(from: string, to: string): Record<string, number> {
  const out: Record<string, number> = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) return out;
  const d = new Date(`${from}T12:00:00Z`);
  const end = new Date(`${to}T12:00:00Z`);
  while (d.getTime() <= end.getTime()) {
    const ym = d.toISOString().slice(0, 7);
    out[ym] = (out[ym] ?? 0) + 1;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export function monthLabel(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}

export function assignmentFor(plan: LeavePlanEntry[], staffId: string, ym: string) {
  return plan.find(p => p.staffId === staffId && p.month === ym) ?? null;
}

/** Days already committed in one month for one person: approved and pending both hold their days. */
export function usedInMonth(requests: LeaveRequest[], staffId: string, ym: string) {
  return requests
    .filter(r => r.staffId === staffId && (r.status === 'Approved' || r.status === 'Pending'))
    .reduce((n, r) => n + (daysPerMonth(r.fromDate, r.toDate)[ym] ?? 0), 0);
}

export type PlanCheck = { ok: true } | { ok: false; reason: string };

/**
 * The gate a request has to pass: every month it touches must be assigned to that person, and no
 * month may exceed its cap. The reason names the month and the numbers, because "not allowed"
 * without the arithmetic is what makes staff phone the manager anyway.
 */
export function checkPlan(
  plan: LeavePlanEntry[],
  requests: LeaveRequest[],
  staffId: string,
  from: string,
  to: string,
): PlanCheck {
  const split = daysPerMonth(from, to);
  for (const [ym, want] of Object.entries(split)) {
    const assignment = assignmentFor(plan, staffId, ym);
    if (!assignment) {
      return {
        ok: false,
        reason: `${monthLabel(ym)} is not one of your assigned leave months. A manager can assign it in the leave plan.`,
      };
    }
    if (assignment.days == null) continue;
    const used = usedInMonth(requests, staffId, ym);
    const left = Math.max(0, assignment.days - used);
    if (want > left + 0.001) {
      return {
        ok: false,
        reason: `${monthLabel(ym)} allows ${assignment.days}d; ${used.toFixed(1)}d is already booked there, so ${left.toFixed(1)}d is left and this request needs ${want}d.`,
      };
    }
  }
  return { ok: true };
}

/** Footer numbers for the plan grid: how many people, how many days, how many uncapped. */
export function monthTotals(plan: LeavePlanEntry[], ym: string) {
  const rows = plan.filter(p => p.month === ym);
  return {
    staff: rows.length,
    days: rows.reduce((n, p) => n + (p.days ?? 0), 0),
    uncapped: rows.filter(p => p.days == null).length,
  };
}
