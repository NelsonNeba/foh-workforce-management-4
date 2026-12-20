import { zite } from 'zitejs/db';
import { ZiteError } from 'zitejs/start';
import { addDays, MONTHS, monthEnd, todayIso } from './rota';
import type { AppraisalRow, GoalRow, ShiftNote, StationSignoff } from './appraisal';
import type { CriterionRow, RatingRow } from './appraisal-criteria';
import { parseAnchors } from './appraisal-criteria';
import type { AnswerRow, PromptRow } from './check-in';
import type {
  CodeKind,
  Entry,
  Holiday,
  LeaveRequest,
  LieuRow,
  RosterData,
  Settings,
  ShiftCode,
  ShiftSwap,
  SickEp,
  Staff,
  LeaveAdjustment,
  LeavePlanEntry,
  AutomationLogEntry,
} from './types';

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const asArray = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);

const PAGE = 500;
const SAFETY_STOP = 20_000;

/**
 * Reads every matching row, paging past the SDK's 500-row default and 2000-row ceiling.
 * Without this a table silently truncates and every count, balance and reminder built on
 * it is quietly wrong — the failure mode is invisible, which is the worst kind.
 */
async function readAll<T>(
  client: { findAll: (opts: Record<string, unknown>) => Promise<{ records: unknown[]; hasMore?: boolean }> },
  opts: Record<string, unknown> = {},
): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { records, hasMore } = await client.findAll({ ...opts, limit: PAGE, offset });
    out.push(...(records as T[]));
    if (!hasMore || records.length < PAGE) return out;
    if (out.length >= SAFETY_STOP) {
      console.error(`[data] readAll stopped at ${SAFETY_STOP} rows — paginate this table properly`);
      return out;
    }
  }
}

type AuthUser = { email: string; name?: string | null };

/**
 * Manager access, from the App Admins allowlist.
 *
 * Bootstrap (empty allowlist) is deliberately narrow: this app is external and publicly
 * reachable, so "first person to sign in becomes a manager" is a takeover path. A claim is
 * only honoured for ZITE_OWNER_EMAIL when that secret is set, and otherwise only while the
 * workspace still has no staff at all (a genuinely fresh workspace).
 */
export async function isAdmin(user: AuthUser, bootstrap = false) {
  const admins = await readAll<{ email?: string | null }>(zite.appAdmins);
  if (admins.some(a => a.email?.toLowerCase() === user.email.toLowerCase())) return true;
  if (!bootstrap || admins.length > 0) return false;

  const owner = (process.env.ZITE_OWNER_EMAIL ?? '').trim().toLowerCase();
  if (owner) {
    if (owner !== user.email.toLowerCase()) {
      console.error(`[auth] refused admin bootstrap for ${user.email}: not ZITE_OWNER_EMAIL`);
      return false;
    }
  } else {
    const { records } = await zite.staff.findAll({ limit: 1 });
    if (records.length > 0) {
      console.error(`[auth] refused admin bootstrap for ${user.email}: allowlist empty but staff exists`);
      return false;
    }
  }
  await zite.appAdmins.create({ record: { email: user.email.toLowerCase(), name: user.name ?? '' } });
  return true;
}

export async function requireAdmin(user: AuthUser) {
  if (!(await isAdmin(user))) throw new ZiteError('FORBIDDEN', 'This area is for managers only.');
}

export async function loadStaff(): Promise<Staff[]> {
  const records = await readAll<Record<string, unknown>>(zite.staff as never);
  return records.map(r => ({
    id: r.id as string,
    name: (r.name as string) ?? '',
    role: (r.role as string) ?? '',
    department: (r.department as string) ?? '',
    filterGroup: (r.filterGroup as string) ?? '',
    isManager: !!r.isManager,
    isPic: /PIC/i.test((r.role as string) ?? ''),
    weeklyCapDays: (r.weeklyCapDays as number) ?? 5,
    hourlyRate: (r.hourlyRate as number) ?? null,
    phoneNotes: (r.phoneNotes as string) ?? '',
    notes: (r.notes as string) ?? '',
    email: (r.email as string) ?? '',
    sortOrder: (r.sortOrder as number) ?? 0,
    patternA: r.patternA ? String(r.patternA).split('|') : [],
    patternB: r.patternB ? String(r.patternB).split('|') : [],
    active: r.active !== false,
    annualLeaveAllowance: (r.annualLeaveAllowance as number) ?? 30,
    emergencyContact: (r.emergencyContact as string) ?? '',
    skills: asArray(r.skillsCertifications as string | string[] | undefined),
    certExpiryDate: (r.certExpiryDate as string)?.slice(0, 10) ?? '',
    hireDate: (r.hireDate as string)?.slice(0, 10) ?? '',
    absenceKind: (r.absenceKind as string) ?? '',
    absenceFrom: (r.absenceFrom as string)?.slice(0, 10) ?? '',
    absenceTo: (r.absenceTo as string)?.slice(0, 10) ?? '',
    birthDate: (r.birthDate as string)?.slice(0, 10) ?? '',
    dateOfBirth: (r.dateOfBirth as string)?.slice(0, 10) ?? '',
    leftOn: (r.leftOn as string)?.slice(0, 10) ?? '',
    rosterSeen: (r.rosterSeen as string) ?? '',
  }));
}

