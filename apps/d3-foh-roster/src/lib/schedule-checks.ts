import { addDays, mondayOf, Rota, sortStaff, todayIso, weeksTouching } from './rota';
import { DEPT_REQUIRED_SKILL } from './draft';
import type { Staff } from './types';

/** The seven things a manager can act on in the grid. Each maps to one strip item. */
export const CHECK_KINDS = ['coverage', 'rest', 'cap', 'missing', 'run', 'skills', 'cert'] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];

export type ScheduleCheck = {
  kind: CheckKind;
  date: string;
  staffId?: string;
  staffName?: string;
  reason: string;
};

export const CHECK_LABEL: Record<CheckKind, string> = {
  coverage: 'Coverage',
  rest: 'Rest',
  cap: 'Over cap',
  missing: 'Missing',
  run: 'Long runs',
  skills: 'Skills',
  cert: 'Certs',
};

/** Certificates inside this window still count as actionable, not merely expired. */
export const CERT_WARN_DAYS = 60;

function certStatus(s: Staff, now: string): { days: number; expired: boolean } | null {
  if (!s.certExpiryDate) return null;
  const a = Date.parse(`${s.certExpiryDate}T00:00:00Z`);
  const b = Date.parse(`${now}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  const days = Math.round((a - b) / 86_400_000);
  if (days > CERT_WARN_DAYS) return null;
  return { days, expired: days < 0 };
}

/**
 * Every rule the page shows a manager, as data. Pure: the caller passes the roster it already
 * holds, so the strip, the navigator and the tests all read the same answer.
 *
 * Coverage is per date. Everything else is per person per date, so a jump can land on the exact cell.
 */
export function scheduleChecks(rota: Rota, days: string[], now = todayIso()): ScheduleCheck[] {
  const out: ScheduleCheck[] = [];
  const staff = sortStaff(rota.staff);
  const minRest = rota.settings.minRestHours;
  const maxRun = rota.settings.maxConsecutiveDays;

  for (const date of days) {
    const b = rota.brief(date);
    if (b.belowTarget) out.push({ kind: 'coverage', date, reason: `${b.onDuty}/${b.target} on duty` });
    if (b.tooFewManagers) out.push({ kind: 'coverage', date, reason: b.onDuty ? 'No manager on duty' : 'Nobody assigned' });
  }

  // One cap breach per person-week, filed under the Monday it belongs to.
  const weeks = weeksTouching(days);
  for (const s of staff) {
    for (const w of weeks) {
      const total = rota.weekTotal(s.id, w);
      if (total > s.weeklyCapDays) {
        out.push({
          kind: 'cap',
          date: w,
          staffId: s.id,
          staffName: s.name,
          reason: `${total}/${s.weeklyCapDays} days that week`,
        });
      }
    }
    const cert = certStatus(s, now);
    if (cert) {
      out.push({
        kind: 'cert',
        date: cert.expired ? now : s.certExpiryDate,
        staffId: s.id,
        staffName: s.name,
        reason: cert.expired
          ? `certificate expired ${Math.abs(cert.days)} days ago`
          : `certificate expires in ${cert.days} days`,
      });
    }
    for (const date of days) {
      const code = rota.get(s.id, date);
      const blocked = rota.blockOn(s.id, date);
      if (!code && !blocked) {
        out.push({ kind: 'missing', date, staffId: s.id, staffName: s.name, reason: 'no shift assigned' });
        continue;
      }
      if (!rota.isWork(blocked || code)) continue;
      const rest = rota.restGap(s.id, date);
      if (rest !== null && rest < minRest) {
        out.push({ kind: 'rest', date, staffId: s.id, staffName: s.name, reason: `${rest}h rest before` });
      }
      let run = rota.runLength(s.id, date);
      for (let d = addDays(date, 1); rota.works(s.id, d) && run < 90; d = addDays(d, 1)) run++;
      if (run > maxRun) {
        out.push({ kind: 'run', date, staffId: s.id, staffName: s.name, reason: `${run} days in a row` });
      }
      const need = DEPT_REQUIRED_SKILL[s.department];
      if (need && !s.skills.includes(need)) {
        out.push({ kind: 'skills', date, staffId: s.id, staffName: s.name, reason: `missing ${need}` });
      }
    }
  }
  return out.sort((a, b) => (a.date === b.date ? a.kind.localeCompare(b.kind) : a.date < b.date ? -1 : 1));
}

export function checkCounts(checks: ScheduleCheck[]): Record<CheckKind, number> {
  const out = { coverage: 0, rest: 0, cap: 0, missing: 0, run: 0, skills: 0, cert: 0 } as Record<CheckKind, number>;
  for (const c of checks) out[c.kind]++;
  return out;
}

/** Monday of the week a check belongs to — the cap rows are filed by week, not by day. */
export const checkHome = (c: ScheduleCheck) => (c.kind === 'cap' ? mondayOf(c.date) : c.date);
