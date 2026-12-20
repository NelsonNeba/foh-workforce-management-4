import { z } from 'zod';
import { summarizePending } from './publish-summary';
import { overview } from './team-overview';
import { signedInFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { loadDeployments, replaceDeployments } from './deployments.server';
import { stationOf } from './stations';
import type { Holder } from './deployments';
import { ZitePdf } from 'zitejs/pdf';
import { appraisalHtml } from './appraisal-pdf.server';
import {
  countDaysInclusive,
  findStaffByEmail,
  isAdmin,
  loadCodes,
  loadDayBoardData,
  loadEntries,
  loadHolidayEntries,
  loadHolidays,
  loadLeaveAdjustments,
  loadLeaveRequests,
  loadLieu,
  loadRosterData,
  loadSettings,
  loadSick,
  loadStaff,
  loadSwaps,
  pendingPublishSummary,
  publishAllPending,
  requireAdmin,
  splitByMonth,
  unpublishedPending,
  upsertEntries,
  venueToday,
} from './data.server';
import {
  absenceOn,
  addDays,
  awayOn,
  awayText,
  computeLieu,
  hoursForCode,
  isPendingOff,
  mondayOf,
  paidHoursIn,
  PENDING_OFF,
  rangeDays,
  Rota,
  todayIso,
  unknownCodes,
} from './rota';
import { ABSENCE_KINDS, CODE_KINDS, LEAVE_ADJUSTMENT_TYPES, LEAVE_TYPES } from './types';
import { bookableFor, findOverlap, LEAVE_DEFAULT_DAYS, summarizeAnnualLeave, workingDaysBetween } from './leave';
import { notifyLeaveDecision, notifySwapDecision } from './notify.server';
import { checkPlan } from './leave-plan';
import { chargedDays, collectWarnings, holidaySet } from './warnings';
import {
  insertAppraisals,
  loadAppraisals,
  loadAutomationHealth,
  loadGoals,
  loadLeavePlan,
  loadRosterChanges,
  loadScheduleData,
  updateAppraisal,
} from './data.server';
import {
  canAcknowledge,
  canWriteSelfReview,
  checkInDue,
  dueCheckIns,
  leadsTeam,
  missingCycle,
  needsSecondReviewer,
  pickReviewer,
  pickSecondReviewer,
  reviewWindow,
  sharedWithPerson,
} from './appraisal';
import { levelsFor, overallPerformance, ratingSummary, visibleCriteria } from './appraisal-criteria';
import {
  insertGoal,
  insertRating,
  insertShiftNote,
  insertStationSignoff,
  loadCriteria,
  loadRatings,
  loadShiftNotes,
  loadStationSignoffs,
  updateGoal,
  updateRating,
} from './data.server';
import { insertCheckInAnswer, loadCheckInAnswers, loadCheckInPrompts, updateCheckInAnswer } from './data.server';
import { canEditSide, mergeAnswer } from './check-in';
import { buildEvidence } from './appraisal-evidence';

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const getMe = signedInFn({
  method: 'GET',
  description: 'Who is signed in: manager access and linked staff profile',
}).handler(async ({ context }) => {
  const [admin, staff, settings] = await Promise.all([
    isAdmin(context.user, true),
    findStaffByEmail(context.user.email),
    loadSettings(),
  ]);
  // utcOffset travels with the identity so the browser can use the same "today" as the server.
  return {
    isAdmin: admin,
    staffId: staff?.id ?? null,
    staffName: staff?.name ?? null,
    email: context.user.email,
    utcOffset: settings.utcOffset,
  };
});

export const getRosterData = signedInFn({
  method: 'GET',
  description: 'Loads staff, codes, rules, leave and roster entries for a date range',
})
  .validator(z.object({ from: iso, to: iso }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    if (data.to < data.from) throw new ZiteError('BAD_REQUEST', 'The end date is before the start date.');
    if (countDaysInclusive(data.from, data.to) > 400) {
      throw new ZiteError('BAD_REQUEST', 'Request at most 400 days at a time.');
    }
    return loadRosterData(data.from, data.to);
  });

export const getDayBoardData = signedInFn({
  method: 'GET',
  description: 'Loads the Day Board roster and approval queue',
})
  .validator(z.object({ from: iso, to: iso }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    if (data.to < data.from) throw new ZiteError('BAD_REQUEST', 'The end date is before the start date.');
    if (countDaysInclusive(data.from, data.to) > 400) {
      throw new ZiteError('BAD_REQUEST', 'Request at most 400 days at a time.');
    }
    return loadDayBoardData(data.from, data.to);
  });

export const getScheduleData = signedInFn({
  method: 'GET',
  description: 'Everything the master schedule draws, in one request',
})
  .validator(z.object({ from: iso, to: iso }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    if (data.to < data.from) throw new ZiteError('BAD_REQUEST', 'The end date is before the start date.');
    if (countDaysInclusive(data.from, data.to) > 400) {
      throw new ZiteError('BAD_REQUEST', 'Request at most 400 days at a time.');
    }
    return loadScheduleData(data.from, data.to);
  });

export const saveEntries = signedInFn({ method: 'POST', description: 'Sets shift codes on the master schedule' })
  .validator(
    z.object({
      entries: z
        .array(z.object({ staffId: z.string(), date: iso, code: z.string(), note: z.string().optional() }))
        .max(3000),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const known = new Set((await loadCodes()).map(c => c.code));
    const unknown = unknownCodes(
      data.entries.map(e => e.code),
      known,
    );
    if (unknown.length > 0) {
      throw new ZiteError(
        'BAD_REQUEST',
        `Unknown shift code: ${unknown.slice(0, 4).join(', ')}. Reload the page - a code may have been deleted while this one was open.`,
      );
    }
    await upsertEntries(data.entries, context.user.email);
    // The warnings are computed on the client from the month it already holds. Rebuilding the whole
    // roster here meant a second twelve-table read on every single cell edit.
    // The count staff-facing pending work, returned with every write so the badge never has to
    // guess from a delta.
    const unpublished = await unpublishedPending();
    return { saved: data.entries.length, unpublished };
  });

export const previewPublish = signedInFn({
  method: 'GET',
  description: 'What publishing would change, across the whole roster',
}).handler(async ({ context }) => {
  await requireAdmin(context.user);
  const [base, staff] = await Promise.all([pendingPublishSummary(), loadStaff()]);
  return summarizePending(
    base,
    staff.map(s => ({ id: s.id, department: s.department })),
  );
});

export const publishRoster = signedInFn({
  method: 'POST',
  description: 'Publishes every changed shift to the staff portal',
}).handler(async ({ context }) => {
  await requireAdmin(context.user);
  return publishAllPending(context.user.email);
});

const staffInput = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  role: z.string(),
  department: z.string(),
  filterGroup: z.string(),
  isManager: z.boolean(),
  weeklyCapDays: z.number().min(1).max(7),
  hourlyRate: z.number().nullable(),
  phoneNotes: z.string(),
  notes: z.string(),
  email: z.string(),
  sortOrder: z.number(),
  patternA: z.array(z.string()),
  patternB: z.array(z.string()),
  active: z.boolean(),
  annualLeaveAllowance: z.number().min(0).max(365).optional(),
  emergencyContact: z.string().optional(),
  skills: z.array(z.string()).optional(),
  certExpiryDate: z.string().optional(),
  hireDate: z.string().optional(),
  absenceKind: z.string().optional(),
  absenceFrom: z.string().optional(),
  absenceTo: z.string().optional(),
  birthDate: z.string().optional(),
  dateOfBirth: z.string().optional(),
  leftOn: z.string().optional(),
});

export const saveStaff = signedInFn({
  method: 'POST',
  description: 'Creates or updates a staff profile including skills, leave allowance and profile details',
})
  .validator(staffInput)
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const {
      id,
      patternA,
      patternB,
      hourlyRate,
      skills,
      certExpiryDate,
      hireDate,
      annualLeaveAllowance,
      emergencyContact,
      absenceKind,
      absenceFrom,
      absenceTo,
      birthDate,
      dateOfBirth,
      leftOn,
      ...rest
    } = data;
    const record = {
      ...rest,
      hourlyRate: hourlyRate ?? undefined,
      patternA: patternA.some(Boolean) ? patternA.join('|') : '',
      patternB: patternB.some(Boolean) ? patternB.join('|') : '',
      annualLeaveAllowance: annualLeaveAllowance ?? 30,
      emergencyContact: emergencyContact ?? '',
      skillsCertifications: skills ?? [],
      certExpiryDate: certExpiryDate || undefined,
      hireDate: hireDate || undefined,
      absenceKind: absenceKind || undefined,
      absenceFrom: absenceFrom || undefined,
      absenceTo: absenceTo || undefined,
      birthDate: birthDate || undefined,
      dateOfBirth: dateOfBirth || undefined,
      leftOn: leftOn || undefined,
    };
    if (id) await zite.staff.update({ id, record });
    else await zite.staff.create({ record });
  });

export const deleteStaff = signedInFn({ method: 'POST', description: 'Removes a staff member' })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    await zite.staff.delete({ id: data.id });
  });

export const saveShiftCode = signedInFn({ method: 'POST', description: 'Creates or updates a shift or status code' })
  .validator(
    z.object({
      id: z.string().optional(),
      code: z.string().min(1),
      label: z.string(),
      startTime: z.string(),
      endTime: z.string(),
      breakMinutes: z.number(),
      paidHours: z.number(),
      colorHex: z.string(),
      isWorkingShift: z.boolean(),
      kind: z.enum(CODE_KINDS),
      sortOrder: z.number(),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const { id, ...rest } = data;
    // The kind is authoritative: a non-working kind can never keep isWorkingShift true, which is
    // how a code used to drift between the two and change what every absence rule thought.
    // Hours are derived from the times, break included, so a code cannot print hours its clock does not have.
    const isWorkingShift = rest.kind === 'Working';
    const record = { ...rest, isWorkingShift, paidHours: hoursForCode({ ...rest, isWorkingShift }) };
    if (id) await zite.shiftCodes.update({ id, record });
    else await zite.shiftCodes.create({ record });
  });

export const deleteShiftCode = signedInFn({ method: 'POST', description: 'Removes a shift code' })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    await zite.shiftCodes.delete({ id: data.id });
  });

export const saveSettings = signedInFn({ method: 'POST', description: 'Saves rest rules, caps and minimum cover targets' })
  .validator(z.object({ values: z.record(z.string(), z.number()) }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    await zite.rosterSettings.bulkCreate({
      records: Object.entries(data.values).map(([key, value]) => ({ key, value })),
      matchOn: ['key'],
    });
  });

/**
 * A holiday is a rota change, not only a calendar row. Declaring one paints PH on every active person
 * for that date; removing one takes PH off again, and touches nothing else. Without this the calendar
 * said "holiday" while the grid had no PH cells, so nobody earned lieu for it.
 */