export async function loadCodes(): Promise<ShiftCode[]> {
  const records = await readAll<Record<string, unknown>>(zite.shiftCodes as never, {
    sort: [{ field: 'sortOrder', direction: 'asc' }],
  });
  return records.map(r => ({
    id: r.id as string,
    code: (r.code as string) ?? '',
    label: (r.label as string) ?? '',
    startTime: (r.startTime as string) ?? '',
    endTime: (r.endTime as string) ?? '',
    breakMinutes: (r.breakMinutes as number) ?? 0,
    paidHours: (r.paidHours as number) ?? 0,
    colorHex: (r.colorHex as string) ?? '#eeeeee',
    isWorkingShift: !!r.isWorkingShift,
    kind: (r.kind as CodeKind) || '',
    sortOrder: (r.sortOrder as number) ?? 0,
  }));
}

export async function loadSettings(): Promise<Settings> {
  const records = await readAll<Record<string, unknown>>(zite.rosterSettings as never);
  const num = (k: string, d: number) => {
    const row = records.find(r => r.key === k);
    return typeof row?.value === 'number' ? row.value : d;
  };
  const cover: Settings['cover'] = {};
  for (const r of records) {
    const m = String(r.key ?? '').match(/^cover\.(.+)\.(weekday|weekend)$/);
    if (m) {
      cover[m[1]] ??= { weekday: 0, weekend: 0 };
      cover[m[1]][m[2] as 'weekday' | 'weekend'] = (r.value as number) ?? 0;
    }
  }
  return {
    minRestHours: num('minRestHours', 11),
    maxConsecutiveDays: num('maxConsecutiveDays', 6),
    minManagersPerDay: num('minManagersPerDay', 1),
    phLieuRate: num('phLieuRate', 1),
    phPaidHours: num('phPaidHours', 10),
    // Absent means off: shift offers stay closed until a manager switches them on.
    swapPostingEnabled: num('swapPostingEnabled', 0) === 1,
    phLieuAlert: num('phLieuAlert', 3),
    utcOffset: num('utcOffset', 4),
    cover,
  };
}

const rowToEntry = (r: Record<string, unknown>): Entry => ({
  staffId: String(r.entryKey ?? '').split('|')[0],
  date: String(r.d),
  code: String(r.shiftCode ?? ''),
  note: String(r.note ?? ''),
  publishedCode: String(r.publishedCode ?? ''),
  publishedAt: r.publishedAt ? String(r.publishedAt) : null,
});

export async function loadEntries(from: string, to: string, staffId?: string): Promise<Entry[]> {
  const out: Entry[] = [];
  for (let offset = 0; ; offset += 2000) {
    const res = await zite.sql({
      query: `SELECT "entryKey", "shiftCode", "publishedCode", "note", to_char("date", 'YYYY-MM-DD') AS d FROM "RosterEntries"
              WHERE "date" >= $1::date AND "date" <= $2::date ${staffId ? `AND "entryKey" LIKE $3` : ''}
              ORDER BY id LIMIT 2000 OFFSET ${offset}`,
      params: staffId ? [from, to, `${staffId}|%`] : [from, to],
    });
    out.push(...res.rows.map(rowToEntry));
    if (res.rows.length < 2000) break;
  }
  return out;
}

export async function loadHolidays(): Promise<Holiday[]> {
  const records = await readAll<Record<string, unknown>>(zite.publicHolidays as never, {
    sort: [{ field: 'date', direction: 'asc' }],
  });
  return records
    .filter(r => r.date)
    .map(r => ({ id: r.id as string, name: (r.name as string) ?? 'Public holiday', date: String(r.date).slice(0, 10) }));
}

