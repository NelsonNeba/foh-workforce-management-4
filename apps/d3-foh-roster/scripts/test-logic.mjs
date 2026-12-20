#!/usr/bin/env node
/**
 * Logic tests for the parts that decide money and entitlements: the rota rule engine, the leave
 * accrual, and the auto-schedule generator. Run with:  node scripts/test-logic.mjs
 *
 * The three modules are pure (no React, no database), so they bundle statically with esbuild and
 * run as plain JS. Nothing here touches the live database.
 */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src');
const dir = mkdtempSync(join(tmpdir(), 'd3-logic-'));
const entry = join(dir, 'entry.ts');
writeFileSync(
  entry,
  [
    `export * from '${join(src, 'lib/rota.ts').replace(/\\/g, '/')}';`,
    `export { accruedInYear, accrualStart, bookableFor, monthlyCredit, summarizeAnnualLeave, defaultLeaveDays, leaveEndDate, LEAVE_DEFAULT_DAYS, LEAVE_LAW_NOTES, findOverlap, workingDaysBetween } from '${join(src, 'lib/leave.ts').replace(/\\/g, '/')}';`,
    `export { buildDraft, draftIssues } from '${join(src, 'lib/draft.ts').replace(/\\/g, '/')}';`,
    `export { checkPlan, daysPerMonth, monthTotals, usedInMonth } from '${join(src, 'lib/leave-plan.ts').replace(/\\/g, '/')}';`,
    `export { sickDaysUsed, sickDaysBefore, sickSpells, bradford, sickTierForDay, SICK_DAYS_MAX, withinProbation } from '${join(src, 'lib/sick-tier.ts').replace(/\\/g, '/')}';`,
    `export { chargedDays, collectWarnings, holidaySet } from '${join(src, 'lib/warnings.ts').replace(/\\/g, '/')}';`,
  ].join('\n'),
);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: join(dir, 'bundle.mjs'), logLevel: 'silent' });
const mod = await import(pathToFileURL(join(dir, 'bundle.mjs')).href);
rmSync(dir, { recursive: true, force: true });

