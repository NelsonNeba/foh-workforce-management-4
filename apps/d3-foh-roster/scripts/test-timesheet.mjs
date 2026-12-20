/**
 * Timesheet rows: how a public holiday is presented and counted.
 * Run: node scripts/test-timesheet.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src');
const dir = mkdtempSync(join(tmpdir(), 'd3-ts-'));
const entry = join(dir, 'entry.ts');
writeFileSync(
  entry,
  `export * from '${join(src, 'lib/timesheet.ts').replace(/\\/g, '/')}';\n` +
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

const codes = [
  { id: 'c1', code: '05:00-16:00', label: 'Opening', startTime: '05:00', endTime: '16:00', breakMinutes: 60, paidHours: 10, colorHex: '#cfe8ff', isWorkingShift: true, kind: 'Working', sortOrder: 0 },
  { id: 'c2', code: 'Off', label: 'Off', startTime: '', endTime: '', breakMinutes: 0, paidHours: 0, colorHex: '#eeeeee', isWorkingShift: false, kind: 'Off', sortOrder: 1 },
  { id: 'c3', code: 'PH', label: 'Public holiday', startTime: '', endTime: '', breakMinutes: 0, paidHours: 0, colorHex: '#fff2cc', isWorkingShift: false, kind: 'Holiday', sortOrder: 2 },
  { id: 'c4', code: 'Vacation', label: 'Annual leave', startTime: '', endTime: '', breakMinutes: 0, paidHours: 0, colorHex: '#eeeeee', isWorkingShift: false, kind: 'Vacation', sortOrder: 3 },
  { id: 'c5', code: 'Sick', label: 'Sick', startTime: '', endTime: '', breakMinutes: 0, paidHours: 0, colorHex: '#eeeeee', isWorkingShift: false, kind: 'Sick', sortOrder: 4 },
  { id: 'c6', code: '13:00-00:00', label: 'Closing', startTime: '13:00', endTime: '00:00', breakMinutes: 60, paidHours: 10, colorHex: '#d9d2f0', isWorkingShift: true, kind: 'Working', sortOrder: 5 },
];
const person = (id, name) => ({
  id, name, role: 'Barista', department: 'Coffee', filterGroup: 'Coffee', isManager: false, isPic: false,
  weeklyCapDays: 5, hourlyRate: 12, phoneNotes: '', notes: '', email: '', sortOrder: 0, patternA: [], patternB: [],
  active: true, annualLeaveAllowance: 30, emergencyContact: '', skills: [], certExpiryDate: '', hireDate: '',
  absenceKind: '', absenceFrom: '', absenceTo: '', birthDate: '', dateOfBirth: '', leftOn: '',
});
const data = {
  staff: [person('s1', 'Away'), person('s2', 'Worked')],
  codes,
  settings: { minRestHours: 11, maxConsecutiveDays: 6, minManagersPerDay: 1, phLieuRate: 1, phLieuAlert: 3, phPaidHours: 10, utcOffset: 4, cover: {} },
  entries: [
    { staffId: 's1', date: '2026-12-02', code: 'PH', note: '' },
    { staffId: 's2', date: '2026-12-02', code: '05:00-16:00', note: '' },
    { staffId: 's1', date: '2026-12-03', code: 'Off', note: '' },
  ],
  holidays: [{ id: 'h1', name: 'National Day', date: '2026-12-02' }],
  holidayEntries: [], sick: [], lieu: [], swaps: [], leaveRequests: [], leaveAdjustments: [], leavePlan: [],
};
const rota = new mod.Rota(data);
const days = ['2026-12-01', '2026-12-02', '2026-12-03'];

const off = mod.timesheetDay(rota, 's1', '2026-12-02');
check('a public holiday not worked is paid ten hours, not zero', off.hours, 10);
check('it does not count as a day worked', off.worked, 0);
check('the label names the holiday and says not worked', off.label, 'Public holiday — National Day · not worked');
check('it earns no lieu day', off.phWorked, false);

const worked = mod.timesheetDay(rota, 's2', '2026-12-02');
check('working a public holiday shows the hours on site', worked.hours, 11);
check('and counts as worked', worked.worked, 1);
check('the label says a lieu day was earned', worked.label, 'Opening · PH worked — lieu day earned');
check('it is the lieu-earning case', worked.phWorked, true);

const blocked = { ...data, staff: [person('s1', 'Away'), person('s2', 'Worked')].map(p => p.id === 's1' ? { ...p, absenceKind: 'Maternity', absenceFrom: '2026-12-03', absenceTo: '2026-12-06' } : p) };
const br = new mod.Rota(blocked);
const blockRow = mod.timesheetDay(br, 's1', '2026-12-03');
check('a block prints its own code even with no cell', blockRow.code, 'Maternity');
check('a block is never counted as worked', blockRow.worked, 0);
check('the label says it comes from the staff record', blockRow.label.includes('staff record'), true);
const plainOff = mod.timesheetDay(rota, 's1', '2026-12-03');
check('a normal day off prints a blank, not a zero', plainOff.hours, null);
check('a normal day off keeps its own label', plainOff.label, 'Off');
check('no code prints an em dash code', off.code, 'PH');

const normal = mod.timesheetDay(rota, 's2', '2026-12-01');
check('a missing cell prints nothing and pays nothing', normal.hours, null);
check('a missing cell is not a holiday', normal.ph, false);

const month = mod.monthPh(rota, 's1', days, 10);
check('the month counts the holiday once', month.phDays, 1);
check('nobody worked it, so it is paid not worked', month.phNotWorked, 1);
check('paid holiday hours', month.phPaidHours, 10);
check('lieu earned this month', month.lieuEarned, 0);
const month2 = mod.monthPh(rota, 's2', days, 10);
check('the one who worked it earns a lieu day', month2.lieuEarned, 1);
check('their holiday is counted as worked, not paid-idle', month2.phWorked, 1);
check('so no paid-idle hours', month2.phPaidHours, 0);

// ── the month summary every surface prints ───────────────────────────────
// These three numbers used to be computed by hand in the page, the individual workbook and the batch
// summary; the cap ignored public holidays in two of them, so a signed sheet read "-15 vs cap" for
// somebody who had worked every rostered day.
const sum = mod.monthSummary(rota, data.staff[0], days);
check('summary: nobody worked, so no worked hours', sum.workedHours, 0);
check('summary: the public holiday is still paid', sum.paidHours, 10);
check('summary: cap drops the weekday holiday', sum.cap, 1);
check('summary: worked days', sum.worked, 0);
check('summary: leave buckets empty', sum.leave, { annual: 0, sick: 0, absence: 0, unauthorised: 0 });

const leaveRota = new mod.Rota({
  ...data,
  entries: [
    { staffId: 's2', date: '2026-12-01', code: '05:00-16:00', note: '' },
    { staffId: 's2', date: '2026-12-02', code: 'Vacation', note: '' },
    { staffId: 's2', date: '2026-12-03', code: 'Sick', note: '' },
  ],
});
const leaveSum = mod.monthSummary(leaveRota, data.staff[1], days);
check('summary: one day of annual leave', leaveSum.leave.annual, 1);
check('summary: one sick day', leaveSum.leave.sick, 1);
check('summary: leave is not worked time', leaveSum.workedHours, 11);
// 2 December is a holiday and this person was on annual leave that day: the holiday is still paid, and the
// leave day is still spent. Whether the leave day should be given back is a policy call, not a code one.
check('summary: a holiday inside annual leave is still paid', leaveSum.paidHours, 21);
check('summary: ten hours over one day', leaveSum.worked, 1);


// ── the sheet that gets signed ───────────────────────────────────────────
const rows = mod.timesheetRows(rota, data.staff[0], '2026-12');
check('sheet: named as a timesheet', String(rows[0][0]).includes('Monthly Timesheet'), true);
check('sheet: seven columns', rows[3].length, 7);
check('sheet: one row per day of the month', rows.filter(r => /^[A-Z][a-z]{2} \d+ [A-Z][a-z]{2}$/.test(String(r[0]))).length, 31);
const fi = rows.findIndex(r => r[0] === 'Total on site');
check('sheet: totals row exists', fi > 30, true);
check('sheet: total worked hours', rows[fi][5], 0);
check('sheet: total worked days', rows[fi][6], 0);
check('sheet: the holiday is listed before the total paid', String(rows[fi + 1][0]).includes('1 paid, not worked'), true);
check('sheet: holiday hours', rows[fi + 1][5], 10);
check('sheet: a lieu line sits under the holiday line', String(rows[fi + 2][0]).includes('lieu taken — 0 day(s)'), true);
check('sheet: total paid hours include the holiday', rows[fi + 3][5], 10);
check('sheet: cap excludes the weekday holiday', rows[fi + 4][6], 21);
check('sheet: difference is stated, not implied', rows[fi + 5][6], -21);
check('sheet: leave line is present even at zero', String(rows[fi + 6][0]).includes('0 annual'), true);
check('sheet: signature is the last row', String(rows.at(-1)[0]).startsWith('Employee Signature'), true);


// ── a PH the calendar does not know about ────────────────────────────────
// The roster carries 14 PH cells on dates missing from the holiday table; they used to print no hours.
const phCell = new mod.Rota({
  ...data,
  entries: [...data.entries, { staffId: 's1', date: '2026-12-04', code: 'PH', note: '' }],
});
const rosterPh = mod.timesheetDay(phCell, 's1', '2026-12-04');
check('a lieu day is paid like a day off', rosterPh.hours, 10);
check('and the line says it is lieu, not a holiday', rosterPh.label, 'PH lieu taken · not worked');
check('spending a lieu day earns no lieu day', rosterPh.phWorked, false);
check('the calendar still names its own holiday', mod.timesheetDay(phCell, 's1', '2026-12-02').label.includes('National Day'), true);


const decDays = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
const lieuSum = mod.monthSummary(phCell, data.staff[0], decDays);
check('lieu: one day taken in December', lieuSum.ph.lieuDays, 1);
check('lieu: paid at the day rate', lieuSum.ph.lieuHours, 10);
check('lieu: kept out of the holiday count', lieuSum.ph.phDays, 1);
check('lieu: and out of holiday idle pay', lieuSum.ph.phIdleHours, 10);
check('lieu: still paid overall', lieuSum.paidHours, 20);
check('lieu: earns nothing', lieuSum.ph.lieuEarned, 0);
const lieuRows = mod.timesheetRows(phCell, data.staff[0], '2026-12');
const lfi = lieuRows.findIndex(r => String(r[0]).startsWith('PH lieu taken'));
check('sheet: the lieu day is stated', String(lieuRows[lfi][0]), 'PH lieu taken — 1 day(s), paid');
check('sheet: with its hours', lieuRows[lfi][5], 10);


// Sick rows say where the day sits in the 90-day year, without printing a wage.
const sickData = {
  ...data,
  sick: [
    { id: 'x1', staffId: 's1', fromDate: '2026-12-01', toDate: '2026-12-06', month: 'December 2026', totalDays: 6, status: 'Pending', evidence: 'Awaiting evidence', note: '', certificates: [] },
  ],
};
const sickRota = new mod.Rota({ ...sickData, entries: [{ staffId: 's1', date: '2026-12-03', code: 'Sick', note: '' }] });
const sickRow = mod.timesheetDay(sickRota, 's1', '2026-12-03');
check('sick day numbered from the episode log', sickRow.sickDay, 3);
check('the third day of the leave year is full pay', sickRow.sickTier, 'Full pay');
check('the sheet says the tier and the article', sickRow.label.includes('sick day 3 of 90') && sickRow.label.includes('Art. 31'), true);

const unlogged = new mod.Rota({ ...data, entries: [{ staffId: 's1', date: '2026-12-04', code: 'Sick', note: '' }] });
const unloggedRow = mod.timesheetDay(unlogged, 's1', '2026-12-04');
check('painted sick with no episode says so', unloggedRow.label.includes('not on the absence log'), true);
check('and claims no tier', unloggedRow.sickDay, null);


// The break is part of the working day: 07:00-18:00 with an hour's break is eleven hours on site.
const longCode = codes.find(c => c.code === '05:00-16:00');
const spanRota = new mod.Rota({ ...data, entries: [{ staffId: 's1', date: '2026-12-07', code: '05:00-16:00', note: '' }] });
check('the code table stores ten paid hours', longCode.paidHours, 10);
check('but the shift counts eleven hours on site', mod.timesheetDay(spanRota, 's1', '2026-12-07').hours, 11);
const nightRota = new mod.Rota({ ...data, entries: [{ staffId: 's1', date: '2026-12-08', code: '13:00-00:00', note: '' }] });
check('an overnight shift counts to midnight', mod.timesheetDay(nightRota, 's1', '2026-12-08').hours, 11);

console.log(`${passed} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) 
console.log('  FAIL ' + f);
  process.exit(1);
}