export async function loadHolidayEntries(holidays: Holiday[]): Promise<Entry[]> {
  if (!holidays.length) return [];
  const out: Entry[] = [];
  for (let offset = 0; ; offset += 2000) {
    const res = await zite.sql({
      query: `SELECT "entryKey", "shiftCode", "publishedCode", "note", to_char("date", 'YYYY-MM-DD') AS d FROM "RosterEntries"
              WHERE to_char("date", 'YYYY-MM-DD') = ANY($1::text[]) ORDER BY id LIMIT 2000 OFFSET ${offset}`,
      params: [holidays.map(h => h.date)],
    });
    out.push(...res.rows.map(rowToEntry));
    if (res.rows.length < 2000) break;
  }
  return out;
}

export async function loadSick(staffId?: string): Promise<SickEp[]> {
  const records = await readAll<Record<string, unknown>>(zite.sickEpisodes as never, {
    sort: [{ field: 'fromDate', direction: 'desc' }],
    ...(staffId ? { filters: { staff: staffId } } : {}),
  });
  return records.map(r => ({
    id: r.id as string,
    staffId: first(r.staff as string | string[] | undefined),
    fromDate: (r.fromDate as string)?.slice(0, 10) ?? '',
    toDate: (r.toDate as string)?.slice(0, 10) ?? '',
    month: (r.month as string) ?? '',
    episodeKey: (r.episodeKey as string) ?? '',
    status: (r.status as string) ?? 'Pending',
    evidence: (r.evidence as string) ?? '',
    note: (r.note as string) ?? '',
    totalDays: (r.totalDays as number) ?? 0,
    certificates: ((r.certificate as { url: string; filename: string }[]) ?? []).map(a => ({
      url: a.url,
      filename: a.filename,
    })),
  }));
}

/**
 * The generated client types are snapshotted at build time, so a table created in the workspace after that
 * snapshot is reachable by name but not as a typed property. This keeps those two tables usable without
 * hand-editing generated types.
 */
function tableByName(name: string) {
  const db = zite as unknown as Record<
    string,
    { findAll: (opts: Record<string, unknown>) => Promise<{ records: unknown[]; hasMore?: boolean }> }
  >;
  const table = db[name];
  if (!table) throw new ZiteError(`Table ${name} is not available`);
  return table;
}

function writerByName(name: string) {
  const db = zite as unknown as Record<
    string,
    {
      create: (arg: { record: Record<string, unknown> }) => Promise<unknown>;
      update: (arg: { id: string; record: Record<string, unknown> }) => Promise<unknown>;
    }
  >;
  const table = db[name];
  if (!table) throw new ZiteError(`Table ${name} is not writable`);
  return table;
}

/** Inserts appraisal rows one at a time: the batch API shape varies between client versions. */
export async function loadCheckInPrompts(): Promise<PromptRow[]> {
  const records = await readAll<Record<string, unknown>>(tableByName('checkinPrompts'));
  return records
    .map(r => ({
      id: String(r.id ?? ''),
      prompt: String(r.prompt ?? ''),
      section: String(r.section ?? ''),
      order: Number(r.order ?? 0),
      definition: String(r.definition ?? ''),
    }))
    .sort((a, b) => a.order - b.order);
}

export async function loadCheckInAnswers(): Promise<AnswerRow[]> {
  const records = await readAll<Record<string, unknown>>(tableByName('checkinAnswers'));
  return records.map(r => ({
    id: String(r.id ?? ''),
    appraisalId: first(r.appraisal as string | string[] | undefined),
    staffId: first(r.staff as string | string[] | undefined),
    promptId: first(r.prompt as string | string[] | undefined),
    employeeRating: typeof r.employeeRating === 'number' ? r.employeeRating : null,
    supervisorRating: typeof r.supervisorRating === 'number' ? r.supervisorRating : null,
    employeeComment: String(r.employeeComment ?? ''),
    supervisorComment: String(r.supervisorComment ?? ''),
  }));
}

export async function insertCheckInAnswer(record: Record<string, unknown>) {
  await writerByName('checkinAnswers').create({ record });
}

export async function updateCheckInAnswer(id: string, record: Record<string, unknown>) {
  await writerByName('checkinAnswers').update({ id, record });
}

export async function loadCriteria(): Promise<CriterionRow[]> {
  const records = await readAll<Record<string, unknown>>(tableByName('appraisalCriteria'));
  return records
    .map(r => ({
      id: String(r.id ?? ''),
      criterion: String(r.criterion ?? ''),
      section: String(r.section ?? ''),
      category: String(r.category ?? ''),
      order: Number(r.order ?? 0),
      managerOnly: r.managerOnly === true,
      anchors: parseAnchors(String(r.anchors ?? '')),
    }))
    .sort((a, b) => a.order - b.order);
}