async function paintHoliday(dates: string[], email: string) {
  const unique = [...new Set(dates.filter(Boolean))];
  if (unique.length === 0) return;
  const codes = await loadCodes();
  if (!codes.some(c => c.code === 'PH')) return;
  const staff = (await loadStaff()).filter(s => s.active);
  if (staff.length === 0) return;
  await upsertEntries(
    unique.flatMap(d => staff.map(s => ({ staffId: s.id, date: d, code: 'PH', note: 'Public holiday' }))),
    email,
  );
}

async function clearHoliday(date: string, email: string) {
  const existing = await loadEntries(date, date);
  const ph = existing.filter(e => e.code === 'PH');
  if (ph.length === 0) return;
  await upsertEntries(
    ph.map(e => ({ staffId: e.staffId, date: e.date, code: 'Off', note: 'Public holiday removed' })),
    email,
  );
}

export const saveHoliday = signedInFn({ method: 'POST', description: 'Adds or edits a public holiday' })
  .validator(z.object({ id: z.string().optional(), name: z.string().min(1), date: iso }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const { id, ...record } = data;
    if (id) await zite.publicHolidays.update({ id, record });
    else await zite.publicHolidays.create({ record });
    // Declaring a holiday is also a rota change: PH goes on every active person for that date.
    if (typeof record.date === 'string' && record.date) await paintHoliday([record.date.slice(0, 10)], context.user.email);
  });

export const importHolidays = signedInFn({
  method: 'POST',
  description: 'Adds or renames public holidays from a pasted list',
})
  .validator(
    z.object({
      rows: z
        .array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), name: z.string().min(1).max(80) }))
        .min(1)
        .max(365),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    // Keyed on the date, so pasting last year's list again renames rather than duplicates.
    const existing = new Map((await loadHolidays()).map(h => [h.date, h]));
    let created = 0;
    let updated = 0;
    for (const row of data.rows) {
      const hit = existing.get(row.date);
      if (hit) {
        if (hit.name !== row.name) {
          await zite.publicHolidays.update({ id: hit.id, record: { name: row.name } });
          updated += 1;
        }
      } else {
        await zite.publicHolidays.create({ record: { name: row.name, date: row.date } });
        created += 1;
      }
    }
    if (created > 0)
      await paintHoliday(
        data.rows.map(r => r.date),
        context.user.email,
      );
    return { created, updated };
  });

/**
 * F6: a country's public holidays from Nager.Date, instead of typing dates by hand. Re-running is
 * safe (a date already on the calendar is left alone), and a country the service does not cover
 * comes back as a plain reason rather than a silent zero.
 */
export const importHolidaysFromCountry = signedInFn({
  method: 'POST',
  description: "Fetches a country's public holidays from Nager.Date and adds the ones missing",
})
  .validator(z.object({ country: z.string().regex(/^[A-Z]{2}$/), year: z.number().int().min(2000).max(2100) }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const res = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${data.year}/${data.country}`, {
      headers: { accept: 'application/json' },
    });
    if (res.status === 204) {
      return {
        ok: false as const,
        reason: `Nager.Date publishes no calendar for ${data.country} in ${data.year}. Add those dates by hand, or paste them.`,
        created: 0,
        skipped: 0,
        total: 0,
      };
    }
    if (!res.ok) throw new ZiteError('CONFLICT', `The holiday feed returned ${res.status}. Try again later.`);
    const list = (await res.json()) as { date?: string; name?: string; global?: boolean }[];
    const known = new Set((await loadHolidays()).map(h => h.date));
    const createdDates: string[] = [];
    let created = 0;
    let skipped = 0;
    for (const h of list) {
      const date = String(h.date ?? '').slice(0, 10);
      // County-only holidays (England but not Scotland) are noise on a single-site rota.
      if (!date || h.global === false || known.has(date)) {
        skipped += 1;
        continue;
      }
      await zite.publicHolidays.create({ record: { name: String(h.name ?? 'Public holiday').slice(0, 80), date } });
      known.add(date);
      createdDates.push(date);
      created += 1;
    }
    if (createdDates.length > 0) await paintHoliday(createdDates, context.user.email);
    return { ok: true as const, country: data.country, year: data.year, created, skipped, total: list.length };
  });

export const deleteHoliday = signedInFn({ method: 'POST', description: 'Removes a public holiday' })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const row = await zite.publicHolidays.findOne({ id: data.id });
    await zite.publicHolidays.delete({ id: data.id });
    // Only PH cells come off; a manager who has since put someone on that day keeps their edit.
    const day = String(row?.date ?? '').slice(0, 10);
    if (day) await clearHoliday(day, context.user.email);
  });

const sickInput = z.object({
  id: z.string().optional(),
  staffId: z.string(),
  staffName: z.string(),
  fromDate: iso,
  toDate: iso,
  status: z.enum(['Justified', 'Unjustified', 'Pending']),
  evidence: z.enum(['Medical certificate', 'Not provided', 'Awaiting evidence']),
  note: z.string(),
  markSchedule: z.boolean(),
});

export const saveSick = signedInFn({ method: 'POST', description: 'Logs a sick episode, split per calendar month' })
  .validator(sickInput)
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    if (data.toDate < data.fromDate) throw new ZiteError('BAD_REQUEST', 'The To date is before the From date.');
    const parts = splitByMonth(data.fromDate, data.toDate);
    const base = { staff: [data.staffId], status: data.status, evidence: data.evidence, note: data.note };
    const toRecord = (p: (typeof parts)[number]) => ({
      ...base,
      summary: `${data.staffName} ${p.from} to ${p.to}`,
      fromDate: p.from,
      toDate: p.to,
      month: p.month,
      totalDays: p.days,
    });
    // One episode is one key, however many months it spans. Editing replaces every row that key
    // owns: the old code updated parts[0] and created the rest, so shortening a range left the
    // dropped month behind and the same days counted twice.
    let key = `${data.staffId}|${data.fromDate}`;
    let siblings: Record<string, unknown>[] = [];
    if (data.id) {
      const before = await zite.sickEpisodes.findOne({ id: data.id });
      const known = (before?.episodeKey as string) || '';
      if (known) key = known;
      ({ records: siblings } = await zite.sickEpisodes.findAll({ filters: { episodeKey: key }, limit: 200 }));
    }

    // Two episodes covering the same day made the log sum both sets of days while Team Overview deduplicated
    // them, so the same record gave two answers. Refuse the second one - and check BEFORE deleting this
    // episode's own rows, or a refused edit would destroy the record it was trying to correct.
    const { records: mine } = await zite.sickEpisodes.findAll({ filters: { staff: data.staffId }, limit: 500 });
    const clash = findOverlap(
      mine.map(r => ({
        fromDate: String(r.fromDate).slice(0, 10),
        toDate: String(r.toDate).slice(0, 10),
        episodeKey: String(r.episodeKey ?? ''),
      })),
      data.fromDate,
      data.toDate,
      key,
    );
    if (clash) {
      throw new ZiteError(
        'BAD_REQUEST',
        `This overlaps another episode for the same person (${clash.fromDate} → ${clash.toDate}). Shorten one of them.`,
      );
    }

    for (const row of siblings) await zite.sickEpisodes.delete({ id: row.id as string });
    if (data.id && siblings.length === 0) await zite.sickEpisodes.delete({ id: data.id });
    await zite.sickEpisodes.bulkCreate({ records: parts.map(p => ({ ...toRecord(p), episodeKey: key })) });
    if (data.markSchedule) {
      const entries = rangeDays(data.fromDate, data.toDate).map(d => ({ staffId: data.staffId, date: d, code: 'Sick' }));
      await upsertEntries(entries, context.user.email);
    }
    return { parts: parts.length };
  });

export const deleteSick = signedInFn({ method: 'POST', description: 'Removes a sick episode' })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const row = await zite.sickEpisodes.findOne({ id: data.id });
    const key = (row?.episodeKey as string) || '';
    if (key) {
      const { records } = await zite.sickEpisodes.findAll({ filters: { episodeKey: key }, limit: 200 });
      for (const part of records) await zite.sickEpisodes.delete({ id: part.id as string });
    } else {
      await zite.sickEpisodes.delete({ id: data.id });
    }
  });

// ---------- Vacation & Multi-Day Leave Requests ----------

export const requestLeave = signedInFn({
  method: 'POST',
  description: 'Staff submit a multi-day vacation, unpaid, or lieu leave request',
})
  .validator(
    z.object({
      fromDate: iso,
      toDate: iso,
      leaveType: z.enum(LEAVE_TYPES),
      reason: z.string().max(300),
    }),
  )
  .handler(async ({ data, context }) => {
    const me = await myStaff(context.user.email);
    const today = await venueToday();
    if (data.toDate < data.fromDate) throw new ZiteError('BAD_REQUEST', 'The To date must be on or after the From date.');
    // A staff-record block already says they are away; a second request over it would double the absence.
    const blockTo = me.absenceTo || me.absenceFrom;
    if (me.absenceKind && me.absenceFrom && data.fromDate <= blockTo && data.toDate >= me.absenceFrom) {
      throw new ZiteError('CONFLICT', `You are ${awayText(me.absenceKind)} from ${me.absenceFrom} to ${blockTo}.`);
    }
    if (data.fromDate < today) throw new ZiteError('BAD_REQUEST', 'Leave requests must start today or in the future.');
    const span = countDaysInclusive(data.fromDate, data.toDate);
    if (span > 90) throw new ZiteError('BAD_REQUEST', 'Submit at most 90 leave days per request.');
    // A public holiday inside the range is not charged: a 5-day break over one PH costs 4 days.
    const hol = holidaySet(await loadHolidays());
    const days = span - chargedDays(data.fromDate, data.toDate, hol).hol;

    // One request per day: overlapping requests would double-count the same days.
    const mine = (await loadLeaveRequests()).filter(r => r.staffId === me.id && ['Pending', 'Approved'].includes(r.status));
    const clash = mine.find(r => r.fromDate <= data.toDate && r.toDate >= data.fromDate);
    if (clash) {
      throw new ZiteError(
        'CONFLICT',
        `You already have a ${clash.status.toLowerCase()} request covering ${clash.fromDate} → ${clash.toDate}.`,
      );
    }

    // Annual leave is checked against the balance at the requested start date plus what still has
    // to accrue this year, so a June holiday booked in January is judged on June's entitlement, not
    // January's. Pending requests hold their days. Unpaid and lieu days are unmetered.
    if (data.leaveType === 'Annual Vacation') {
      const adjustments = await loadLeaveAdjustments(me.id);
      const allowed = bookableFor(me, mine, adjustments, data.fromDate);
      if (allowed + 0.001 < days) {
        throw new ZiteError(
          'BAD_REQUEST',
          `That is ${days}d, but only ${allowed.toFixed(1)}d is available from ${data.fromDate}: your balance then, plus the rest of that leave year's accrual, less approved and pending requests.`,
        );
      }
      // The leave plan gate: only the months a manager assigned, within that month's cap. A month
      // with no cap grants the month without a limit. Managers add the month in the plan grid, so
      // the exception sits where the rule lives and can be seen afterwards.
      if (!(await isAdmin(context.user))) {
        const gate = checkPlan(await loadLeavePlan(), mine, me.id, data.fromDate, data.toDate);
        if (!gate.ok) throw new ZiteError('FORBIDDEN', gate.reason);
      }
    }

    await zite.leaveRequests.create({
      record: {
        summary: `${me.name} · ${data.leaveType} (${days}d: ${data.fromDate} → ${data.toDate})`,
        staff: [me.id],
        fromDate: data.fromDate,
        toDate: data.toDate,
        leaveType: data.leaveType,
        totalDays: days,
        status: 'Pending',
        reason: data.reason,
      },
    });
  });

