/**
 * Logic tests for the team overview. Its own bundle: the overview reads the roster but shares no
 * fixtures with test-logic.mjs, and a separate file keeps each suite readable.
 * Run: node scripts/test-team.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src');
const dir = mkdtempSync(join(tmpdir(), 'd3-team-'));
const entry = join(dir, 'entry.ts');
writeFileSync(
  entry,
  `export * from '${join(src, 'lib/team-overview.ts').replace(/\\/g, '/')}';\n` +
    `export { Rota } from '${join(src, 'lib/rota.ts').replace(/\\/g, '/')}';\n`,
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

const person = (over) => ({
  id: 's1', name: 'A', role: 'Barista', department: 'Coffee', filterGroup: 'Coffee',
  isManager: false, isPic: false, weeklyCapDays: 5, hourlyRate: 12, phoneNotes: '', notes: '',
  email: '', sortOrder: 0, patternA: [], patternB: [], active: true, annualLeaveAllowance: 30,
  emergencyContact: '', skills: [], certExpiryDate: '', hireDate: '', absenceKind: '',
  absenceFrom: '', absenceTo: '', birthDate: '', dateOfBirth: '', leftOn: '', ...over,
});
const codes = [
  { id: 'c1', code: '05:00-16:00', label: 'Opening', startTime: '05:00', endTime: '16:00', breakMinutes: 60, paidHours: 10, colorHex: '#cfe8ff', isWorkingShift: true, kind: 'Working', sortOrder: 0 },
  { id: 'c2', code: 'Vacation', label: 'Annual leave', startTime: '', endTime: '', breakMinutes: 0, paidHours: 0, colorHex: '#eeeeee', isWorkingShift: false, kind: 'Vacation', sortOrder: 1 },
  { id: 'c3', code: 'Absent', label: 'Absent (unauthorised)', startTime: '', endTime: '', breakMinutes: 0, paidHours: 0, colorHex: '#fecaca', isWorkingShift: false, kind: 'Absent', sortOrder: 2 },
];
const data = (over = {}) => ({
  staff: [person(), person({ id: 's2', name: 'B' })],
  codes,
  settings: { minRestHours: 11, maxConsecutiveDays: 6, minManagersPerDay: 1, phLieuRate: 1, phLieuAlert: 3, utcOffset: 4, cover: {} },
  entries: [], holidayEntries: [], holidays: [], sick: [], lieu: [], swaps: [],
  leaveRequests: [], leaveAdjustments: [], leavePlan: [],
  ...over,
});

const today = '2026-12-02';

check('a birthday later this year stays this year', mod.nextOccurrence('1990-12-20', today), '2026-12-20');
check('a birthday already passed rolls to next year', mod.nextOccurrence('1990-03-04', today), '2027-03-04');
check('29 February lands on 28 in a common year', mod.nextOccurrence('1992-02-29', '2027-01-10'), '2027-02-28');
check('29 February stays on 29 in a leap year', mod.nextOccurrence('1992-02-29', '2028-01-10'), '2028-02-29');
check('no birth date, no occurrence', mod.nextOccurrence('', today), '');

check('turnover is null until a leaver date exists, not 0', mod.turnover(data().staff, today), null);
const leavers = [person({ leftOn: '2026-06-30' }), person({ id: 's2' }), person({ id: 's3' })];
near('turnover counts the leaver over everyone on the books', mod.turnover(leavers, today), 33.333, 0.01);
check('a leaver from last year is not this year\u2019s leaver', mod.leaversYtd([person({ leftOn: '2025-06-30' })], today).length, 0);

check('new hires count only this year', mod.newHiresYtd([person({ hireDate: '2026-02-01' }), person({ id: 's2', hireDate: '2025-02-01' })], today).length, 1);
check('tenure averages only the people with a hire date', mod.avgTenure([person({ hireDate: '2020-12-02' }), person({ id: 's2' })], today).coverage, 1);
check('tenure is null when nobody has a hire date', mod.avgTenure([person()], today).years, null);

const off = data({
  staff: [person(), person({ id: 's2', absenceKind: 'Maternity', absenceFrom: '2026-12-02', absenceTo: '2026-12-10' })],
  entries: [{ staffId: 's1', date: today, code: '05:00-16:00', note: '' }],
});
check('off today ignores people who are working', mod.offToday(off, today).total, 1);
check('off today counts the block, not the empty cell', mod.offToday(off, today).byKind, { Maternity: 1 });

const ann = mod.anniversaries([person({ hireDate: '2020-12-15' })], today, 30);
check('anniversary inside the window', ann.length, 1);
check('anniversary years', ann[0].years, 6);
check('no anniversary outside the window', mod.anniversaries([person({ hireDate: '2020-11-15' })], today, 30).length, 0);
check('a first-year anniversary counts', mod.anniversaries([person({ hireDate: '2025-12-15' })], today, 30)[0].years, 1);

const daysOff = mod.daysOffByType(data({
  leaveRequests: [
    { id: 'l1', summary: '', staffId: 's1', fromDate: '2026-02-01', toDate: '2026-02-05', leaveType: 'Annual Vacation', totalDays: 5, status: 'Approved', reason: '' },
    { id: 'l2', summary: '', staffId: 's1', fromDate: '2026-03-01', toDate: '2026-03-02', leaveType: 'Unpaid Leave', totalDays: 2, status: 'Pending', reason: '' },
  ],
  sick: [{ id: 'k1', staffId: 's1', fromDate: '2026-04-01', toDate: '2026-04-03', month: '2026-04', episodeKey: 'e1', status: 'Justified', evidence: '', note: '', totalDays: 3, certificates: [] }],
}), today);
check('days off by type ignores requests that are not approved', daysOff, [
  { type: 'Annual Vacation', days: 5 },
  { type: 'Sick', days: 3 },
]);

const kpiData = data({ staff: [person({ weeklyCapDays: 5, patternA: [] }), person({ id: 's2', department: 'Coffee' })], entries: [
  { staffId: 's1', date: '2026-12-01', code: '05:00-16:00', note: '' },
  { staffId: 's2', date: '2026-12-02', code: '05:00-16:00', note: '' },
], sick: [{ id: 'k1', staffId: 's1', fromDate: '2026-12-03', toDate: '2026-12-03', month: '2026-12', episodeKey: 'e1', status: 'Justified', evidence: '', note: '', totalDays: 1, certificates: [] }] });
const k = mod.periodKpis(kpiData, '2026-12-01', '2026-12-07');
check('kpis count the days in the period', k.days, 7);
check('kpis sum scheduled hours', k.scheduledHours, 22);
// Ten cap days (two staff x five) at the venue's eleven-hour shift.
check('kpis capacity is cap days x standard day', k.capacityHours, Math.round((7 / 7) * 10 * 11));
check('kpis count sick days', k.sickDays, 1);
check('kpis absence rate is sick+leave over expected', Math.round(k.absenceRate), Math.round((1 / 3) * 100));
check('kpis list the short days', k.coverShort, 0);
const withTarget = data({ settings: { ...kpiData.settings, cover: { Total: { weekday: 10, weekend: 10 } } }, entries: kpiData.entries });
check('cover shortfall counts a day below target', mod.periodKpis(withTarget, '2026-12-01', '2026-12-02').coverShort, 2);
check('headcount by department merges bands back to departments', mod.headcountByDepartment(data({ staff: [person(), person({ id: 's2', department: 'Coffee' }), person({ id: 's3', department: 'Floor' })] }), today), [
  { department: 'Coffee', people: 2 },
  { department: 'Floor', people: 1 },
]);
check('a leaver drops out of today\u2019s headcount', mod.headcountByDepartment(data({ staff: [person({ leftOn: '2026-11-30' })] }), today), []);

// A public holiday is not capacity: two weekday holidays made a five-day person look ~20 hours idle.
const oneStaff = { ...kpiData, staff: [kpiData.staff[0]], holidays: [] };
const oneHoliday = { ...oneStaff, holidays: [{ id: 'h1', name: 'National Day', date: '2026-12-02' }] };
const capBase = mod.periodKpis(oneStaff, '2026-12-01', '2026-12-07').capacityHours;
const capHoliday = mod.periodKpis(oneHoliday, '2026-12-01', '2026-12-07').capacityHours;
check('a seven-day window is one week of capacity', capBase, 55);
check('a weekday holiday comes off capacity', capBase - capHoliday, 11);

// ── absenteeism counts scheduled days only ────────────────────────────────
const weekendSick = data({
  staff: [person({ weeklyCapDays: 5, patternA: [] })],
  sick: [{ id: 'w1', staffId: 's1', fromDate: '2026-12-04', toDate: '2026-12-07', month: '2026-12', episodeKey: 'w1', status: 'Justified', evidence: '', note: '', totalDays: 4, certificates: [] }],
});
check('sick across a weekend counts the working days only', mod.periodKpis(weekendSick, '2026-12-04', '2026-12-07').sickDays, 2);

const unauth = data({
  staff: [person({ weeklyCapDays: 5, patternA: [] })],
  entries: [{ staffId: 's1', date: '2026-12-01', code: 'Absent', note: '' }],
});
const u = mod.periodKpis(unauth, '2026-12-01', '2026-12-01');
check('a no-show counts as unauthorised', u.unauthorisedDays, 1);
check('and moves the absence rate, not the leave rate', [Math.round(u.absenceRate), Math.round(u.leaveRate)], [100, 0]);

const booked = data({
  staff: [person({ weeklyCapDays: 5, patternA: [] })],
  entries: [{ staffId: 's1', date: '2026-12-01', code: 'Vacation', note: '' }],
});
const b = mod.periodKpis(booked, '2026-12-01', '2026-12-01');
check('booked holiday is leave, not absence', [Math.round(b.absenceRate), Math.round(b.leaveRate)], [0, 100]);

console.log(`${passed} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log('  FAIL ' + f);
  process.exit(1);
}