export async function loadRatings(): Promise<RatingRow[]> {
  const records = await readAll<Record<string, unknown>>(tableByName('appraisalRatings'));
  return records.map(r => ({
    id: String(r.id ?? ''),
    appraisalId: first(r.appraisal as string | string[] | undefined),
    staffId: first(r.staff as string | string[] | undefined),
    criterionId: first(r.criterion as string | string[] | undefined),
    level: String(r.level ?? ''),
    comment: String(r.comment ?? ''),
  }));
}

export async function insertRating(record: Record<string, unknown>) {
  await writerByName('appraisalRatings').create({ record });
}

export async function updateRating(id: string, record: Record<string, unknown>) {
  await writerByName('appraisalRatings').update({ id, record });
}

export async function loadStationSignoffs(): Promise<StationSignoff[]> {
  const records = await readAll<Record<string, unknown>>(tableByName('stationSignoffs'));
  return records.map(r => ({
    id: String(r.id ?? ''),
    staffId: first(r.staff as string | string[] | undefined),
    station: String(r.station ?? ''),
    level: String(r.level ?? ''),
    assessedOn: String(r.assessedOn ?? '').slice(0, 10),
    assessedById: first(r.assessedBy as string | string[] | undefined),
    note: String(r.note ?? ''),
  }));
}

export async function loadShiftNotes(): Promise<ShiftNote[]> {
  const records = await readAll<Record<string, unknown>>(tableByName('shiftNotes'));
  return records.map(r => ({
    id: String(r.id ?? ''),
    staffId: first(r.staff as string | string[] | undefined),
    date: String(r.date ?? '').slice(0, 10),
    kind: String(r.kind ?? ''),
    minutes: typeof r.minutes === 'number' ? r.minutes : null,
    note: String(r.note ?? ''),
    recordedById: first(r.recordedBy as string | string[] | undefined),
  }));
}

export async function insertStationSignoff(record: Record<string, unknown>) {
  await writerByName('stationSignoffs').create({ record });
}

export async function insertShiftNote(record: Record<string, unknown>) {
  await writerByName('shiftNotes').create({ record });
}

export async function insertGoal(record: Record<string, unknown>) {
  await writerByName('reviewGoals').create({ record });
}

export async function updateGoal(id: string, record: Record<string, unknown>) {
  await writerByName('reviewGoals').update({ id, record });
}

export async function insertAppraisals(records: Record<string, unknown>[]) {
  for (const record of records) await writerByName('appraisals').create({ record });
}

export async function updateAppraisal(id: string, record: Record<string, unknown>) {
  await writerByName('appraisals').update({ id, record });
}

export async function loadAppraisals(): Promise<AppraisalRow[]> {
  const records = await readAll<Record<string, unknown>>(tableByName('appraisals'));
  return records.map(r => ({
    id: String(r.id ?? ''),
    staffId: first(r.staff as string | string[] | undefined),
    cycle: String(r.cycle ?? ''),
    kind: String(r.kind ?? 'Annual'),
    periodFrom: String(r.periodFrom ?? '').slice(0, 10),
    periodTo: String(r.periodTo ?? '').slice(0, 10),
    dueDate: String(r.dueDate ?? '').slice(0, 10),
    status: String(r.status ?? 'Not started'),
    reviewerId: first(r.reviewer as string | string[] | undefined),
    secondReviewerId: first(r.secondReviewer as string | string[] | undefined),
    selfReview: String(r.selfReview ?? ''),
    selfSubmitted: String(r.selfSubmitted ?? '').slice(0, 10),
    band: String(r.band ?? ''),
    goalMark: String(r.goalMark ?? ''),
    strengths: String(r.strengths ?? ''),
    development: String(r.development ?? ''),
    evidence: String(r.evidence ?? ''),
    discussedOn: String(r.discussedOn ?? '').slice(0, 10),
    accomplishments: String(r.accomplishments ?? ''),
    proposedGoals: String(r.proposedGoals ?? ''),
    acknowledgedOn: String(r.acknowledgedOn ?? '').slice(0, 10),
    acknowledgeNote: String(r.acknowledgeNote ?? ''),
  }));
}

export async function loadGoals(): Promise<GoalRow[]> {
  const records = await readAll<Record<string, unknown>>(tableByName('reviewGoals'));
  return records.map(r => ({
    id: String(r.id ?? ''),
    appraisalId: first(r.appraisal as string | string[] | undefined),
    staffId: first(r.staff as string | string[] | undefined),
    title: String(r.title ?? ''),
    dueDate: String(r.dueDate ?? '').slice(0, 10),
    status: String(r.status ?? 'Open'),
    evidence: String(r.evidence ?? ''),
    note: String(r.note ?? ''),
  }));
}