// ---------- Leave Plan (which months each person may take) ----------

/**
 * Opens a 90-day check-in for anyone whose ninety days lands within the lead window. It is deliberately not
 * an appraisal: no band, no goal mark, six questions and a date.
 */
export const createCheckIns = signedInFn({
  method: 'POST',
  description: 'Opens 90-day check-ins for new starters who are due one',
}).handler(async ({ context }) => {
  await requireAdmin(context.user);
  const [staff, appraisals, today] = await Promise.all([loadStaff(), loadAppraisals(), venueToday()]);
  const due = dueCheckIns(staff, appraisals, today);
  if (!due.length) return { created: 0 };

  await insertAppraisals(
    due.map(person => ({
      title: `${person.name} - 90-day`,
      staff: [person.id],
      cycle: checkInDue(person.hireDate).slice(0, 7),
      kind: '90-day',
      periodFrom: person.hireDate.slice(0, 10),
      periodTo: checkInDue(person.hireDate),
      dueDate: checkInDue(person.hireDate),
      status: 'Self review',
      reviewer: (() => {
        const id = pickReviewer(person, staff);
        return id ? [id] : [];
      })(),
    })),
  );
  return { created: due.length };
});

/** One goal, on the review that created it. Dropped rather than deleted, so the history keeps it. */
export const saveGoal = signedInFn({ method: 'POST', description: 'Adds a development goal to a review' })
  .validator(
    z.object({
      appraisalId: z.string(),
      staffId: z.string(),
      title: z.string().trim().min(2).max(200),
      dueDate: z.string().max(10).optional(),
      id: z.string().optional(),
      status: z.enum(['Open', 'Done', 'Dropped']).optional(),
      evidence: z.string().max(1000).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const record: Record<string, unknown> = {
      title: data.title,
      dueDate: data.dueDate ?? '',
      note: '',
      evidence: data.evidence ?? '',
      status: data.status ?? 'Open',
    };
    if (data.id) await updateGoal(data.id, record);
    else await insertGoal({ ...record, appraisal: [data.appraisalId], staff: [data.staffId] });
    return { ok: true };
  });

/** A station sign-off: who assessed what, at which level, when. */
export const saveStationSignoff = signedInFn({ method: 'POST', description: 'Records a station competency sign-off' })
  .validator(
    z.object({
      staffId: z.string(),
      station: z.string().min(1).max(60),
      level: z.enum(['Training', 'Signed off', 'Can train others']),
      assessedOn: z.string().max(10).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const me = await findStaffByEmail(context.user.email);
    const person = (await loadStaff()).find(s => s.id === data.staffId);
    if (!person) throw new ZiteError('NOT_FOUND', 'That person is no longer on the team.');
    await insertStationSignoff({
      label: `${person.name} - ${data.station}`,
      station: data.station,
      level: data.level,
      staff: [person.id],
      assessedOn: data.assessedOn || todayIso(),
      assessedBy: me ? [me.id] : [],
      note: '',
    });
    return { ok: true };
  });

/** A shift note: late arrival, no-show, praise, complaint, extra mile. The only subjective log in the app. */
export const addShiftNote = signedInFn({
  method: 'POST',
  description: 'Records a late arrival, praise or complaint against a person',
})
  .validator(
    z.object({
      staffId: z.string(),
      kind: z.enum(['Late arrival', 'No-show', 'Praise', 'Complaint', 'Extra mile']),
      date: z.string().max(10),
      minutes: z.number().int().min(0).max(600).optional(),
      note: z.string().max(500).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const me = await findStaffByEmail(context.user.email);
    const person = (await loadStaff()).find(s => s.id === data.staffId);
    if (!person) throw new ZiteError('NOT_FOUND', 'That person is no longer on the team.');
    await insertShiftNote({
      summary: `${person.name} - ${data.kind}`,
      date: data.date,
      kind: data.kind,
      minutes: data.minutes ?? 0,
      staff: [person.id],
      note: data.note ?? '',
      recordedBy: me ? [me.id] : [],
    });
    return { ok: true };
  });

/** One criterion, rated. The level must be one of the anchors that criterion actually has. */
export const saveRating = signedInFn({ method: 'POST', description: 'Rates one appraisal criterion against its anchors' })
  .validator(
    z.object({
      appraisalId: z.string(),
      staffId: z.string(),
      criterionId: z.string(),
      level: z.string().max(20),
      comment: z.string().max(2000).optional(),
      id: z.string().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const criterion = (await loadCriteria()).find(c => c.id === data.criterionId);
    if (!criterion) throw new ZiteError('NOT_FOUND', 'That criterion no longer exists.');
    if (!levelsFor(criterion.anchors).includes(data.level)) {
      throw new ZiteError('BAD_REQUEST', `That criterion cannot be rated ${data.level}.`);
    }
    const record: Record<string, unknown> = { level: data.level, comment: data.comment ?? '' };
    if (data.id) {
      await updateRating(data.id, record);
    } else {
      const person = (await loadStaff()).find(s => s.id === data.staffId);
      await insertRating({
        ...record,
        label: `${person?.name ?? ''} - ${criterion.criterion}`,
        appraisal: [data.appraisalId],
        staff: [data.staffId],
        criterion: [data.criterionId],
      });
    }
    return { ok: true };
  });

/** One check-in answer. The employee may write their side until they send it; the supervisor may always write theirs. */
export const saveCheckInAnswer = signedInFn({ method: 'POST', description: 'Saves one 30/60/90 check-in answer' })
  .validator(
    z.object({
      appraisalId: z.string(),
      promptId: z.string(),
      employeeRating: z.number().int().min(1).max(5).optional(),
      supervisorRating: z.number().int().min(1).max(5).optional(),
      employeeComment: z.string().max(2000).optional(),
      supervisorComment: z.string().max(2000).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const admin = await isAdmin(context.user, true);
    const me = await findStaffByEmail(context.user.email);
    const appraisal = (await loadAppraisals()).find(a => a.id === data.appraisalId);
    if (!appraisal) throw new ZiteError('NOT_FOUND', 'That check-in no longer exists.');
    const isOwner = Boolean(me && appraisal.staffId === me.id);
    if (!admin && !isOwner) throw new ZiteError('FORBIDDEN', 'That check-in is not yours.');

    const side = admin ? 'supervisor' : 'employee';
    if (!canEditSide(appraisal.status, side)) {
      throw new ZiteError('BAD_REQUEST', 'This check-in has already been sent.');
    }
    if (!admin && (data.supervisorRating !== undefined || data.supervisorComment !== undefined)) {
      throw new ZiteError('FORBIDDEN', 'Only a supervisor can fill the supervisor column.');
    }
    if (!(await loadCheckInPrompts()).some(p => p.id === data.promptId)) {
      throw new ZiteError('NOT_FOUND', 'That question no longer exists.');
    }

    const existing = (await loadCheckInAnswers()).find(
      a => a.appraisalId === data.appraisalId && a.promptId === data.promptId,
    );
    const record = mergeAnswer(
      existing,
      admin
        ? { supervisorRating: data.supervisorRating, supervisorComment: data.supervisorComment }
        : { employeeRating: data.employeeRating, employeeComment: data.employeeComment },
    );
    if (existing) await updateCheckInAnswer(existing.id, record);
    else
      await insertCheckInAnswer({
        ...record,
        label: `${appraisal.cycle} check-in`,
        appraisal: [data.appraisalId],
        staff: [appraisal.staffId],
        prompt: [data.promptId],
      });
    return { ok: true };
  });

export const getAppraisalDetail = signedInFn({
  method: 'GET',
  description: 'One appraisal with its evidence panel, its goals, and the people involved',
})
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    return loadAppraisalDetail(data.id);
  });

async function loadAppraisalDetail(appraisalId: string) {
  const data = { id: appraisalId };
  const [appraisals, staff, goals, codes, signoffs, notes, swaps, criteria, ratings, prompts, answers] = await Promise.all([
    loadAppraisals(),
    loadStaff(),
    loadGoals(),
    loadCodes(),
    loadStationSignoffs(),
    loadShiftNotes(),
    loadSwaps(),
    loadCriteria(),
    loadRatings(),
    loadCheckInPrompts(),
    loadCheckInAnswers(),
  ]);
  const appraisal = appraisals.find(a => a.id === data.id);
  if (!appraisal) throw new ZiteError('NOT_FOUND', 'That appraisal no longer exists.');
  const person = staff.find(s => s.id === appraisal.staffId);
  if (!person) throw new ZiteError('NOT_FOUND', 'That person is no longer on the team.');

  const codeMap = new Map(codes.map(c => [c.code, c]));
  const entries = await loadEntries(appraisal.periodFrom, appraisal.periodTo, person.id);
  const episodes = await loadSick(person.id);

  // The goal mark looks at goals set before this review, not the ones it will create.
  const previous = goals.filter(g => g.staffId === person.id && g.appraisalId !== appraisal.id);
  const evidence = buildEvidence({
    periodFrom: appraisal.periodFrom,
    periodTo: appraisal.periodTo,
    entries: entries.map(e => ({ date: e.date, hours: hoursForCode(codeMap.get(e.code)) })),
    episodes: episodes.map(e => ({ fromDate: e.fromDate, toDate: e.toDate, episodeKey: e.episodeKey })),
    absence: { kind: person.absenceKind, from: person.absenceFrom, to: person.absenceTo },
    certExpiryDate: person.certExpiryDate,
    skills: person.skills,
    today: todayIso(),
    goals: previous,
    stations: signoffs.filter(s => s.staffId === person.id).map(s => ({ station: s.station, level: s.level })),
    notes: notes
      .filter(n => n.staffId === person.id && n.date >= appraisal.periodFrom && n.date <= appraisal.periodTo)
      .map(n => ({ kind: n.kind, minutes: n.minutes })),
    swaps: {
      given: swaps.filter(s => s.status === 'Approved' && s.targetStaffId === person.id).length,
      taken: swaps.filter(s => s.requesterId === person.id).length,
    },
  });

  return {
    appraisal,
    person,
    reviewerName: staff.find(s => s.id === appraisal.reviewerId)?.name ?? '',
    secondReviewerName: staff.find(s => s.id === appraisal.secondReviewerId)?.name ?? '',
    managers: staff.filter(s => s.isManager && s.active).map(s => ({ id: s.id, name: s.name })),
    evidence,
    goals: goals.filter(g => g.appraisalId === appraisal.id),
    previousGoals: previous,
    stations: signoffs.filter(s => s.staffId === person.id),
    criteria: visibleCriteria(criteria, leadsTeam(person)),
    overall: overallPerformance(
      ratings.filter(r => r.appraisalId === appraisal.id),
      visibleCriteria(criteria, leadsTeam(person)),
    ),
    prompts,
    answers: answers.filter(a => a.appraisalId === appraisal.id),
    ratings: ratings.filter(r => r.appraisalId === appraisal.id),
    summary: ratingSummary(
      ratings.filter(r => r.appraisalId === appraisal.id),
      visibleCriteria(criteria, leadsTeam(person)).length,
    ),
    shiftNotes: notes
      .filter(n => n.staffId === person.id && n.date >= appraisal.periodFrom && n.date <= appraisal.periodTo)
      .sort((a, b) => b.date.localeCompare(a.date)),
  };
}

export type AppraisalDetailData = Awaited<ReturnType<typeof loadAppraisalDetail>>;

/**
 * Saves the manager's side of a review. Only these four fields, only these statuses - the band is a
 * judgement a person recorded, never something computed from the evidence panel.
 */
export const saveManagerReview = signedInFn({
  method: 'POST',
  description: "Saves a manager's band, goal mark and written review",
})
  .validator(
    z.object({
      id: z.string(),
      band: z.string().max(20).optional(),
      goalMark: z.string().max(20),
      strengths: z.string().max(4000),
      development: z.string().max(4000),
      status: z.enum(['Manager review', 'Discussed', 'Acknowledged']).optional(),
      discussedOn: z.string().max(10).optional(),
      secondReviewerId: z.string().optional(),
      accomplishments: z.string().max(4000).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    // The band is read off the answers, not chosen: rate the criteria and the outcome follows.
    const appraisal = (await loadAppraisals()).find(a => a.id === data.id);
    if (!appraisal) throw new ZiteError('NOT_FOUND', 'That review no longer exists.');
    const person = (await loadStaff()).find(s => s.id === appraisal.staffId);
    const criteria = visibleCriteria(await loadCriteria(), person ? leadsTeam(person) : false);
    const overall = overallPerformance(
      (await loadRatings()).filter(r => r.appraisalId === data.id),
      criteria,
    );
    if (!overall.complete) {
      const needed = Math.ceil(criteria.length * 0.6);
      throw new ZiteError(
        'BAD_REQUEST',
        `Rate the criteria first - the overall comes from them (${overall.rated} of ${criteria.length} so far, at least ${needed} needed).`,
      );
    }
    if (needsSecondReviewer(overall.band) && !data.secondReviewerId) {
      throw new ZiteError('BAD_REQUEST', `A ${overall.band} needs a second reviewer before it is saved.`);
    }
    const record: Record<string, unknown> = {
      band: overall.band,
      goalMark: data.goalMark,
      strengths: data.strengths,
      development: data.development,
    };
    if (data.secondReviewerId) record.secondReviewer = [data.secondReviewerId];
    if (data.accomplishments !== undefined) record.accomplishments = data.accomplishments;
    if (data.status) record.status = data.status;
    if (data.discussedOn) record.discussedOn = data.discussedOn;
    await updateAppraisal(data.id, record);
    return { ok: true, band: overall.band, average: overall.average };
  });

export const getMyReviews = signedInFn({
  method: 'GET',
  description: "The signed-in person's own appraisals and goals",
}).handler(async ({ context }) => {
  const person = await findStaffByEmail(context.user.email);
  if (!person) return { appraisals: [], goals: [] };
  const [appraisals, goals, prompts, answers] = await Promise.all([
    loadAppraisals(),
    loadGoals(),
    loadCheckInPrompts(),
    loadCheckInAnswers(),
  ]);

  // A review that has not been discussed is still the manager's working document: the band and the written
  // text stay on the server until the status says the conversation happened.
  const mine = appraisals
    .filter(a => a.staffId === person.id)
    .map(sharedWithPerson)
    .sort((a, b) => b.cycle.localeCompare(a.cycle));

  const ids = new Set(mine.map(a => a.id));
  return {
    appraisals: mine,
    goals: goals.filter(g => g.staffId === person.id && ids.has(g.appraisalId)),
    prompts,
    answers: answers.filter(a => ids.has(a.appraisalId)),
  };
});

/** The person writes their side. Only while the review is theirs to write. */
export const submitSelfReview = signedInFn({ method: 'POST', description: 'Saves the signed-in person\u2019s self review' })
  .validator(
    z.object({
      id: z.string(),
      text: z.string().trim().min(1, 'Write something first').max(4000),
      objectives: z.string().max(4000).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const person = await findStaffByEmail(context.user.email);
    if (!person) throw new ZiteError('FORBIDDEN', 'This account is not linked to a staff profile.');
    const appraisal = (await loadAppraisals()).find(a => a.id === data.id);
    if (!appraisal || appraisal.staffId !== person.id) throw new ZiteError('FORBIDDEN', 'That review is not yours.');
    if (!canWriteSelfReview(appraisal.status)) {
      throw new ZiteError('BAD_REQUEST', 'Your self review has already been sent.');
    }
    await updateAppraisal(data.id, {
      selfReview: data.text,
      selfSubmitted: todayIso(),
      proposedGoals: data.objectives ?? '',
      status: 'Manager review',
    });
    return { ok: true };
  });

/** Sign-off: only after the conversation, and only your own row. */
export const acknowledgeReview = signedInFn({ method: 'POST', description: 'Acknowledges a review that has been discussed' })
  .validator(z.object({ id: z.string(), note: z.string().max(1000).optional(), disagree: z.boolean().optional() }))
  .handler(async ({ data, context }) => {
    const person = await findStaffByEmail(context.user.email);
    if (!person) throw new ZiteError('FORBIDDEN', 'This account is not linked to a staff profile.');
    const appraisal = (await loadAppraisals()).find(a => a.id === data.id);
    if (!appraisal || appraisal.staffId !== person.id) throw new ZiteError('FORBIDDEN', 'That review is not yours.');
    if (!canAcknowledge(appraisal.status)) throw new ZiteError('BAD_REQUEST', 'Nothing has been shared to acknowledge yet.');
    // A disagreement is a response, not an acknowledgement: the review stays open for a second manager.
    if (data.disagree) {
      await updateAppraisal(data.id, {
        acknowledgedOn: todayIso(),
        acknowledgeNote: `Disagrees: ${data.note ?? ''}`.trim(),
      });
      return { ok: true, disagreed: true };
    }
    await updateAppraisal(data.id, {
      status: 'Acknowledged',
      acknowledgedOn: todayIso(),
      acknowledgeNote: data.note ?? '',
    });
    return { ok: true, disagreed: false };
  });

/** Opens a check-in for one person on demand, for when there is no hire date to count ninety days from. */
export const openCheckIn = signedInFn({ method: 'POST', description: 'Opens a 30/60/90 check-in for one person now' })
  .validator(z.object({ staffId: z.string() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const [staff, appraisals, today] = await Promise.all([loadStaff(), loadAppraisals(), venueToday()]);
    const person = staff.find(s => s.id === data.staffId);
    if (!person) throw new ZiteError('NOT_FOUND', 'That person is no longer on the team.');

    const open = appraisals.find(a => a.staffId === person.id && a.kind === '90-day' && a.status !== 'Acknowledged');
    if (open) return { id: open.id, created: false };

    const from = person.hireDate ? person.hireDate.slice(0, 10) : '';
    const reviewer = pickReviewer(person, staff);
    await insertAppraisals([
      {
        title: `${person.name} - check-in`,
        staff: [person.id],
        cycle: today.slice(0, 7),
        kind: '90-day',
        periodFrom: from || undefined,
        periodTo: today,
        dueDate: today,
        status: 'Self review',
        reviewer: reviewer ? [reviewer] : [],
      },
    ]);
    const created = (await loadAppraisals()).find(
      a => a.staffId === person.id && a.kind === '90-day' && a.status === 'Self review',
    );
    return { id: created?.id ?? '', created: true };
  });

export const getAppraisals = signedInFn({
  method: 'GET',
  description: 'Loads every appraisal, its goals, and the staff list for the manager review grid',
}).handler(async ({ context }) => {
  await requireAdmin(context.user);
  const [staff, appraisals, goals] = await Promise.all([loadStaff(), loadAppraisals(), loadGoals()]);
  return { staff, appraisals, goals };
});

/**
 * Opens a review cycle: one appraisal per active person who has none for that year, self-review first.
 * It creates nothing else - no scores, no evidence, no assumptions about the outcome.
 */
export const createReviewCycle = signedInFn({
  method: 'POST',
  description: 'Creates the appraisal for this cycle for every active staff member who lacks one',
})
  .validator(z.object({ year: z.number().int().min(2020).max(2100) }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const [staff, appraisals] = await Promise.all([loadStaff(), loadAppraisals()]);
    const window = reviewWindow(data.year);
    const missing = missingCycle(staff, appraisals, window.cycle);
    if (!missing.length) return { created: 0, cycle: window.cycle };

    await insertAppraisals(
      missing.map(person => {
        const reviewer = pickReviewer(person, staff);
        const second = pickSecondReviewer(person, reviewer, staff);
        return {
          title: `${person.name} - ${window.cycle}`,
          staff: [person.id],
          cycle: window.cycle,
          kind: 'Annual',
          periodFrom: window.from,
          periodTo: window.to,
          dueDate: window.due,
          status: 'Self review',
          reviewer: reviewer ? [reviewer] : [],
          secondReviewer: second ? [second] : [],
        };
      }),
    );

    return { created: missing.length, cycle: window.cycle };
  });

export const getLeavePlan = signedInFn({
  method: 'GET',
  description: 'Staff, assigned leave months and the requests, for the plan grid',
}).handler(async ({ context }) => {
  await requireAdmin(context.user);
  const [staff, plan, requests] = await Promise.all([loadStaff(), loadLeavePlan(), loadLeaveRequests()]);
  return { staff, plan, requests };
});

export const getTeamOverview = signedInFn({
  method: 'GET',
  description: 'Headcount, turnover, who is off and what is coming up',
})
  .validator(z.object({ today: z.string(), days: z.number().int().min(7).max(120).optional() }))
  .handler(async ({ data, context }) => {
    const days = data.days ?? 30;
    // Two periods: the one being reported and the one before it, so every tile can show a delta.
    const roster = await loadRosterData(addDays(data.today, -(2 * days - 1)), addDays(data.today, days));
    const email = (context.user?.email ?? '').toLowerCase();
    const mine = roster.staff.find(s => s.email && s.email.toLowerCase() === email);
    // Birthdays are personal data: managers (and admins) see them, everyone else does not, and the
    // list is stripped here rather than hidden in the view.
    const maySee = (await isAdmin(context.user)) || !!mine?.isManager;
    return overview(roster, data.today, { birthdays: maySee, periodDays: days });
  });

export const getAutomationHealth = signedInFn({
  method: 'GET',
  description: 'The last run of each automation, for the setup checklist',
}).handler(async ({ context }) => {
  await requireAdmin(context.user);
  return loadAutomationHealth();
});

export const saveLeavePlan = signedInFn({
  method: 'POST',
  description: 'Assigns a leave month to a staff member, with an optional day cap',
})
  .validator(
    z.object({
      staffId: z.string(),
      month: z.string().regex(/^\d{4}-\d{2}$/),
      days: z.number().min(0).max(31).nullable(),
      note: z.string().max(120).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const [staff, plan] = await Promise.all([loadStaff(), loadLeavePlan()]);
    const person = staff.find(s => s.id === data.staffId);
    if (!person) throw new ZiteError('NOT_FOUND', 'No such staff member.');
    const record = {
      plan: `${person.name} · ${data.month}`,
      staff: [data.staffId],
      month: data.month,
      days: data.days,
      note: data.note ?? '',
    };
    const existing = plan.find(p => p.staffId === data.staffId && p.month === data.month);
    if (existing) await zite.leavePlan.update({ id: existing.id, record });
    else await zite.leavePlan.create({ record });
  });

export const deleteLeavePlan = signedInFn({ method: 'POST', description: 'Removes a leave month assignment' })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    await zite.leavePlan.delete({ id: data.id });
  });

export const cancelLeaveRequest = signedInFn({ method: 'POST', description: 'Staff cancel their own pending leave request' })
  .validator(z.object({ leaveId: z.string() }))
  .handler(async ({ data, context }) => {
    const me = await myStaff(context.user.email);
    const req = await zite.leaveRequests.findOne({ id: data.leaveId });
    if (!req) throw new ZiteError('NOT_FOUND', 'Leave request not found.');
    const sid = Array.isArray(req.staff) ? req.staff[0] : req.staff;
    if (sid !== me.id) throw new ZiteError('FORBIDDEN', 'You can only cancel your own leave requests.');
    if (req.status !== 'Pending') throw new ZiteError('CONFLICT', 'Only pending leave requests can be cancelled.');
    await zite.leaveRequests.update({ id: req.id, record: { status: 'Cancelled' } });
  });

export const saveLeaveAdjustment = signedInFn({
  method: 'POST',
  description: 'Manager adds a leave ledger line: opening balance, correction, carry-over or settlement',
})
  .validator(
    z.object({
      staffId: z.string(),
      date: iso,
      type: z.enum(LEAVE_ADJUSTMENT_TYPES),
      days: z.number().min(-365).max(365),
      note: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    await zite.leaveAdjustments.create({
      record: {
        description: `${data.type} ${data.days > 0 ? '+' : ''}${data.days}d`,
        staff: [data.staffId],
        date: data.date,
        type: data.type,
        days: data.days,
        note: data.note ?? '',
      },
    });
  });

export const deleteLeaveAdjustment = signedInFn({ method: 'POST', description: 'Manager removes a leave ledger line' })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    await zite.leaveAdjustments.delete({ id: data.id });
  });

/** What an approval would replace — the list the confirm dialog shows before anything is written. */
export const previewLeaveApproval = signedInFn({
  method: 'GET',
  description: 'Lists the working shifts a leave approval would replace',
})
  .validator(z.object({ leaveId: z.string() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const req = await zite.leaveRequests.findOne({ id: data.leaveId });
    if (!req) throw new ZiteError('NOT_FOUND', 'Leave request not found.');
    const sid = Array.isArray(req.staff) ? req.staff[0] : req.staff;
    const fromD = req.fromDate?.slice(0, 10) ?? '';
    const toD = req.toDate?.slice(0, 10) ?? '';
    if (!sid || !fromD || !toD)
      return { overwritten: [] as { date: string; code: string }[], overlaps: [], charged: 0, phDays: 0 };
    const codes = await loadCodes();
    const isWork = (code: string) => codes.find(c => c.code === code)?.isWorkingShift ?? false;
    const existing = await loadEntries(fromD, toD, sid);
    // Who else in the same group is already off these days — three people away on one weekend is
    // the thing a per-request check never sees.
    const [allStaff, allLeave] = await Promise.all([loadStaff(), loadLeaveRequests()]);
    const me = allStaff.find(s => s.id === sid);
    const overlaps = me
      ? allLeave
          .filter(
            r => r.staffId !== sid && ['Approved', 'Pending'].includes(r.status) && r.fromDate <= toD && r.toDate >= fromD,
          )
          .map(r => ({ r, s: allStaff.find(x => x.id === r.staffId) }))
          .filter(x => x.s && x.s.filterGroup === me.filterGroup)
          .map(x => ({ name: x.s!.name, status: x.r.status, from: x.r.fromDate, to: x.r.toDate }))
      : [];
    // Public holidays inside the range are not charged, so the dialog can say what the approval
    // actually costs before the manager commits to it.
    const hol = holidaySet(await loadHolidays());
    const { total, hol: phDays } = chargedDays(fromD, toD, hol);
    return {
      overwritten: existing
        .filter(e => isWork(e.code))
        .map(e => ({ date: e.date, code: e.code }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      overlaps,
      charged: total - phDays,
      phDays,
    };
  });

export const saveAbsenceBlock = signedInFn({
  method: 'POST',
  description: 'Records or clears a maternity/parental absence block on a staff record',
})
  .validator(
    z.object({
      staffId: z.string(),
      kind: z.string(),
      from: z.string().optional(),
      to: z.string().optional(),
      birthDate: z.string().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const kind = data.kind === 'None' ? '' : data.kind;
    if (kind && !(ABSENCE_KINDS as readonly string[]).includes(kind)) {
      throw new ZiteError('BAD_REQUEST', 'Only maternity, parental and bereavement blocks are supported.');
    }
    const from = (data.from ?? '').slice(0, 10);
    const to = (data.to ?? '').slice(0, 10);
    if (kind && !from) throw new ZiteError('BAD_REQUEST', 'A block needs a start date — auto-schedule reads the dates.');
    if (kind && to && to < from) throw new ZiteError('BAD_REQUEST', 'The end date is before the start date.');
    // The dialog warns about these lengths; the handler enforces them, because the API is reachable without it.
    if (kind && from && to) {
      if (kind === 'Maternity' && rangeDays(from, to).length > LEAVE_DEFAULT_DAYS.Maternity) {
        throw new ZiteError(
          'BAD_REQUEST',
          `Maternity leave is ${LEAVE_DEFAULT_DAYS.Maternity} days (Art. 30) — this block is ${rangeDays(from, to).length}. Record any extra days as roster cells.`,
        );
      }
      if (kind === 'Parental' && workingDaysBetween(from, to) > LEAVE_DEFAULT_DAYS.Parental) {
        throw new ZiteError(
          'BAD_REQUEST',
          `Parental leave is ${LEAVE_DEFAULT_DAYS.Parental} working days (Art. 32) — this block covers ${workingDaysBetween(from, to)}.`,
        );
      }
    }
    await zite.staff.update({
      id: data.staffId,
      record: {
        absenceKind: kind,
        absenceFrom: from,
        absenceTo: to,
        birthDate: (data.birthDate ?? '').slice(0, 10),
      },
    });
    return { kind, from, to };
  });

export const paintAbsence = signedInFn({
  method: 'POST',
  description: "Paints a staff member's absence block onto the roster",
})
  .validator(z.object({ staffId: z.string() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const staff = (await loadStaff()).find(s => s.id === data.staffId);
    if (!staff || !staff.absenceKind || !staff.absenceFrom) {
      throw new ZiteError('BAD_REQUEST', 'That person has no absence block to paint.');
    }
    const codes = await loadCodes();
    if (!codes.some(c => c.code === staff.absenceKind)) {
      throw new ZiteError('BAD_REQUEST', `There is no shift code named ${staff.absenceKind}.`);
    }
    const to = staff.absenceTo || staff.absenceFrom;
    const existing = await loadEntries(staff.absenceFrom, to, staff.id);
    const isWork = (code: string) => codes.find(c => c.code === code)?.isWorkingShift ?? false;
    const overwritten = existing
      .filter(e => isWork(e.code))
      .map(e => `${e.date} ${e.code}`)
      .sort();
    const entries = rangeDays(staff.absenceFrom, to).map(d => ({
      staffId: staff.id,
      date: d,
      code: staff.absenceKind,
      note: 'Absence block',
    }));
    await upsertEntries(entries, context.user.email);
    return { days: entries.length, overwritten };
  });

export const decideLeaveRequest = signedInFn({
  method: 'POST',
  description: 'Manager approves or declines a leave request and updates the schedule',
})
  .validator(z.object({ leaveId: z.string(), decision: z.enum(['Approved', 'Declined']) }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const req = await zite.leaveRequests.findOne({ id: data.leaveId });
    if (!req) throw new ZiteError('NOT_FOUND', 'Leave request not found.');
    if (req.status !== 'Pending') throw new ZiteError('CONFLICT', 'Leave request already decided.');

    await zite.leaveRequests.update({ id: req.id, record: { status: data.decision } });
    // Best effort: the decision is already written, so a mail failure must not undo it.
    await notifyLeaveDecision(req, data.decision);
    if (data.decision !== 'Approved') return { overwritten: [] as string[], charged: 0, phDays: 0, warnings: [] };

    const sid = Array.isArray(req.staff) ? req.staff[0] : req.staff;
    const fromD = req.fromDate?.slice(0, 10) ?? '';
    const toD = req.toDate?.slice(0, 10) ?? '';
    if (!sid || !fromD || !toD || fromD > toD) return { overwritten: [] as string[], charged: 0, phDays: 0, warnings: [] };

    // Report what the approval is about to erase instead of quietly wiping the rota:
    // every working shift on those days is replaced by the leave code.
    const codes = await loadCodes();
    const isWork = (code: string) => codes.find(c => c.code === code)?.isWorkingShift ?? false;
    const existing = await loadEntries(fromD, toD, sid);
    const overwritten = existing
      .filter(e => isWork(e.code))
      .map(e => `${e.date} ${e.code}`)
      .sort();

    // A public holiday is neither spent from an allowance nor overwritten: the venue pays that day
    // either way, so charging it would take a day and painting over the PH would lose the record.
    const hol = holidaySet(await loadHolidays());
    const { total, hol: phDays } = chargedDays(fromD, toD, hol);
    // Maternity and parental leave are whole blocks of absence, not allowance days: a public holiday
    // inside them is still a day the person is away, so it is neither refunded nor painted over.
    const wholeBlock = req.leaveType === 'Maternity' || req.leaveType === 'Parental';
    const charged = wholeBlock ? total : total - phDays;

    const code =
      req.leaveType === 'Lieu Day'
        ? 'PH'
        : req.leaveType === 'Annual Vacation'
          ? 'Vacation'
          : req.leaveType === 'Maternity'
            ? 'Maternity'
            : req.leaveType === 'Parental'
              ? 'Parental'
              : req.leaveType === 'Bereavement'
                ? 'Bereavement'
                : 'Off';
    const entries = rangeDays(fromD, toD)
      .filter(d => wholeBlock || !hol.has(d))
      .map(d => ({ staffId: sid, date: d, code, note: `${req.leaveType} approved` }));
    await upsertEntries(entries, context.user.email);

    // The block also belongs on the staff record: that is what tells the grid and auto-schedule that
    // the person is away at all, including days nobody painted.
    if (req.leaveType === 'Maternity' || req.leaveType === 'Parental') {
      await zite.staff.update({ id: sid, record: { absenceKind: req.leaveType, absenceFrom: fromD, absenceTo: toD } });
    }

    // The stored count follows what was charged, so the balance and the month cap agree.
    if (Number(req.totalDays ?? 0) !== charged) {
      await zite.leaveRequests.update({ id: req.id, record: { totalDays: charged } });
    }

    if (overwritten.length > 0) {
      // Keep the record on the request, not only in a log line nobody reads.
      await zite.leaveRequests.update({ id: req.id, record: { overwritten: overwritten.join(', ') } });
      console.error(`[leave] approving ${req.leaveType} for ${sid} replaced shifts on ${overwritten.join(', ')}`);
    }

    // Same rules as a grid edit, reported not enforced: the manager is the override.
    const roster = await loadRosterData(addDays(fromD, -10), addDays(toD, 10));
    const warnings = collectWarnings(roster, entries);
    return { overwritten, charged, phDays, warnings };
  });

export const saveLieu = signedInFn({ method: 'POST', description: 'Adds a PH lieu ledger row (b/f, adjustment or taken)' })
  .validator(
    z.object({
      staffId: z.string(),
      staffName: z.string(),
      date: iso,
      type: z.enum(['PH b/f', 'PH adjustment', 'PH taken']),
      amount: z.number(),
      note: z.string(),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    await zite.lieuLedger.create({
      record: {
        staff: [data.staffId],
        date: data.date,
        type: data.type,
        amount: data.amount,
        description: `${data.staffName} · ${data.type}${data.note ? ` · ${data.note}` : ''}`,
      },
    });
    if (data.type === 'PH taken') {
      await zite.rosterEntries.bulkCreate({
        records: [
          {
            entryKey: `${data.staffId}|${data.date}`,
            staff: [data.staffId],
            date: data.date,
            shiftCode: 'PH',
            note: data.note || 'PH lieu taken',
          },
        ],
        matchOn: ['entryKey'],
      });
    }
  });

export const deleteLieu = signedInFn({ method: 'POST', description: 'Removes a PH lieu ledger row' })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const existing = await zite.lieuLedger.findOne({ id: data.id });
    await zite.lieuLedger.delete({ id: data.id });
    if (existing?.type === 'PH taken') {
      const sid = Array.isArray(existing.staff) ? existing.staff[0] : existing.staff;
      const d = existing.date?.slice(0, 10);
      if (sid && d) {
        const [entry] = await loadEntries(d, d, sid);
        if (entry?.code === 'PH') {
          await zite.rosterEntries.bulkCreate({
            records: [{ entryKey: `${sid}|${d}`, staff: [sid], date: d, shiftCode: '', note: '' }],
            matchOn: ['entryKey'],
          });
        }
      }
    }
  });

export const listAdmins = signedInFn({ method: 'GET', description: 'Lists people with manager access' }).handler(
  async ({ context }) => {
    await requireAdmin(context.user);
    const { records } = await zite.appAdmins.findAll({ limit: 500 });
    return records.map(r => ({ id: r.id, email: r.email ?? '', name: r.name ?? '' }));
  },
);

export const addAdmin = signedInFn({ method: 'POST', description: 'Grants manager access to an email' })
  .validator(z.object({ email: z.string().email(), name: z.string() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    await zite.appAdmins.bulkCreate({ records: [{ email: data.email.toLowerCase(), name: data.name }], matchOn: ['email'] });
  });

export const removeAdmin = signedInFn({ method: 'POST', description: 'Revokes manager access' })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const admin = await zite.appAdmins.findOne({ id: data.id });
    if (admin?.email?.toLowerCase() === context.user.email.toLowerCase())
      throw new ZiteError('BAD_REQUEST', "You can't remove your own access.");
    await zite.appAdmins.delete({ id: data.id });
  });

// ---------- Staff self-service & Shift Swap Marketplace ----------

async function myStaff(email: string) {
  const s = await findStaffByEmail(email);
  if (!s)
    throw new ZiteError(
      'NOT_FOUND',
      'Your email is not linked to a staff profile yet. Ask your manager to add it in Setup.',
    );
  return s;
}

export const getMyPortal = signedInFn({
  method: 'GET',
  description: "The signed-in staff member's shifts, lieu balance, leave requests, swaps and profile",
})
  .validator(z.object({ from: iso, to: iso, monthFrom: iso, monthTo: iso }))
  .handler(async ({ data, context }) => {
    const me = await findStaffByEmail(context.user.email);
    if (!me) return null;
    const start = data.monthFrom < data.from ? data.monthFrom : data.from;
    const end = data.monthTo > data.to ? data.monthTo : data.to;
    const windowFrom = addDays(start, -14);
    const windowTo = addDays(end, 14);
    const [allStaff, codes, settings, allEntries, holidays, lieu, sick, swaps, allLeave, allAdjustments] = await Promise.all(
      [
        loadStaff(),
        loadCodes(),
        loadSettings(),
        loadEntries(windowFrom, windowTo),
        loadHolidays(),
        loadLieu(me.id),
        loadSick(me.id),
        loadSwaps(),
        loadLeaveRequests(me.id),
        loadLeaveAdjustments(),
      ],
    );
    const holidayEntries = (await loadHolidayEntries(holidays)).filter(e => e.staffId === me.id);
    // The portal reads the published copy, so a draft edit cannot reach a phone until it is published.
    const publishedEntries = allEntries.map(e => ({ ...e, code: e.publishedCode ?? '' }));
    const codeMap = new Map(codes.map(c => [c.code, c]));
    const rota = new Rota({
      staff: allStaff,
      codes,
      settings,
      entries: publishedEntries,
      holidayEntries,
      holidays,
      sick,
      lieu,
      swaps,
      leaveRequests: allLeave,
      leaveAdjustments: allAdjustments,
      leavePlan: [],
    });
    const today = await venueToday();

    // Hours and the change notice are cheap to derive and the two things a staff member asks about.
    const weekStart = mondayOf(today);
    const holidayDates = new Set(holidays.map(h => h.date));
    let hoursMonth = 0;
    let hoursWeek = 0;
    // Per DATE, not per entry: allEntries holds every roster cell in the window, so looping it added this
    // person's hours once for every colleague and reported 1820h for a month.
    const windowDates = [...new Set(allEntries.map(e => e.date))];
    hoursMonth = paidHoursIn(
      rota,
      me.id,
      windowDates.filter(d => d.startsWith(today.slice(0, 7))),
      holidayDates,
      settings.phPaidHours,
    );
    hoursWeek = paidHoursIn(
      rota,
      me.id,
      windowDates.filter(d => d >= weekStart && d <= addDays(weekStart, 6)),
      holidayDates,
      settings.phPaidHours,
    );
    const rosterChanges = await loadRosterChanges(me.id, me.rosterSeen || addDays(today, -30));
    const myPlan = (await loadLeavePlan()).filter(p => p.staffId === me.id);
    const lieuTaken = lieu.filter(l => /taken/i.test(String(l.type))).reduce((a, l) => a + Number(l.amount || 0), 0);

    const openShifts = swaps
      .filter(sw => sw.status === 'Open' && sw.type === 'Open Shift' && sw.requesterDate >= today)
      .map(sw => {
        const req = allStaff.find(s => s.id === sw.requesterId);
        if (!req || req.filterGroup !== me.filterGroup) return null;
        const issues = sw.requesterId === me.id ? [] : rota.previewIssues(me, sw.requesterDate, sw.requesterShiftCode);
        const myCurrent = rota.get(me.id, sw.requesterDate);
        const away = awayOn(rota, me.id, sw.requesterDate);
        if (sw.requesterId !== me.id) {
          if (rota.kind(myCurrent) === 'Working') issues.unshift('You are already working that day');
          else if (away) issues.unshift(`You are ${awayText(away)} that day`);
        }
        return { ...sw, requesterName: req.name, requesterDept: req.department, issues, eligible: issues.length === 0 };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const mySwaps = swaps
      .filter(sw => sw.requesterId === me.id || sw.targetStaffId === me.id)
      .map(sw => ({
        ...sw,
        requesterName: allStaff.find(s => s.id === sw.requesterId)?.name ?? 'Staff',
        targetStaffName: allStaff.find(s => s.id === sw.targetStaffId)?.name ?? '',
      }));

    const myLeave = allLeave.filter(l => l.staffId === me.id);
    const myAdjustments = allAdjustments.filter(a => a.staffId === me.id);
    const leaveSummary = summarizeAnnualLeave(me, myLeave, myAdjustments, today);

    const peers = allStaff
      .filter(s => s.active && s.id !== me.id && s.filterGroup === me.filterGroup)
      .map(s => ({ id: s.id, name: s.name, department: s.department, role: s.role }));

    const peerShifts = allEntries.filter(
      e =>
        e.date >= today && e.date <= data.to && peers.some(p => p.id === e.staffId) && codeMap.get(e.code)?.isWorkingShift,
    );

    return {
      me: {
        id: me.id,
        name: me.name,
        role: me.role,
        department: me.department,
        filterGroup: me.filterGroup,
        weeklyCapDays: me.weeklyCapDays,
        annualLeaveAllowance: me.annualLeaveAllowance,
        skills: me.skills,
        certExpiryDate: me.certExpiryDate,
        hireDate: me.hireDate,
        emergencyContact: me.emergencyContact,
      },
      leaveSummary,
      leaveAdjustments: myAdjustments,
      myLeave,
      codes,
      entries: publishedEntries.filter(e => e.staffId === me.id && e.date >= start && e.date <= end),
      holidays,
      lieu: computeLieu(me.id, holidays, holidayEntries, lieu, codeMap, settings.phLieuRate),
      sick: sick.filter(s => s.staffId === me.id).slice(0, 10),
      canPostSwaps: settings.swapPostingEnabled,
      rosterChanges,
      rosterSeen: me.rosterSeen,
      hours: { month: hoursMonth, week: hoursWeek, phPaidHours: settings.phPaidHours },
      lieuTaken,
      leavePlan: myPlan,
      openShifts,
      mySwaps,
      peers,
      peerShifts,
    };
  });

export const cancelDayOff = signedInFn({
  method: 'POST',
  description: 'Withdraws a pending day-off request and puts back the shift it replaced',
})
  .validator(z.object({ date: iso }))
  .handler(async ({ data, context }) => {
    const me = await myStaff(context.user.email);
    const [entry] = await loadEntries(data.date, data.date, me.id);
    if (!entry || !isPendingOff(entry.code)) {
      throw new ZiteError('BAD_REQUEST', 'There is no pending day-off request on that date.');
    }
    // requestDayOff stores the shift it overwrote in the note; withdrawing puts it back, not an Off.
    const prior = /\[Prior: ([^\]]+)\]/.exec(entry.note ?? '')?.[1];
    await upsertEntries(
      [{ staffId: me.id, date: data.date, code: prior ?? 'Off', note: 'Day-off request withdrawn' }],
      context.user.email,
    );
    return { restored: prior ?? 'Off' };
  });

export const acknowledgeRosterChanges = signedInFn({
  method: 'POST',
  description: 'Marks the roster-change notice as seen',
}).handler(async ({ context }) => {
  const me = await myStaff(context.user.email);
  await zite.staff.update({ id: me.id, record: { rosterSeen: new Date().toISOString() } });
  return { ok: true };
});

export const requestDayOff = signedInFn({
  method: 'POST',
  description: 'Staff request a day off (Offset for manager approval)',
})
  .validator(z.object({ date: iso, reason: z.string().max(200) }))
  .handler(async ({ data, context }) => {
    const me = await myStaff(context.user.email);
    const today = await venueToday();
    if (data.date < today) throw new ZiteError('BAD_REQUEST', 'Pick today or a future date.');
    const block = absenceOn(me, data.date);
    if (block) throw new ZiteError('CONFLICT', `You are ${awayText(block)} that day.`);
    const [current] = await loadEntries(data.date, data.date, me.id);
    if (isPendingOff(current?.code)) {
      throw new ZiteError('CONFLICT', 'You already have a pending day-off request for that date.');
    }
    if (current?.code) {
      const codes = await loadCodes();
      const c = codes.find(x => x.code === current.code);
      const kind = c?.kind || (c?.isWorkingShift ? 'Working' : 'Off');
      if (kind !== 'Working') {
        throw new ZiteError('CONFLICT', `You're ${kind === 'Off' ? 'already off' : awayText(kind)} that day.`);
      }
    }
    const priorTag = current?.code ? ` [Prior: ${current.code}]` : '';
    const cleanReason = data.reason.split('[Prior:')[0].trim();
    await upsertEntries(
      [
        {
          staffId: me.id,
          date: data.date,
          code: PENDING_OFF,
          note: `Requested by ${me.name}${cleanReason ? `: ${cleanReason}` : ''}${priorTag}`,
        },
      ],
      context.user.email,
    );
  });

export const submitSickCertificate = signedInFn({
  method: 'POST',
  description: 'Staff submit a sick certificate for a date range',
})
  .validator(
    z.object({ fromDate: iso, toDate: iso, url: z.string().url(), filename: z.string(), note: z.string().max(300) }),
  )
  .handler(async ({ data, context }) => {
    const me = await myStaff(context.user.email);
    if (data.toDate < data.fromDate) throw new ZiteError('BAD_REQUEST', 'The To date is before the From date.');
    if ((Date.parse(data.toDate) - Date.parse(data.fromDate)) / 86_400_000 > 60)
      throw new ZiteError('BAD_REQUEST', 'Submit at most 60 days at once.');
    // The manager path refuses overlapping episodes; the staff path writes the same table, so it needs the
    // same guard or a second certificate reopens the double-count through the other door.
    const { records: existingEps } = await zite.sickEpisodes.findAll({ filters: { staff: me.id }, limit: 500 });
    const clash = findOverlap(
      existingEps.map(r => ({
        fromDate: String(r.fromDate).slice(0, 10),
        toDate: String(r.toDate).slice(0, 10),
        episodeKey: String(r.episodeKey ?? ''),
      })),
      data.fromDate,
      data.toDate,
    );
    if (clash) {
      throw new ZiteError(
        'CONFLICT',
        `You already have a sick episode covering ${clash.fromDate} → ${clash.toDate}. Ask your manager to amend it.`,
      );
    }
    const parts = splitByMonth(data.fromDate, data.toDate);
    await zite.sickEpisodes.bulkCreate({
      records: parts.map(p => ({
        summary: `${me.name} ${p.from} to ${p.to}`,
        staff: [me.id],
        fromDate: p.from,
        toDate: p.to,
        month: p.month,
        totalDays: p.days,
        status: 'Pending',
        evidence: 'Medical certificate',
        episodeKey: `${me.id}|${data.fromDate}`,
        note: `Submitted by staff${data.note ? `: ${data.note}` : ''}`,
        certificate: [{ url: data.url, filename: data.filename }],
      })),
    });
    const entries = rangeDays(data.fromDate, data.toDate).map(d => ({ staffId: me.id, date: d, code: 'Sick' }));
    await upsertEntries(entries, context.user.email);
  });

export const postShiftSwap = signedInFn({
  method: 'POST',
  description: 'Staff post a shift to the Open Shift marketplace or request a 1-to-1 Direct Swap',
})
  .validator(
    z.object({
      type: z.enum(['Open Shift', 'Direct Swap']),
      requesterDate: iso,
      targetStaffId: z.string().optional(),
      targetDate: iso.optional(),
      note: z.string().max(200),
    }),
  )
  .handler(async ({ data, context }) => {
    const me = await myStaff(context.user.email);
    const today = await venueToday();
    if (data.requesterDate < today) throw new ZiteError('BAD_REQUEST', 'Choose today or a future shift.');
    // Validation needs the grid around those dates — not sick, lieu, leave or tasks.
    const [allStaff, codes, settings, entries, holidays, swaps] = await Promise.all([
      loadStaff(),
      loadCodes(),
      loadSettings(),
      loadEntries(addDays(data.requesterDate, -14), addDays(data.targetDate ?? data.requesterDate, 14)),
      loadHolidays(),
      loadSwaps(),
    ]);
    // Only the Open Shift board is closed; a one-to-one swap is between two people and stays open.
    if (data.type === 'Open Shift' && !settings.swapPostingEnabled) {
      throw new ZiteError(
        'FORBIDDEN',
        'Posting to the Open Shift board is paused until management approves. A direct swap still works.',
      );
    }
    const codeMap = new Map(codes.map(c => [c.code, c]));
    const myEntry = entries.find(e => e.staffId === me.id && e.date === data.requesterDate);
    if (!myEntry || !codeMap.get(myEntry.code)?.isWorkingShift) {
      throw new ZiteError('BAD_REQUEST', 'You can only offer or swap a working shift.');
    }
    const existingActive = swaps.find(
      sw =>
        sw.requesterId === me.id &&
        sw.requesterDate === data.requesterDate &&
        ['Open', 'Awaiting Manager'].includes(sw.status),
    );
    if (existingActive) {
      throw new ZiteError('CONFLICT', 'You already have an open or pending swap for that shift.');
    }

    if (data.type === 'Open Shift') {
      await zite.shiftSwaps.create({
        record: {
          summary: `${me.name} · ${data.requesterDate} (${myEntry.code})`,
          type: 'Open Shift',
          status: 'Open',
          requester: [me.id],
          requesterDate: data.requesterDate,
          requesterShiftCode: myEntry.code,
          note: data.note,
        },
      });
      return;
    }

    if (!data.targetStaffId || !data.targetDate) {
      throw new ZiteError('BAD_REQUEST', 'Select a teammate and their shift to swap with.');
    }
    if (data.targetDate < today) throw new ZiteError('BAD_REQUEST', 'Target shift must be today or in the future.');
    const targetStaff = allStaff.find(s => s.id === data.targetStaffId && s.active);
    if (!targetStaff || targetStaff.filterGroup !== me.filterGroup) {
      throw new ZiteError('BAD_REQUEST', 'You can only swap shifts with an active teammate in your department group.');
    }
    const targetEntry = entries.find(e => e.staffId === targetStaff.id && e.date === data.targetDate);
    if (!targetEntry) {
      throw new ZiteError('BAD_REQUEST', 'That teammate has no roster cell on the selected date.');
    }
    // A teammate may trade a working shift, a rest day, or a public holiday - but the holiday only
    // counts when that date really is one. Leave and blocks stay untouchable: swapping an approved
    // absence away would delete an entitlement.
    const kindOf = (code: string) => codeMap.get(code)?.kind || (codeMap.get(code)?.isWorkingShift ? 'Working' : 'Off');
    const tgtKind = kindOf(targetEntry.code);
    const onCalendar = holidays.some(h => String(h.date).slice(0, 10) === data.targetDate);
    if (tgtKind === 'Holiday' && !onCalendar) {
      throw new ZiteError('BAD_REQUEST', 'That day is marked PH but is not on the public holiday calendar.');
    }
    if (tgtKind !== 'Working' && tgtKind !== 'Off' && tgtKind !== 'Holiday') {
      throw new ZiteError(
        'BAD_REQUEST',
        `That teammate is marked ${tgtKind.toLowerCase()} that day, so it cannot be swapped.`,
      );
    }

    // A cross-date swap overwrites both people's cells on the other's day. If either already works
    // there, that shift would be destroyed rather than exchanged - so refuse instead of losing it.
    if (data.requesterDate !== data.targetDate) {
      const tgtOnReq = entries.find(e => e.staffId === targetStaff.id && e.date === data.requesterDate);
      if (tgtOnReq && codeMap.get(tgtOnReq.code)?.isWorkingShift) {
        throw new ZiteError(
          'CONFLICT',
          `${targetStaff.name} already works on ${data.requesterDate}, so their shift there would be lost. Pick another day.`,
        );
      }
      const reqOnTgt = entries.find(e => e.staffId === me.id && e.date === data.targetDate);
      if (reqOnTgt && codeMap.get(reqOnTgt.code)?.isWorkingShift) {
        throw new ZiteError('CONFLICT', `You already work on ${data.targetDate}. Choose a day you are off.`);
      }
    }

    const rota = new Rota({
      staff: allStaff,
      codes,
      settings,
      entries,
      holidayEntries: [],
      holidays,
      sick: [],
      lieu: [],
      swaps,
      leaveRequests: [],
      leaveAdjustments: [],
      leavePlan: [],
    });
    if (data.requesterDate !== data.targetDate) {
      rota.set(me.id, data.requesterDate, 'Off');
      rota.set(targetStaff.id, data.targetDate, 'Off');
    }
    const myIssues = rota.previewIssues(me, data.targetDate, targetEntry.code);
    const theirIssues = rota.previewIssues(targetStaff, data.requesterDate, myEntry.code);
    if (myIssues.length || theirIssues.length) {
      const msg = [
        myIssues.length ? `For you: ${myIssues.join(', ')}` : '',
        theirIssues.length ? `For ${targetStaff.name}: ${theirIssues.join(', ')}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      throw new ZiteError('CONFLICT', `Swap breaks roster rules (${msg}).`);
    }

    await zite.shiftSwaps.create({
      record: {
        summary: `${me.name} (${data.requesterDate} ${myEntry.code}) ↔ ${targetStaff.name} (${data.targetDate} ${targetEntry.code})`,
        type: 'Direct Swap',
        status: 'Awaiting Manager',
        requester: [me.id],
        requesterDate: data.requesterDate,
        requesterShiftCode: myEntry.code,
        targetStaff: [targetStaff.id],
        targetDate: data.targetDate,
        targetShiftCode: targetEntry.code,
        note: data.note,
      },
    });
  });

export const claimOpenShift = signedInFn({
  method: 'POST',
  description: 'Staff claim an Open Shift from the marketplace for manager approval',
})
  .validator(z.object({ swapId: z.string() }))
  .handler(async ({ data, context }) => {
    const me = await myStaff(context.user.email);
    const swap = await zite.shiftSwaps.findOne({ id: data.swapId });
    if (!swap || swap.status !== 'Open' || swap.type !== 'Open Shift') {
      throw new ZiteError('CONFLICT', 'This open shift is no longer available.');
    }
    const reqId = Array.isArray(swap.requester) ? swap.requester[0] : swap.requester;
    if (!reqId || reqId === me.id) {
      throw new ZiteError('BAD_REQUEST', 'You cannot claim your own shift.');
    }
    const date = swap.requesterDate?.slice(0, 10) ?? '';
    const shiftCode = swap.requesterShiftCode ?? '';
    if (!date || date < (await venueToday())) {
      throw new ZiteError('BAD_REQUEST', 'This shift date has already passed.');
    }

    // Validation needs the grid around the date — not sick, lieu, swaps, leave or tasks.
    const [allStaff, codes, settings, entries, holidays] = await Promise.all([
      loadStaff(),
      loadCodes(),
      loadSettings(),
      loadEntries(addDays(date, -14), addDays(date, 14)),
      loadHolidays(),
    ]);
    const reqStaff = allStaff.find(s => s.id === reqId);
    if (!reqStaff || reqStaff.filterGroup !== me.filterGroup) {
      throw new ZiteError('FORBIDDEN', 'This shift belongs to another department group.');
    }
    const rota = new Rota({
      staff: allStaff,
      codes,
      settings,
      entries,
      holidayEntries: [],
      holidays,
      sick: [],
      lieu: [],
      swaps: [],
      leaveRequests: [],
      leaveAdjustments: [],
      leavePlan: [],
    });
    const myCurrent = rota.get(me.id, date);
    const myKind = rota.kind(myCurrent);
    const away = awayOn(rota, me.id, date);
    if (myKind === 'Working') throw new ZiteError('CONFLICT', 'You are already working on that date.');
    if (away) throw new ZiteError('CONFLICT', `You are ${awayText(away)} on that date.`);
    const issues = rota.previewIssues(me, date, shiftCode);
    if (issues.length > 0) {
      throw new ZiteError('CONFLICT', `Cannot claim shift: ${issues.join(', ')}.`);
    }

    await zite.shiftSwaps.update({
      id: swap.id,
      record: {
        status: 'Awaiting Manager',
        targetStaff: [me.id],
        targetDate: date,
        targetShiftCode: myCurrent || 'Off',
        summary: `${reqStaff.name} → ${me.name} · ${date} (${shiftCode})`,
      },
    });

    // Two people can claim the same open shift at once and the last write wins, so
    // read it back: whoever lost the race is told, instead of silently being overwritten.
    const after = await zite.shiftSwaps.findOne({ id: swap.id });
    const afterTgt = Array.isArray(after?.targetStaff) ? after.targetStaff[0] : after?.targetStaff;
    if (!after || after.status !== 'Awaiting Manager' || afterTgt !== me.id) {
      throw new ZiteError('CONFLICT', 'Someone else claimed this shift first — refresh and pick another.');
    }
  });

export const cancelShiftSwap = signedInFn({
  method: 'POST',
  description: 'Staff cancel their own Open Shift or pending swap request',
})
  .validator(z.object({ swapId: z.string() }))
  .handler(async ({ data, context }) => {
    const me = await myStaff(context.user.email);
    const swap = await zite.shiftSwaps.findOne({ id: data.swapId });
    if (!swap) throw new ZiteError('NOT_FOUND', 'Swap request not found.');
    const reqId = Array.isArray(swap.requester) ? swap.requester[0] : swap.requester;
    const tgtId = Array.isArray(swap.targetStaff) ? swap.targetStaff[0] : swap.targetStaff;
    if (reqId !== me.id && tgtId !== me.id) {
      throw new ZiteError('FORBIDDEN', 'You can only cancel swaps you are involved in.');
    }
    if (!['Open', 'Awaiting Manager'].includes(swap.status ?? '')) {
      throw new ZiteError('CONFLICT', 'This swap has already been finalized.');
    }
    await zite.shiftSwaps.update({ id: swap.id, record: { status: 'Cancelled' } });
  });

export const decideShiftSwap = signedInFn({
  method: 'POST',
  description: 'Manager approves or declines a shift swap or claimed open shift',
})
  .validator(z.object({ swapId: z.string(), decision: z.enum(['Approved', 'Declined']) }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const swap = await zite.shiftSwaps.findOne({ id: data.swapId });
    if (!swap) throw new ZiteError('NOT_FOUND', 'Swap request not found.');
    if (swap.status !== 'Awaiting Manager') {
      throw new ZiteError('CONFLICT', 'This swap is no longer awaiting manager approval.');
    }

    if (data.decision === 'Declined') {
      await zite.shiftSwaps.update({ id: swap.id, record: { status: 'Declined' } });
      await notifySwapDecision(swap, 'Declined');
      return;
    }

    const reqId = Array.isArray(swap.requester) ? swap.requester[0] : swap.requester;
    const tgtId = Array.isArray(swap.targetStaff) ? swap.targetStaff[0] : swap.targetStaff;
    const reqDate = swap.requesterDate?.slice(0, 10) ?? '';
    const tgtDate = swap.targetDate?.slice(0, 10) ?? reqDate;
    const reqCode = swap.requesterShiftCode ?? '';
    const tgtCode = swap.targetShiftCode ?? '';

    if (!reqId || !tgtId || !reqDate || !reqCode) {
      throw new ZiteError('BAD_REQUEST', 'Incomplete swap details.');
    }

    const allStaff = await loadStaff();
    const reqName = allStaff.find(s => s.id === reqId)?.name ?? 'Staff';
    const tgtName = allStaff.find(s => s.id === tgtId)?.name ?? 'Staff';

    if (swap.type === 'Open Shift') {
      await upsertEntries(
        [
          { staffId: reqId, date: reqDate, code: 'Off', note: `Open shift covered by ${tgtName}` },
          { staffId: tgtId, date: reqDate, code: reqCode, note: `Covered open shift from ${reqName}` },
        ],
        context.user.email,
      );
    } else if (reqDate === tgtDate) {
      await upsertEntries(
        [
          { staffId: reqId, date: reqDate, code: tgtCode, note: `Swapped shift with ${tgtName}` },
          { staffId: tgtId, date: reqDate, code: reqCode, note: `Swapped shift with ${reqName}` },
        ],
        context.user.email,
      );
    } else {
      await upsertEntries(
        [
          { staffId: reqId, date: reqDate, code: 'Off', note: `Swapped with ${tgtName} (${tgtDate})` },
          { staffId: reqId, date: tgtDate, code: tgtCode, note: `Swapped with ${tgtName}` },
          { staffId: tgtId, date: tgtDate, code: 'Off', note: `Swapped with ${reqName} (${reqDate})` },
          { staffId: tgtId, date: reqDate, code: reqCode, note: `Swapped with ${reqName}` },
        ],
        context.user.email,
      );
    }

    await zite.shiftSwaps.update({ id: swap.id, record: { status: 'Approved' } });
    await notifySwapDecision(swap, 'Approved');
  });

export const getPendingSwapsForManager = signedInFn({
  method: 'GET',
  description: 'Lists shift swaps awaiting manager approval',
}).handler(async ({ context }) => {
  await requireAdmin(context.user);
  const [swaps, staff, codes, settings, holidays, leaveRequests] = await Promise.all([
    loadSwaps(),
    loadStaff(),
    loadCodes(),
    loadSettings(),
    loadHolidays(),
    loadLeaveRequests(),
  ]);
  const pending = swaps.filter(s => s.status === 'Awaiting Manager');
  if (!pending.length) return [];

  const dates = pending.flatMap(s => [s.requesterDate, s.targetDate].filter(Boolean)).sort();
  const entries = await loadEntries(addDays(dates[0], -14), addDays(dates[dates.length - 1], 14));
  const base = {
    staff,
    codes,
    settings,
    entries,
    holidayEntries: [],
    holidays,
    sick: [],
    lieu: [],
    swaps,
    leaveRequests,
    leaveAdjustments: [],
    leavePlan: [],
  };

  return pending.map(sw => {
    // A fresh grid per swap: the old code mutated one Rota and restored it by hand, so a throw halfway
    // through left every later row previewed against a grid that still had the previous swap applied.
    const rota = new Rota(base);
    const req = staff.find(s => s.id === sw.requesterId);
    const tgt = staff.find(s => s.id === sw.targetStaffId);
    const issues: string[] = [];
    if (req && tgt && sw.requesterDate) {
      if (sw.type === 'Open Shift') {
        const tgtIssues = rota.previewIssues(tgt, sw.requesterDate, sw.requesterShiftCode);
        if (tgtIssues.length) issues.push(`${tgt.name}: ${tgtIssues.join(', ')}`);
      } else if (sw.targetDate) {
        if (sw.requesterDate !== sw.targetDate) {
          rota.set(req.id, sw.requesterDate, 'Off');
          rota.set(tgt.id, sw.targetDate, 'Off');
        }
        const reqIssues = rota.previewIssues(req, sw.targetDate, sw.targetShiftCode);
        const tgtIssues = rota.previewIssues(tgt, sw.requesterDate, sw.requesterShiftCode);
        if (reqIssues.length) issues.push(`${req.name}: ${reqIssues.join(', ')}`);
        if (tgtIssues.length) issues.push(`${tgt.name}: ${tgtIssues.join(', ')}`);
      }
    }
    return {
      ...sw,
      requesterName: req?.name ?? 'Unknown',
      requesterDept: req?.department ?? '',
      targetStaffName: tgt?.name ?? 'Unknown',
      targetDept: tgt?.department ?? '',
      issues,
    };
  });
});

export const downloadAppraisalPdf = signedInFn({
  method: 'POST',
  description: 'Renders one appraisal as a printable PDF for the staff file',
})
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const detail = await loadAppraisalDetail(data.id);
    const safeName = detail.person.name.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'staff';
    const { url } = await ZitePdf.renderHtml({
      html: appraisalHtml(detail),
      filename: `Onelife_Appraisal_${safeName}_${detail.appraisal.periodTo || 'draft'}.pdf`,
    });
    return { url };
  });

export const getDeployments = signedInFn({ method: 'GET', description: 'Who holds each station on a date' })
  .validator(z.object({ date: iso }))
  .handler(async ({ data }) => loadDeployments(data.date));

export const saveDeployments = signedInFn({ method: 'POST', description: 'Sets the station holders for a date' })
  .validator(
    z.object({
      date: iso,
      rows: z
        .array(
          z.object({
            station: z.string().min(1).max(40),
            staffId: z.string().min(1),
            note: z.string().max(160).optional(),
          }),
        )
        .max(200),
    }),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    // The station travels as a string from the client; anything off the list is dropped rather than stored.
    const rows = data.rows
      .map(row => ({ ...row, station: stationOf(row.station) }))
      .filter((row): row is Holder => Boolean(row.station));
    const saved = await replaceDeployments(data.date, rows.map(r => ({ ...r, station: r.station! })));
    return { saved };
  });
