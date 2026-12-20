/**
 * Appraisals: one row per person per cycle. The rules here are deliberately small - when a cycle exists, how
 * long probation runs, when a 90-day check-in lands, and who reviews whom - because the rest is human
 * judgement recorded by hand.
 *
 * Nothing in this file computes a rating. A band is only ever what a manager selected.
 */
export const APPRAISAL_STATUSES = ['Not started', 'Self review', 'Manager review', 'Discussed', 'Acknowledged'] as const;
export const APPRAISAL_BANDS = ['Excellent', 'Good', 'Adequate', 'Unsatisfactory'] as const;
export const APPRAISAL_KINDS = ['Annual', 'Probation', '90-day'] as const;
export const GOAL_MARKS = ['Not met', 'Partly met', 'Met', 'No goals'] as const;
export const SHIFT_NOTE_KINDS = ['Late arrival', 'No-show', 'Praise', 'Complaint', 'Extra mile'] as const;
export const STATION_LEVELS = ['Training', 'Signed off', 'Can train others'] as const;
export const STATIONS = [
  'Specialty Coffee / Barista',
  'Cocktail / Bar',
  'PIC / Keyholder',
  'POS & Cash Handling',
  'First Aid Certified',
  'Food Safety Level 2',
] as const;

export type AppraisalStatus = (typeof APPRAISAL_STATUSES)[number];

export type AppraisalRow = {
  id: string;
  staffId: string;
  cycle: string;
  kind: string;
  periodFrom: string;
  periodTo: string;
  dueDate: string;
  status: string;
  reviewerId: string;
  secondReviewerId: string;
  selfReview: string;
  selfSubmitted: string;
  band: string;
  goalMark: string;
  strengths: string;
  development: string;
  evidence: string;
  discussedOn: string;
  accomplishments: string;
  proposedGoals: string;
  acknowledgedOn: string;
  acknowledgeNote: string;
};

export type GoalRow = {
  id: string;
  appraisalId: string;
  staffId: string;
  title: string;
  dueDate: string;
  status: string;
  evidence: string;
  note: string;
};

export type StationSignoff = {
  id: string;
  staffId: string;
  station: string;
  level: string;
  assessedOn: string;
  assessedById: string;
  note: string;
};

export type ShiftNote = {
  id: string;
  staffId: string;
  date: string;
  kind: string;
  minutes: number | null;
  note: string;
  recordedById: string;
};

/**
 * A calendar-year cycle reviewed in January: the period is the year that ended, the conversation happens
 * after the peak season rather than during it, and the due date is the middle of January.
 */
export function reviewWindow(year: number) {
  return {
    cycle: String(year),
    from: `${year}-01-01`,
    to: `${year}-12-31`,
    due: `${year + 1}-01-15`,
  };
}

/** The end of probation: hire date plus the configured months (six by default, as Article 9 allows). */
export function probationEnd(hireDate: string, months = 6): string {
  if (!hireDate) return '';
  const d = new Date(`${hireDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  // Clamp to the month end: 31 Aug + 6 months is 28 Feb, not 3 March.
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d.toISOString().slice(0, 10);
}

/** Ninety days after the first shift, which is early enough for a bad fit to still be a fixable one. */
export function checkInDue(hireDate: string, days = 90): string {
  if (!hireDate) return '';
  const start = Date.parse(`${hireDate.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(start)) return '';
  return new Date(start + days * 86_400_000).toISOString().slice(0, 10);
}

/** Who answers the "(if applicable)" criteria: a manager, or a PIC running the shift. */
export function leadsTeam(person: { isManager: boolean; isPic: boolean }): boolean {
  return person.isManager || person.isPic;
}

/** Who reviews whom: a manager in the same filter group, else any active manager. '' when nobody fits. */
export function pickReviewer(
  person: { id: string; filterGroup: string },
  staff: { id: string; isManager: boolean; active: boolean; filterGroup: string }[],
): string {
  const managers = staff.filter(m => m.isManager && m.active && m.id !== person.id);
  return (managers.find(m => m.filterGroup === person.filterGroup) ?? managers[0])?.id ?? '';
}

/** A second manager, for the outcomes one person should not decide alone. */
export function pickSecondReviewer(
  person: { id: string; filterGroup: string },
  primary: string,
  staff: { id: string; isManager: boolean; active: boolean; filterGroup: string }[],
): string {
  const managers = staff.filter(m => m.isManager && m.active && m.id !== person.id && m.id !== primary);
  return (managers.find(m => m.filterGroup === person.filterGroup) ?? managers[0])?.id ?? '';
}

/** Staff who have no appraisal for a cycle yet - the bulk-creation input. */
export function missingCycle<
  S extends { id: string; active: boolean; leftOn?: string },
  T extends { staffId: string; cycle: string },
>(staff: S[], existing: T[], cycle: string): S[] {
  return staff.filter(s => s.active && !s.leftOn && !existing.some(a => a.staffId === s.id && a.cycle === cycle));
}

/**
 * People whose 90-day check-in is due within the lead window, and who have not had one. Only for people who
 * have actually started - a blank hire date is not a check-in waiting to happen.
 */
export function dueCheckIns<S extends { id: string; active: boolean; leftOn?: string; hireDate: string }>(
  staff: S[],
  existing: { staffId: string; kind: string }[],
  today: string,
  leadDays = 14,
): S[] {
  const todayMs = Date.parse(`${today.slice(0, 10)}T00:00:00Z`);
  return staff.filter(s => {
    if (!s.active || s.leftOn || !s.hireDate) return false;
    if (existing.some(a => a.staffId === s.id && a.kind === '90-day')) return false;
    const due = Date.parse(`${checkInDue(s.hireDate)}T00:00:00Z`);
    if (!Number.isFinite(due)) return false;
    const days = Math.round((due - todayMs) / 86_400_000);
    return days <= leadDays && days >= -60; // catch up on the last two months, then stop chasing
  });
}

/**
 * What the person may see. Until the review is discussed, the band and the written text are a working document:
 * they stay on the server rather than being hidden in the browser.
 */
export function sharedWithPerson<T extends { status: string; band: string; strengths: string; development: string }>(
  appraisal: T,
): T {
  const shared = appraisal.status === 'Discussed' || appraisal.status === 'Acknowledged';
  return shared ? appraisal : { ...appraisal, band: '', strengths: '', development: '' };
}

/** The person writes their side only while the cycle is theirs to write. */
export function canWriteSelfReview(status: string): boolean {
  return status === 'Self review' || status === 'Not started';
}

/** Sign-off happens after the conversation, never before it. */
export function canAcknowledge(status: string): boolean {
  return status === 'Discussed';
}

/** A Below or an Exceeds is not one manager's call: it needs a second name on it. */
export function needsSecondReviewer(band: string): boolean {
  return band === 'Excellent' || band === 'Unsatisfactory';
}

/** How many goals a review's mark covers, ignoring dropped ones. */
export function goalMarkFor<T extends { status: string }>(goals: T[]): string {
  const counted = goals.filter(g => g.status !== 'Dropped');
  if (!counted.length) return 'No goals';
  const done = counted.filter(g => g.status === 'Done').length;
  if (done === counted.length) return 'Met';
  if (done === 0) return 'Not met';
  return 'Partly met';
}