export async function loadLieu(staffId?: string): Promise<LieuRow[]> {
  const records = await readAll<Record<string, unknown>>(
    zite.lieuLedger as never,
    staffId ? { filters: { staff: staffId } } : {},
  );
  return records.map(r => ({
    id: r.id as string,
    staffId: first(r.staff as string | string[] | undefined),
    date: (r.date as string)?.slice(0, 10) ?? '',
    type: (r.type as string) ?? 'PH adjustment',
    amount: (r.amount as number) ?? 0,
    description: (r.description as string) ?? '',
  }));
}

export async function loadSwaps(): Promise<ShiftSwap[]> {
  const records = await readAll<Record<string, unknown>>(zite.shiftSwaps as never, {
    sort: [{ field: 'requesterDate', direction: 'asc' }],
  });
  return records.map(r => ({
    id: r.id as string,
    summary: (r.summary as string) ?? '',
    type: (r.type as string) ?? 'Open Shift',
    status: (r.status as string) ?? 'Open',
    requesterId: first(r.requester as string | string[] | undefined),
    requesterDate: (r.requesterDate as string)?.slice(0, 10) ?? '',
    requesterShiftCode: (r.requesterShiftCode as string) ?? '',
    targetStaffId: first(r.targetStaff as string | string[] | undefined),
    targetDate: (r.targetDate as string)?.slice(0, 10) ?? '',
    targetShiftCode: (r.targetShiftCode as string) ?? '',
    note: (r.note as string) ?? '',
  }));
}

export async function loadLeaveRequests(staffId?: string): Promise<LeaveRequest[]> {
  const records = await readAll<Record<string, unknown>>(zite.leaveRequests as never, {
    sort: [{ field: 'fromDate', direction: 'desc' }],
    ...(staffId ? { filters: { staff: staffId } } : {}),
  });
  return records.map(r => ({
    id: r.id as string,
    summary: (r.summary as string) ?? '',
    staffId: first(r.staff as string | string[] | undefined),
    fromDate: (r.fromDate as string)?.slice(0, 10) ?? '',
    toDate: (r.toDate as string)?.slice(0, 10) ?? '',
    leaveType: (r.leaveType as string) ?? 'Annual Vacation',
    totalDays: (r.totalDays as number) ?? 0,
    status: (r.status as string) ?? 'Pending',
    reason: (r.reason as string) ?? '',
  }));
}

/**
 * The last run of each automation, for the Setup checklist. Deliberately a bounded window: reading the
 * whole log put ~140 KB a year into RosterData, which is the payload every schedule page load ships to
 * the browser. A 120-row window covers ~7 weeks, far more than any automation's cadence.
 */
export async function loadAutomationHealth(): Promise<AutomationLogEntry[]> {
  const records = (
    await zite.automationLog.findAll({
      limit: 120,
      sort: [{ field: 'ran', direction: 'desc' }],
    })
  ).records as Record<string, unknown>[];
  const rows = records.map(r => ({
    id: r.id as string,
    automation: (r.automation as string) ?? '',
    ran: (r.ran as string) ?? '',
    sent: (r.sent as number) ?? 0,
    failed: (r.failed as number) ?? 0,
    note: (r.note as string) ?? '',
  }));
  const latest = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const prev = latest.get(row.automation);
    if (!prev || row.ran > prev.ran) latest.set(row.automation, row);
  }
  return [...latest.values()].sort((a, b) => a.automation.localeCompare(b.automation));
}

export async function loadLeavePlan(): Promise<LeavePlanEntry[]> {
  const records = await readAll<Record<string, unknown>>(zite.leavePlan as never, {
    sort: [{ field: 'month', direction: 'asc' }],
  });
  return records.map(r => ({
    id: r.id as string,
    staffId: first(r.staff as string | string[] | undefined),
    month: (r.month as string) ?? '',
    days: typeof r.days === 'number' ? r.days : null,
    note: (r.note as string) ?? '',
  }));
}

export async function loadLeaveAdjustments(staffId?: string): Promise<LeaveAdjustment[]> {
  const records = await readAll<Record<string, unknown>>(
    zite.leaveAdjustments as never,
    staffId ? { filters: { staff: staffId } } : {},
  );
  return records.map(r => ({
    id: r.id as string,
    description: (r.description as string) ?? '',
    staffId: first(r.staff as string | string[] | undefined),
    date: (r.date as string)?.slice(0, 10) ?? '',
    type: (r.type as string) ?? 'Correction',
    days: (r.days as number) ?? 0,
    note: (r.note as string) ?? '',
  }));
}