let passed = 0;
const failures = [];
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) passed += 1;
  else failures.push(`${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};
const near = (name, actual, expected, tol = 0.001) => {
  const ok = typeof actual === 'number' && Math.abs(actual - expected) <= tol;
  if (ok) passed += 1;
  else failures.push(`${name}: expected ~${expected}, got ${actual}`);
};

const {
  addDays, dow, isWeekend, toMin, mondayOf, monthDays, Rota, personMonth, buildDraft, draftIssues, paidHoursIn, monthCap,
  isPendingOff, unknownCodes, PENDING_OFF,
  absenceOn, parentalWindowEnd,
  monthlyCredit, accruedInYear, accrualStart, summarizeAnnualLeave, bookableFor,
  defaultLeaveDays, leaveEndDate, LEAVE_LAW_NOTES, findOverlap, workingDaysBetween, unclassifiedRuns,
  sickDaysUsed, sickDaysBefore, sickSpells, bradford, sickTierForDay, withinProbation, sickDaysInRange,
} = mod;

// ── dates ───────────────────────────────────────────────────────────────────
check('addDays crosses year', addDays('2026-12-31', 1), '2027-01-01');
check('addDays crosses month back', addDays('2026-03-01', -1), '2026-02-28');
check('dow Wednesday', dow('2026-12-02'), 3);
check('isWeekend Saturday', isWeekend('2026-12-05'), true);
check('mondayOf Sunday rolls back', mondayOf('2026-12-06'), '2026-11-30');
check('monthDays February 2028', monthDays('2028-02').length, 29);
check('toMin', toMin('05:30'), 330);

// ── fixtures ───────────────────────────────────────────────────────────────
const codes = [
  { id: 'c1', code: '05:00-16:00', label: 'Opening', startTime: '05:00', endTime: '16:00', breakMinutes: 60, paidHours: 10, colorHex: '#cfe8ff', isWorkingShift: true, kind: 'Working', sortOrder: 0 },
  { id: 'c2', code: '13:00-00:00', label: 'Closing', startTime: '13:00', endTime: '00:00', breakMinutes: 60, paidHours: 10, colorHex: '#d9d2f0', isWorkingShift: true, kind: 'Working', sortOrder: 1 },
  { id: 'c3', code: 'Off', label: 'Off', startTime: '', endTime: '', breakMinutes: 0, paidHours: 0, colorHex: '#eeeeee', isWorkingShift: false, kind: 'Off', sortOrder: 2 },
  { id: 'c4', code: 'Vacation', label: 'Vacation', startTime: '', endTime: '', breakMinutes: 0, paidHours: 0, colorHex: '#eeeeee', isWorkingShift: false, kind: 'Vacation', sortOrder: 3 },
  { id: 'c5', code: 'Legacy', label: 'Legacy', startTime: '', endTime: '', breakMinutes: 0, paidHours: 0, colorHex: '#eeeeee', isWorkingShift: false, kind: '', sortOrder: 4 },
  { id: 'c6', code: 'Maternity', label: 'Maternity leave', startTime: '', endTime: '', breakMinutes: 0, paidHours: 0, colorHex: '#fbe2ec', isWorkingShift: false, kind: 'Maternity', sortOrder: 5 },
  { id: 'c7', code: 'PH', label: 'Public holiday', startTime: '', endTime: '', breakMinutes: 0, paidHours: 0, colorHex: '#fff2cc', isWorkingShift: false, kind: 'Holiday', sortOrder: 6 },
  { id: 'c8', code: 'Sick', label: 'Sick', startTime: '', endTime: '', breakMinutes: 0, paidHours: 0, colorHex: '#fde2e2', isWorkingShift: false, kind: 'Sick', sortOrder: 7 },
];
const staff = [
  { id: 's1', name: 'A', role: 'Barista', department: 'Coffee', filterGroup: 'Coffee', isManager: false, isPic: false, weeklyCapDays: 5, hourlyRate: 12, phoneNotes: '', notes: '', email: '', sortOrder: 0, patternA: ['05:00-16:00','05:00-16:00','Off','05:00-16:00','Off','Off','Off'], patternB: [], active: true, annualLeaveAllowance: 30, emergencyContact: '', skills: [], certExpiryDate: '', hireDate: '' },
  { id: 's2', name: 'B', role: 'Manager', department: 'Floor Opening', filterGroup: 'Floor', isManager: true, isPic: false, weeklyCapDays: 5, hourlyRate: 20, phoneNotes: '', notes: '', email: '', sortOrder: 1, patternA: Array(7).fill('05:00-16:00'), patternB: [], active: true, annualLeaveAllowance: 30, emergencyContact: '', skills: [], certExpiryDate: '', hireDate: '' },
];
const settings = { minRestHours: 11, maxConsecutiveDays: 5, minManagersPerDay: 1, phLieuRate: 1, phLieuAlert: 3, utcOffset: 4, cover: {} };
const data = { staff, codes, settings, entries: [], holidayEntries: [], holidays: [], sick: [], lieu: [], swaps: [], leaveRequests: [], leaveAdjustments: [] };
const week = ['2026-11-30','2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05','2026-12-06'];

// ── rule engine ────────────────────────────────────────────────────────────
const roster = { ...data, entries: week.map((date, i) => ({ staffId: 's2', date, code: i === 2 ? 'Off' : '05:00-16:00', note: '' })) };
const rota = new Rota(roster);
check('runLength counts the run ending today', rota.runLength('s2', '2026-12-01'), 2);
check('runLength stops at the off day', rota.runLength('s2', '2026-12-04'), 2);
check('weekTotal', rota.weekTotal('s2', '2026-11-30'), 6);
check('overnight end rolls to 1440', rota.times('13:00-00:00').end, 1440);
const r2 = new Rota({ ...data, entries: [
  { staffId: 's1', date: '2026-12-01', code: '13:00-00:00', note: '' },
  { staffId: 's1', date: '2026-12-02', code: '05:00-16:00', note: '' },
] });
check('restGap after a midnight close', r2.restGap('s1', '2026-12-02'), 5);
check('kind reads the column', rota.kind('Vacation'), 'Vacation');
check('kind falls back for legacy rows', rota.kind('Legacy'), 'Off');
check('kind treats an empty cell as Off', rota.kind(''), 'Off');
check('kind treats a deleted code as Off', rota.kind('No Such Code'), 'Off');
const month = personMonth(new Rota({ ...data, entries: week.map((date, i) => ({ staffId: 's2', date, code: i === 2 ? 'Vacation' : '05:00-16:00', note: '' })) }), staff[1], week);
check('personMonth buckets reconcile with the month', month.days + month.off + month.vacation + month.leave + month.sick + month.ph, week.length);
check('personMonth counts vacation by kind', month.vacation, 1);
const matMonth = personMonth(new Rota({ ...data, staff: [staff[1]], entries: week.map((date, i) => ({ staffId: 's2', date, code: i === 2 ? 'Maternity' : '05:00-16:00', note: '' })) }), { ...staff[1], absenceKind: '' }, week);
check('maternity is its own bucket, not vacation', [matMonth.vacation, matMonth.leave], [0, 1]);
check('personMonth derives closing from hours', personMonth(new Rota({ ...data, entries: [{ staffId: 's1', date: '2026-12-01', code: '13:00-00:00', note: '' }] }), staff[0], ['2026-12-01']).closing, 1);

// ── leave accrual ──────────────────────────────────────────────────────────
near('monthly credit is allowance / 12', monthlyCredit(30), 2.5);
check('no credit before accrual starts', accruedInYear(30, '', 2027, '2027-12-31'), 0);
near('February accrual', accruedInYear(30, '2027-01-01', 2027, '2027-02-28'), 5);
near('full year caps at the entitlement', accruedInYear(30, '2027-01-01', 2027, '2027-12-31'), 30);
near('mid-month hire prorates the first month', accruedInYear(30, '2027-11-16', 2027, '2027-12-31'), 3.75);
check('hire date starts accrual', accrualStart([], '2026-05-09'), '2026-05-09');
check('opening balance defers accrual to the next month', accrualStart([{ id: 'a', description: '', staffId: 's1', date: '2026-12-02', type: 'Opening balance', days: 12, note: '' }], ''), '2027-01-01');
const opening = [{ id: 'a', description: 'Opening', staffId: 's1', date: '2026-12-02', type: 'Opening balance', days: 12, note: '' }];
const goLive = summarizeAnnualLeave({ annualLeaveAllowance: 30, hireDate: '' }, [], opening, '2026-12-02');
near('go-live balance equals the grandfathered days', goLive.balance, 12);
near('go-live books nothing yet this year', goLive.accruedThisYear, 0);
near('available includes the rest of the year once accrual starts', summarizeAnnualLeave({ annualLeaveAllowance: 30, hireDate: '' }, [], opening, '2027-01-31').available, 42);
const fiveTaken = [{ id: 'r1', summary: '', staffId: 's1', fromDate: '2026-03-01', toDate: '2026-03-05', leaveType: 'Annual Vacation', totalDays: 5, status: 'Approved', reason: '' }];
near('leave approved before the opening balance is not double-counted', summarizeAnnualLeave({ annualLeaveAllowance: 30, hireDate: '' }, fiveTaken, opening, '2026-12-02').balance, 12);
near('booking limit grows with the year', bookableFor({ annualLeaveAllowance: 30, hireDate: '' }, [], opening, '2027-06-05'), 42);
const pending = [{ id: 'r2', summary: '', staffId: 's1', fromDate: '2027-02-01', toDate: '2027-02-05', leaveType: 'Annual Vacation', totalDays: 5, status: 'Pending', reason: '' }];
near('pending holds its days', summarizeAnnualLeave({ annualLeaveAllowance: 30, hireDate: '' }, pending, opening, '2027-01-31').available, 37);

// ── auto schedule ─────────────────────────────────────────────────────────
const opts = { mode: 'week', weekStart: week[0], rotation: 1, patternStart: week[0], enforce: true };
const draft = buildDraft(data, week, opts);
for (const [kind,count] of Object.entries({Coverage:draft.attention.length,Rest:draft.shortRests,Skills:draft.skillGaps.length,Cap:draft.overCap})) check('Issue navigation: '+kind,draftIssues(draft,week).filter(i=>i.kind===kind).length,count);
check('draft covers both staff for the week', draft.cells.size, 14);
check('skill gaps flag uncertified working cells', draft.skillGaps.length, 3);
const certified = { ...data, staff: [{ ...staff[0], skills: ['Specialty Coffee / Barista'] }, staff[1]] };
check('no skill gap once the person holds the skill', buildDraft(certified, week, opts).skillGaps.length, 0);
const firstKey = draft.cells.keys().next().value;
const edited = buildDraft(data, week, opts, new Map([[firstKey, 'Off']]));
check('a manual edit is marked', Boolean(edited.cells.get(firstKey).edited), true);
check('an edit survives into the published cells', edited.cells.get(firstKey).code, 'Off');
const noop = buildDraft(data, week, opts, new Map([[firstKey, draft.generated.get(firstKey)]]));
check('choosing the generated code again is not an edit', noop.cells.get(firstKey).edited ?? false, false);
const rostered = buildDraft({ ...data, entries: [{ staffId: 's1', date: week[1], code: 'Vacation', note: '' }] }, week, opts);
check('a week with anything on it is not drafted at all', rostered.cells.size, 0);
check('the rostered week is reported instead', rostered.rosteredWeeks.length, 1);

// ── leave plan ─────────────────────────────────────────────────────────────
const { checkPlan, daysPerMonth, monthTotals, usedInMonth } = mod;
check('a range spanning two months splits by month', daysPerMonth('2027-02-27', '2027-03-02'), { '2027-02': 2, '2027-03': 2 });
const plan = [
  { id: 'p1', staffId: 's1', month: '2027-03', days: 10, note: '' },
  { id: 'p2', staffId: 's1', month: '2027-08', days: null, note: 'no cap' },
];
const noAssign = checkPlan(plan, [], 's1', '2027-07-01', '2027-07-05');
check('an unassigned month is refused', noAssign.ok, false);
check('the refusal names the month', noAssign.ok === false && noAssign.reason.includes('July 2027'), true);
check('an assigned uncapped month passes', checkPlan(plan, [], 's1', '2027-08-01', '2027-08-20').ok, true);
check('within the cap passes', checkPlan(plan, [], 's1', '2027-03-01', '2027-03-05').ok, true);
const booked = [{ id: 'r1', summary: '', staffId: 's1', fromDate: '2027-03-01', toDate: '2027-03-08', leaveType: 'Annual Vacation', totalDays: 8, status: 'Approved', reason: '' }];
check('used days count per month', usedInMonth(booked, 's1', '2027-03'), 8);
const overCap = checkPlan(plan, booked, 's1', '2027-03-20', '2027-03-25');
check('over the month cap is refused', overCap.ok, false);
check('the refusal states the arithmetic', overCap.ok === false && overCap.reason.includes('2.0d is left'), true);
check('pending requests hold their days too', usedInMonth([{ ...booked[0], status: 'Pending' }], 's1', '2027-03'), 8);
check('a declined request frees its days', usedInMonth([{ ...booked[0], status: 'Declined' }], 's1', '2027-03'), 0);
check('totals for a month', monthTotals(plan, '2027-03'), { staff: 1, days: 10, uncapped: 0 });
check('uncapped months are counted separately', monthTotals(plan, '2027-08'), { staff: 1, days: 0, uncapped: 1 });

// ── warnings and holiday refunds ──────────────────────────────────────────
const { chargedDays, collectWarnings, holidaySet } = mod;
check('a holiday inside a range is not charged', chargedDays('2027-03-01', '2027-03-05', new Set(['2027-03-03'])), { total: 5, hol: 1 });
check('holiday set from rows', [...holidaySet([{ date: '2027-03-03' }, { date: '2027-05-01' }])], ['2027-03-03', '2027-05-01']);

const wk = mondayOf('2027-03-10');
const planFree = { ...data, leavePlan: [] };
const clean = collectWarnings(planFree, []);
check('no changes, no warnings', clean.length, 0);

const restCase = collectWarnings(
  { ...planFree, entries: [{ staffId: 's1', date: wk, code: '13:00-00:00', note: '' }] },
  [{ staffId: 's1', date: addDays(wk, 1), code: '05:00-16:00' }],
);
check('a 5h turn-around is warned', restCase.some(w => w.kind === 'rest'), true);
check('the warning names the hours', restCase.find(w => w.kind === 'rest').message.includes('5h'), true);

const capCase = collectWarnings(
  { ...planFree, entries: [0, 1, 2, 3, 4].map(i => ({ staffId: 's1', date: addDays(wk, i), code: '05:00-16:00', note: '' })) },
  [{ staffId: 's1', date: addDays(wk, 5), code: '05:00-16:00' }],
);
check('a sixth working day is over the cap', capCase.some(w => w.kind === 'cap'), true);

const coverCase = collectWarnings(
  { ...planFree, settings: { ...settings, cover: { Total: { weekday: 3, weekend: 3 } } }, entries: [] },
  [{ staffId: 's1', date: addDays(wk, 1), code: '05:00-16:00' }],
);
check('a cover shortfall is warned', coverCase.some(w => w.kind === 'cover'), true);

const planCase = collectWarnings(planFree, [{ staffId: 's1', date: addDays(wk, 1), code: 'Vacation' }]);
check('leave outside the plan is warned on the grid too', planCase.some(w => w.kind === 'plan'), true);

const planned = collectWarnings(
  { ...planFree, leavePlan: [{ id: 'p', staffId: 's1', month: addDays(wk, 1).slice(0, 7), days: 10, note: '' }] },
  [{ staffId: 's1', date: addDays(wk, 1), code: 'Vacation' }],
);
check('an assigned month raises no plan warning', planned.some(w => w.kind === 'plan'), false);

// ── opening / closing sections ────────────────────────────────────────────
const sec = (role, shifts) => {
  const codes = [
    { id: 'a', code: '05:00-16:00', label: 'Opening', startTime: '05:00', endTime: '16:00', breakMinutes: 60, paidHours: 10, colorHex: '#fff', isWorkingShift: true, kind: 'Working', sortOrder: 0 },
    { id: 'b', code: '12:00-23:00', label: 'Closing', startTime: '12:00', endTime: '23:00', breakMinutes: 60, paidHours: 10, colorHex: '#fff', isWorkingShift: true, kind: 'Working', sortOrder: 1 },
    { id: 'c', code: 'Off', label: 'Off', startTime: '', endTime: '', breakMinutes: 0, paidHours: 0, colorHex: '#eee', isWorkingShift: false, kind: 'Off', sortOrder: 2 },
  ];
  const person = { ...staff[0], id: 'x', role };
  const entries = shifts.map((code, i) => ({ staffId: 'x', date: addDays('2027-03-01', i), code, note: '' }));
  const r = new Rota({ ...data, staff: [person], codes, entries, leavePlan: [] });
  return r.section('x', shifts.map((_, i) => addDays('2027-03-01', i)));
};
check('an explicit Opening role wins', sec('Floor Opening', ['12:00-23:00']), 'Opening');
check('an explicit Closing role wins', sec('Floor Closing', ['05:00-16:00']), 'Closing');
check('no role hint, opening shifts', sec('Barista', ['05:00-16:00', '05:00-16:00', 'Off']), 'Opening');
check('no role hint, closing shifts', sec('Barista', ['12:00-23:00', '12:00-23:00', '12:00-23:00']), 'Closing');
check('no shifts, no role hint', sec('Barista', ['Off', 'Off']), '');
check('section sort puts opening first', mod.sortBySection([{ id: 'b' }, { id: 'a' }], new Rota({ ...data, staff: [staff[0]], codes: [], entries: [], leavePlan: [] }), []).length, 2);

// ── roster bands ──────────────────────────────────────────────────────────
const segData = {
  ...data,
  staff: [
    { ...staff[0], id: 'f1', name: 'F1', department: 'Floor', role: 'Floor Opening' },
    { ...staff[0], id: 'f2', name: 'F2', department: 'Floor', role: 'Floor Opening' },
    { ...staff[0], id: 'f3', name: 'F3', department: 'Floor', role: 'Floor Opening' },
    { ...staff[0], id: 'g1', name: 'G1', department: 'Floor', role: 'Floor Closing' },
    { ...staff[0], id: 'g2', name: 'G2', department: 'Floor', role: 'Floor Closing' },
    { ...staff[0], id: 'g3', name: 'G3', department: 'Floor', role: 'Floor Closing' },
    { ...staff[0], id: 'c1', name: 'C1', department: 'Coffee', role: 'Barista' },
    { ...staff[0], id: 'c2', name: 'C2', department: 'Coffee', role: 'Barista' },
    { ...staff[0], id: 'c3', name: 'C3', department: 'Coffee', role: 'Barista' },
    { ...staff[0], id: 'c4', name: 'C4', department: 'Coffee', role: 'Barista' },
  ],
  entries: [
    { staffId: 'c1', date: '2027-03-01', code: '05:00-16:00', note: '' },
    { staffId: 'c2', date: '2027-03-01', code: '05:00-16:00', note: '' },
    { staffId: 'c3', date: '2027-03-01', code: '13:00-00:00', note: '' },
    { staffId: 'c4', date: '2027-03-01', code: '13:00-00:00', note: '' },
  ],
  leavePlan: [],
};
const segRota = new Rota(segData);
const segLabels = mod.rosterSegments(segData.staff, segRota, ['2027-03-01'], ['Floor', 'Coffee']).map(s => s.label);
check('only the floor divides into bands', segLabels, ['Floor · Opening', 'Floor · Closing', 'Coffee']);
check('the split is judged on the whole team', mod.sectionedDepartments(segData.staff, segRota, ['2027-03-01'], ['Floor', 'Coffee']), ['Floor']);
const coffeeOnly = segData.staff.filter(s => s.department === 'Coffee' && segRota.section(s.id, ['2027-03-01']) === 'Opening');
check('a filter keeps coffee a whole band', mod.rosterSegments(coffeeOnly, segRota, ['2027-03-01'], ['Floor', 'Coffee'], 'Opening', ['Floor']).map(s => s.label), ['Coffee']);

// ── absence blocks: maternity / parental ────────────────────────────────────
const onLeave = { ...staff[1], absenceKind: 'Maternity', absenceFrom: '2026-11-30', absenceTo: '2026-12-03' };
check('absenceOn covers the first day', absenceOn(onLeave, '2026-11-30'), 'Maternity');
check('absenceOn covers the last day', absenceOn(onLeave, '2026-12-03'), 'Maternity');
check('absenceOn stops the day after', absenceOn(onLeave, '2026-12-04'), '');
check('no kind means no block', absenceOn(staff[1], '2026-11-30'), '');
check('a block with no end date covers one day', absenceOn({ ...staff[1], absenceKind: 'Maternity', absenceFrom: '2026-12-01' }, '2026-12-01'), 'Maternity');
check('parental window ends six months after the birth', parentalWindowEnd({ ...staff[1], birthDate: '2026-03-04' }), '2026-09-04');
check('no birth date means no window', parentalWindowEnd(staff[1]), '');

const blocked = { ...data, staff: [staff[0], onLeave] };
const bd = buildDraft(blocked, week, opts);
check('a stale manual edit cannot replace a new staff block',buildDraft(blocked,week,opts,new Map([['s2|2026-12-01','Off']])).cells.get('s2|2026-12-01').code,'Maternity');
check('a block outranks the working pattern', bd.cells.get('s2|2026-12-01').code, 'Maternity');
check('never drafted inside the block', bd.cells.get('s2|2026-12-02').code, 'Maternity');
check('drafting resumes after the block', bd.cells.get('s2|2026-12-05').code, '05:00-16:00');
check('the draft reports who is away', bd.unavailable.length, 1);
check('unavailable counts only days in range', bd.unavailable[0].days, 4);
check('no block, nobody unavailable', draft.unavailable.length, 0);

const matReq = [{ id: 'm1', summary: '', staffId: 's2', fromDate: '2026-11-30', toDate: '2027-01-28', leaveType: 'Maternity', totalDays: 60, status: 'Approved', reason: '' }];
// ── statutory request lengths (Federal Decree-Law 33/2021) ─────────────────
check('maternity opens at 60 days', defaultLeaveDays('Maternity'), 60);
check('parental opens at 5 days', defaultLeaveDays('Parental'), 5);
check('bereavement opens at the 3-day case', defaultLeaveDays('Bereavement'), 3);
check('annual vacation opens at 30', defaultLeaveDays('Annual Vacation'), 30);
check('lieu day opens at one day', defaultLeaveDays('Lieu Day'), 1);
check('unpaid leave opens at one day', defaultLeaveDays('Unpaid Leave'), 1);
check('an unknown type keeps whatever it had', defaultLeaveDays('Study Leave', 4), 4);
check('one day from 7 Dec ends the same day', leaveEndDate('Lieu Day', '2026-12-07', 1), '2026-12-07');
check('30 days from 7 Dec ends 5 Jan', leaveEndDate('Annual Vacation', '2026-12-07', 30), '2027-01-05');
check('60 days from 7 Dec ends 4 Feb', leaveEndDate('Maternity', '2026-12-07', 60), '2027-02-04');
check('parental from a Friday ends the next Thursday', leaveEndDate('Parental', '2026-12-04', 5), '2026-12-10');
check('parental from a Saturday starts counting on Monday', leaveEndDate('Parental', '2026-12-05', 5), '2026-12-11');
check('every legal type has a note', ['Annual Vacation', 'Maternity', 'Parental', 'Bereavement'].every(t => Boolean(LEAVE_LAW_NOTES[t])), true);

near('maternity leaves the annual balance alone', summarizeAnnualLeave({ annualLeaveAllowance: 30, hireDate: '' }, matReq, opening, '2026-12-02').balance, 12);
const bereaved = [...matReq, { id: 'b1', summary: '', staffId: 's2', fromDate: '2026-12-10', toDate: '2026-12-14', leaveType: 'Bereavement', totalDays: 5, status: 'Approved', reason: '' }];
near('bereavement and parental do not touch it either', summarizeAnnualLeave({ annualLeaveAllowance: 30, hireDate: '' }, bereaved, opening, '2026-12-02').balance, 12);


// ── paid hours and the month cap ────────────────────────────────────────────
// The bug this pins: hours were summed per roster row, so a 23-person rota multiplied one person's
// hours by 23 and My Shifts reported "1820h this month".
const weekWorked = new Rota({ ...data, entries: week.map(date => ({ staffId: 's1', date, code: '05:00-16:00', note: '' })) });
check('paidHoursIn counts each date once', paidHoursIn(weekWorked, 's1', [...week, ...week, ...week], [], 10), 77);
const twoStaffRows = week.flatMap(date => staff.map(s => ({ staffId: s.id, date, code: '05:00-16:00', note: '' })));
check(
  'a colleague in every row does not multiply the hours',
  paidHoursIn(new Rota({ ...data, entries: twoStaffRows }), 's1', twoStaffRows.map(e => e.date), [], 10),
  77,
);
const offHoliday = new Rota({ ...data, entries: week.map(date => ({ staffId: 's1', date, code: date === '2026-12-02' ? 'Off' : '05:00-16:00', note: '' })) });
check('an unworked public holiday is paid', paidHoursIn(offHoliday, 's1', ['2026-12-02'], ['2026-12-02'], 10), 10);
check('a worked public holiday is paid once', paidHoursIn(weekWorked, 's1', ['2026-12-02'], ['2026-12-02'], 10), 11);
check('a plain off day is not paid', paidHoursIn(offHoliday, 's1', ['2026-12-02'], [], 10), 0);

// A PH cell on a date the holiday table does not list: the roster is what the person was told, so it pays.
const phCellRota = new Rota({ ...data, entries: [{ staffId: 's1', date: '2026-12-04', code: 'PH', note: '' }] });
check('phOn reads a roster PH', phCellRota.phOn('s1', '2026-12-04'), true);
check('phOn is quiet on an ordinary day', phCellRota.phOn('s1', '2026-12-05'), false);
check('a roster PH pays without a calendar row', paidHoursIn(phCellRota, 's1', ['2026-12-04'], [], 10), 10);

// ── absence log rules ────────────────────────────────────────────────────
check(
  'overlap is detected',
  Boolean(findOverlap([{ fromDate: '2026-12-01', toDate: '2026-12-06', episodeKey: 'a' }], '2026-12-05', '2026-12-10')),
  true,
);
check(
  'adjacent episodes do not clash',
  findOverlap([{ fromDate: '2026-12-01', toDate: '2026-12-06', episodeKey: 'a' }], '2026-12-07', '2026-12-10'),
  null,
);
check(
  'an episode ignores its own rows when editing',
  findOverlap([{ fromDate: '2026-12-01', toDate: '2026-12-06', episodeKey: 'a' }], '2026-12-02', '2026-12-04', 'a'),
  null,
);
check('a Mon-Fri week is five working days', workingDaysBetween('2026-11-30', '2026-12-04'), 5);
check('a Mon-Sun week is still five', workingDaysBetween('2026-11-30', '2026-12-06'), 5);

// A Sick cell under a maternity block is a maternity day: the block wins over the grid.
const blockedStaff = { ...staff[0], absenceKind: 'Maternity', absenceFrom: '2026-12-02', absenceTo: '2026-12-04' };
const blockRota = new Rota({
  ...data,
  staff: [blockedStaff],
  entries: [
    { staffId: 's1', date: '2026-12-03', code: 'Sick', note: '' },
    { staffId: 's1', date: '2026-12-08', code: 'Sick', note: '' },
  ],
});
check('a sick cell inside a block is not unclassified', unclassifiedRuns(blockRota, ['2026-12-03']).length, 0);
check('a sick cell outside a block still is', unclassifiedRuns(blockRota, ['2026-12-08']).length, 1);

// Bereavement is a block like maternity and parental: the roster must treat those days as away.
const bereavedBlock = { ...staff[0], absenceKind: 'Bereavement', absenceFrom: '2026-12-07', absenceTo: '2026-12-09' };
check('a bereavement block marks the days away', absenceOn(bereavedBlock, '2026-12-08'), 'Bereavement');
check('and ends when the block ends', absenceOn(bereavedBlock, '2026-12-10'), '');

// ── sick leave tiers (Article 31) ─────────────────────────────────────────
check('day 1 is full pay', sickTierForDay(1), 'Full pay');
check('day 15 is still full pay', sickTierForDay(15), 'Full pay');
check('day 16 drops to half pay', sickTierForDay(16), 'Half pay');
check('day 45 is still half pay', sickTierForDay(45), 'Half pay');
check('day 46 becomes unpaid', sickTierForDay(46), 'Unpaid');
check('day 90 is the last unpaid day', sickTierForDay(90), 'Unpaid');
check('day 91 is over the limit', sickTierForDay(91), 'Over 90 days');

const sickEps = [
  { staffId: 's1', fromDate: '2026-11-28', toDate: '2026-11-30' },
  { staffId: 's1', fromDate: '2026-12-01', toDate: '2026-12-05' },
  { staffId: 's2', fromDate: '2026-12-01', toDate: '2026-12-03' },
];
check('a span across the new year counts only this year', sickDaysUsed(sickEps, 's1', '2026'), 8);
check('another person does not add to it', sickDaysUsed(sickEps, 's2', '2026'), 3);
check('days before a date', sickDaysBefore(sickEps, 's1', '2026-12-03'), 5);
check('probation covers the first six months', withinProbation('2026-07-01', '2026-10-01'), true);
check('probation ends after six months', withinProbation('2026-07-01', '2027-02-02'), false);

// ── spells, Bradford and the ledger rule ──────────────────────────────────
const splitEpisode = [
  { staffId: 's1', fromDate: '2026-11-28', toDate: '2026-11-30', episodeKey: 'k1' },
  { staffId: 's1', fromDate: '2026-12-01', toDate: '2026-12-03', episodeKey: 'k1' },
  { staffId: 's1', fromDate: '2026-12-20', toDate: '2026-12-20', episodeKey: 'k2' },
];
check('a month-split episode is one spell', sickSpells(splitEpisode, 's1', '2026'), 2);
check('Bradford is spells squared times days', bradford(3, 10), 90);

// Sick counts from the log and the cells, on days due in - but not on a rest day.
const ledgerRota = new Rota({
  ...data,
  staff: [{ ...staff[0], patternA: [] }],
  entries: [{ staffId: 's1', date: '2026-12-05', code: 'Sick', note: '' }],
  sick: [{ id: 'x9', staffId: 's1', fromDate: '2026-12-07', toDate: '2026-12-07', month: '2026-12', episodeKey: 'k9', status: 'Pending', evidence: '', note: '', totalDays: 1, certificates: [] }],
});
check('a logged sick day counts even when never painted', sickDaysInRange(ledgerRota, 's1', ['2026-12-07']), 1);
check('a painted sick Saturday does not', sickDaysInRange(ledgerRota, 's1', ['2026-12-05']), 0);
check('both together count once', sickDaysInRange(ledgerRota, 's1', ['2026-12-05', '2026-12-07']), 1);

const dec = monthDays('2026-12');
check('monthCap scales the weekly cap to the month', monthCap(dec, [], 5), 22);
check('monthCap takes weekday holidays off the target', monthCap(dec, ['2026-12-02', '2026-12-03'], 5), 20);
check('monthCap ignores a holiday on a rest day', monthCap(dec, ['2026-12-05'], 5), 22);

// A day-off request is a pseudo-code with no Shift Codes row: it must not block a save, in either spelling.
check('canonical spelling is the codes row', PENDING_OFF, 'Offset');
check('pending off canonical', isPendingOff('Offset'), true);
check('pending off legacy spelling still counts', isPendingOff('Pending OFF'), true);
check('pending off not a shift', isPendingOff('Off'), false);
check('pending off empty', isPendingOff(''), false);
const knownCodes = ['Off', 'Sick', '07:00-18:00'];
check('unknownCodes flags a deleted code', unknownCodes(['07:00-18:00', '09:00-20:00'], knownCodes), ['09:00-20:00']);
check('unknownCodes accepts known', unknownCodes(['Off', 'Sick'], knownCodes), []);
check('unknownCodes accepts offset', unknownCodes(['Offset'], knownCodes), []);
check('unknownCodes accepts the legacy spelling', unknownCodes(['Pending OFF'], knownCodes), []);
check('unknownCodes ignores blanks', unknownCodes(['', 'Off'], knownCodes), []);
check('unknownCodes dedupes', unknownCodes(['Gone', 'Gone'], knownCodes), ['Gone']);

// The schedule patches its cached month with saved rows instead of refetching it.
const cacheBefore = [
  { staffId: 's1', date: '2026-12-01', code: 'A', note: '' },
  { staffId: 's2', date: '2026-12-01', code: 'B', note: '' },
];
const oneSaved = [{ staffId: 's1', date: '2026-12-01', code: 'C', note: '' }];
check('merge replaces the same cell', mod.mergeEntries(cacheBefore, oneSaved).filter(e => e.staffId === 's1').map(e => e.code), ['C']);
check('merge keeps every other cell', mod.mergeEntries(cacheBefore, oneSaved).length, 2);
check('merge appends a new cell', mod.mergeEntries(cacheBefore, [{ staffId: 's1', date: '2026-12-02', code: 'D', note: '' }]).length, 3);
check('merge collapses a repeated key in the batch', mod.mergeEntries([], [{ staffId: 's1', date: '2026-12-02', code: 'C', note: '' }, { staffId: 's1', date: '2026-12-02', code: 'D', note: '' }]).length, 1);

console.log(`${passed} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log('  FAIL ' + f);
  process.exit(1);
}