/**
 * Everything the master schedule draws, in one request: reference tables, the month, and the panels under it.
 *
 * Split apart it used to be three endpoints, and each invocation has its own fixed cost - measured at ~120 ms
 * on a warm backend and over a second on a cold one - so one request is worth more than a narrow payload.
 */
/**
 * Copy drafted codes onto the published ones for a date range. The staff portal reads the published
 * copy, so nothing a manager edits reaches a phone until this runs over the range they edited.
 */
/** How many cells across the whole roster differ from what staff can see. */
export async function unpublishedPending(): Promise<{ pending: number; oldest: string | null }> {
  const res = await zite.sql({
    query: `SELECT count(*)::int AS n, min(to_char("date", 'YYYY-MM-DD')) AS oldest
            FROM "RosterEntries" WHERE "publishedCode" IS DISTINCT FROM "shiftCode"`,
  });
  const row = (res.rows[0] ?? {}) as { n?: number; oldest?: string | null };
  return { pending: Number(row.n ?? 0), oldest: row.oldest ?? null };
}

/** What a publish would change, across the whole roster — the review dialog's numbers. */
export async function pendingPublishSummary(): Promise<{
  shifts: number;
  days: number;
  from: string | null;
  to: string | null;
  /** One id per person with at least one unpublished cell. */
  staffIds: string[];
}> {
  const res = await zite.sql({
    query: `SELECT count(*)::int AS shifts,
                   count(DISTINCT to_char("date", 'YYYY-MM-DD'))::int AS days,
                   min(to_char("date", 'YYYY-MM-DD')) AS first_day,
                   max(to_char("date", 'YYYY-MM-DD')) AS last_day
            FROM "RosterEntries" WHERE "publishedCode" IS DISTINCT FROM "shiftCode"`,
  });
  const row = (res.rows[0] ?? {}) as { shifts?: number; days?: number; first_day?: string | null; last_day?: string | null };
  // Who is affected, not only how much: one row per person, so the set is bounded by headcount.
  const who = await zite.sql({
    query: `SELECT DISTINCT split_part("entryKey", '|', 1) AS staff_id
            FROM "RosterEntries" WHERE "publishedCode" IS DISTINCT FROM "shiftCode"`,
  });
  return {
    shifts: Number(row.shifts ?? 0),
    days: Number(row.days ?? 0),
    from: row.first_day ?? null,
    to: row.last_day ?? null,
    staffIds: who.rows.map(r => String((r as { staff_id: string }).staff_id)),
  };
}

/** Publish every pending cell, wherever it sits — not just the month on screen. */
export async function publishAllPending(editorEmail?: string) {
  const out: { entryKey: string; d: string; shiftCode: string; note: string; staff: string[] }[] = [];
  for (let offset = 0; ; offset += 2000) {
    const res = await zite.sql({
      query: `SELECT "entryKey", "shiftCode", "note", to_char("date", 'YYYY-MM-DD') AS d, "staff"
              FROM "RosterEntries" WHERE "publishedCode" IS DISTINCT FROM "shiftCode"
              ORDER BY "date" LIMIT 2000 OFFSET ${offset}`,
    });
    out.push(...(res.rows as { entryKey: string; d: string; shiftCode: string; note: string; staff: string[] }[]));
    if (res.rows.length < 2000) break;
  }
  if (!out.length) return { published: 0 };
  const stamp = new Date().toISOString();
  const records = out.map(r => ({
    entryKey: r.entryKey,
    date: r.d,
    shiftCode: r.shiftCode ?? '',
    note: r.note ?? '',
    staff: r.staff,
    publishedCode: r.shiftCode ?? '',
    publishedAt: stamp,
    ...(editorEmail ? { lastEditor: editorEmail } : {}),
  }));
  for (let i = 0; i < records.length; i += 100) {
    await zite.rosterEntries.bulkCreate({ records: records.slice(i, i + 100), matchOn: ['entryKey'] } as never);
  }
  return { published: records.length };
}

export async function publishEntries(from: string, to: string, editorEmail?: string) {
  const entries = await loadEntries(from, to);
  const pending = entries.filter(e => (e.publishedCode ?? '') !== e.code);
  if (!pending.length) return { published: 0, from, to };
  const stamp = new Date().toISOString();
  const records = pending.map(e => ({
    entryKey: `${e.staffId}|${e.date}`,
    date: e.date,
    shiftCode: e.code,
    note: e.note ?? '',
    staff: [e.staffId],
    publishedCode: e.code,
    publishedAt: stamp,
    ...(editorEmail ? { lastEditor: editorEmail } : {}),
  }));
  for (let i = 0; i < records.length; i += 100) {
    await zite.rosterEntries.bulkCreate({ records: records.slice(i, i + 100), matchOn: ['entryKey'] } as never);
  }
  return { published: records.length, from, to };
}

export async function loadScheduleData(from: string, to: string) {
  const [staff, codes, settings, holidays, entries, leavePlan, leaveRequests] = await Promise.all([
    loadStaff(),
    loadCodes(),
    loadSettings(),
    loadHolidays(),
    loadEntries(from, to),
    loadLeavePlan(),
    loadLeaveRequests(),
  ]);
  const holidayEntries = await loadHolidayEntries(holidays);
  const unpublished = await unpublishedPending();
  return {
    refs: { staff, codes, settings, holidays, holidayEntries },
    grid: { entries, leavePlan },
    side: { leaveRequests, unpublished },
  };
}

export async function loadRosterData(from: string, to: string): Promise<RosterData> {
  const [staff, codes, settings, entries, holidays, sick, lieu, swaps, leaveRequests, leaveAdjustments, leavePlan] =
    await Promise.all([
      loadStaff(),
      loadCodes(),
      loadSettings(),
      loadEntries(from, to),
      loadHolidays(),
      loadSick(),
      loadLieu(),
      loadSwaps(),
      loadLeaveRequests(),
      loadLeaveAdjustments(),
      loadLeavePlan(),
    ]);
  const holidayEntries = await loadHolidayEntries(holidays);
  return {
    staff,
    codes,
    settings,
    entries,
    holidayEntries,
    holidays,
    sick,
    lieu,
    swaps,
    leaveRequests,
    leaveAdjustments,
    leavePlan,
  };
}

/** The Day Board needs the roster grid and approval queue, not the absence/pay reports. */
export async function loadDayBoardData(from: string, to: string): Promise<RosterData> {
  const [staff, codes, settings, entries, holidays, leaveRequests] = await Promise.all([
    loadStaff(),
    loadCodes(),
    loadSettings(),
    loadEntries(from, to),
    loadHolidays(),
    loadLeaveRequests(),
  ]);
  return {
    staff, codes, settings, entries, holidays, leaveRequests,
    holidayEntries: [], sick: [], lieu: [], swaps: [], leaveAdjustments: [], leavePlan: [],
  };
}

export type RosterChangeRow = {
  id: string;
  staffId: string;
  date: string;
  fromCode: string;
  toCode: string;
  at: string;
};

/** The change log exists only once the schema has reached the generated client; degrade to nothing. */
function changesClient():
  { findAll: (a: unknown) => Promise<{ records: unknown[] }>; create: (a: unknown) => Promise<unknown> } | undefined {
  return (zite as unknown as { rosterChanges?: never }).rosterChanges;
}

export async function loadRosterChanges(staffId: string, sinceIso: string, limit = 40): Promise<RosterChangeRow[]> {
  const tbl = changesClient();
  if (!tbl) return [];
  const { records } = await tbl.findAll({ limit: 200 });
  return (records as Record<string, unknown>[])
    .map(r => ({
      id: String(r.id),
      staffId: String(r.staffId ?? ''),
      date: String(r.date ?? '').slice(0, 10),
      fromCode: String(r.fromCode ?? ''),
      toCode: String(r.toCode ?? ''),
      at: String(r.atStamp ?? ''),
    }))
    .filter(r => r.staffId === staffId && r.date && r.at > sinceIso)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
}

export async function upsertEntries(
  entries: { staffId: string; date: string; code: string; note?: string }[],
  editorEmail?: string,
) {
  if (!entries.length) return;
  const records = entries.map(e => ({
    entryKey: `${e.staffId}|${e.date}`,
    staff: [e.staffId],
    date: e.date,
    shiftCode: e.code,
    ...(e.note !== undefined ? { note: e.note } : {}),
    ...(editorEmail ? { lastEditor: editorEmail } : {}),
  }));
  // Read what the cells said before this write, so a change can be reported to the person it moves.
  const log = changesClient();
  const before = new Map<string, string>();
  if (log) {
    const dates = [...new Set(entries.map(e => e.date))].sort();
    for (const e of await loadEntries(dates[0], dates[dates.length - 1])) before.set(`${e.staffId}|${e.date}`, e.code);
  }

  for (let i = 0; i < records.length; i += 100) {
    await zite.rosterEntries.bulkCreate({ records: records.slice(i, i + 100), matchOn: ['entryKey'] });
  }

  if (log) {
    // Only near-term, genuine replacements: a draft backfilled into an empty month is not a change to
    // someone's shift, and logging it would bury the ones that matter.
    const now = new Date();
    const stamp = now.toISOString();
    const near = (d: string) =>
      d >= new Date(now.getTime() - 7 * 86400000).toISOString().slice(0, 10) &&
      d <= new Date(now.getTime() + 45 * 86400000).toISOString().slice(0, 10);
    const moved = entries.filter(e => {
      const old = before.get(`${e.staffId}|${e.date}`);
      return old && old !== e.code && near(e.date);
    });
    for (const e of moved.slice(0, 50)) {
      const old = before.get(`${e.staffId}|${e.date}`) as string;
      await log.create({
        record: {
          summary: `${e.staffId} · ${e.date} · ${old} -> ${e.code}`,
          staffId: e.staffId,
          date: e.date,
          fromCode: old,
          toCode: e.code,
          atStamp: stamp,
          by: editorEmail ?? '',
        },
      });
    }
  }

  // Auto-sync PH (lieu day taken) entries with the Lieu Ledger.
  // Only rows this sync created itself ('Auto-synced from roster') are ever removed, so a
  // hand-entered ledger row is never destroyed because a cell was cleared or re-coded.
  const existingLieu = await readAll<Record<string, unknown>>(zite.lieuLedger as never, { filters: { type: 'PH taken' } });
  const byKey = new Map<string, { id: string; auto: boolean }>();
  for (const l of existingLieu) {
    const sid = first(l.staff as string | string[] | undefined);
    const d = (l.date as string)?.slice(0, 10) ?? '';
    if (!sid || !d) continue;
    byKey.set(`${sid}|${d}`, { id: l.id as string, auto: /Auto-synced from roster/i.test(String(l.description ?? '')) });
  }

  const touched = new Set(entries.map(e => `${e.staffId}|${e.date}`));
  // Only a PH cell on a date that is NOT a public holiday is a lieu day being spent. A PH painted on the
  // holiday itself used to create a "PH taken" row as well, quietly charging the person a day they never took.
  const holidayDates = new Set((await loadHolidays()).map(h => h.date));
  const phEntries = new Map(
    entries.filter(e => e.code === 'PH' && !holidayDates.has(e.date)).map(e => [`${e.staffId}|${e.date}`, e.staffId]),
  );
  const staffMap = new Map<string, string>();
  if (phEntries.size > 0) {
    for (const s of await loadStaff()) staffMap.set(s.id, s.name);
  }

  const toCreate: { staff: string[]; date: string; type: 'PH taken'; amount: number; description: string }[] = [];
  const toDeleteIds: string[] = [];

  for (const key of touched) {
    const existing = byKey.get(key);
    if (phEntries.has(key)) {
      if (!existing) {
        const [staffId, date] = key.split('|');
        toCreate.push({
          staff: [staffId],
          date,
          type: 'PH taken',
          amount: 1,
          description: `${staffMap.get(staffId) ?? 'Staff'} · PH taken · Auto-synced from roster`,
        });
      }
    } else if (existing?.auto) {
      toDeleteIds.push(existing.id);
    }
  }

  for (let i = 0; i < toCreate.length; i += 100) {
    await zite.lieuLedger.bulkCreate({ records: toCreate.slice(i, i + 100) });
  }
  for (let i = 0; i < toDeleteIds.length; i += 25) {
    for (const id of toDeleteIds.slice(i, i + 25)) await zite.lieuLedger.delete({ id });
  }
}

/** Splits an episode at month ends: one row per calendar month. */
export function splitByMonth(from: string, to: string) {
  const parts: { from: string; to: string; month: string; days: number }[] = [];
  let cur = from;
  while (cur <= to) {
    const partTo = monthEnd(cur.slice(0, 7)) < to ? monthEnd(cur.slice(0, 7)) : to;
    parts.push({
      from: cur,
      to: partTo,
      month: `${MONTHS[Number(cur.slice(5, 7)) - 1]} ${cur.slice(0, 4)}`,
      days: countDaysInclusive(cur, partTo),
    });
    cur = addDays(partTo, 1);
  }
  return parts;
}

export function countDaysInclusive(from: string, to: string) {
  return Math.max(1, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1);
}

/** Venue-local "today", from the configured UTC offset rather than a hardcoded +4. */
export async function venueToday() {
  const settings = await loadSettings();
  return todayIso(settings.utcOffset);
}

export async function findStaffByEmail(email: string) {
  const staff = await loadStaff();
  return staff.find(s => s.email && s.email.toLowerCase() === email.toLowerCase()) ?? null;
}
