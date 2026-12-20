#!/usr/bin/env node
/** The Schedule health strip reads this module. Pure, so it bundles with esbuild and runs with no DB. */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src').replace(/\\/g, '/');
const dir = mkdtempSync(join(tmpdir(), 'd3-checks-'));
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export * from '${src}/lib/rota.ts';\nexport { scheduleChecks, checkCounts, CHECK_KINDS, CHECK_LABEL, CERT_WARN_DAYS } from '${src}/lib/schedule-checks.ts';\nexport { shiftChoices, groupedChoices, groupOfTimes, shortCode } from '${src}/lib/shift-choices.ts';\n`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: join(dir, 'bundle.mjs'), logLevel: 'silent' });
const mod = await import(pathToFileURL(join(dir, 'bundle.mjs')).href);
rmSync(dir, { recursive: true, force: true });

const { Rota, scheduleChecks, checkCounts, CHECK_KINDS, shiftChoices, groupedChoices, groupOfTimes, shortCode } = mod;
let passed = 0;
const failures = [];
const ok = (name, cond) => (cond ? passed++ : failures.push(name));

const codes = [
  ['c1', '05:00-16:00', 'Opening', '05:00', '16:00', 10, true, 'Working'],
  ['c2', '13:00-00:00', 'Closing', '13:00', '00:00', 10, true, 'Working'],
  ['c3', 'Off', 'Off', '', '', 0, false, 'Off'],
].map(([id, code, label, startTime, endTime, paidHours, isWorkingShift, kind], i) => ({
  id, code, label, startTime, endTime, breakMinutes: 60, paidHours, colorHex: '#eee', isWorkingShift, kind, sortOrder: i,
}));
const base = {
  role: 'Barista', filterGroup: 'Coffee', isManager: false, isPic: false, weeklyCapDays: 5, hourlyRate: 12,
  phoneNotes: '', notes: '', email: '', sortOrder: 0, patternA: [], patternB: [], active: true,
  annualLeaveAllowance: 30, emergencyContact: '', skills: [], certExpiryDate: '', hireDate: '',
  absenceKind: '', absenceFrom: '', absenceTo: '', birthDate: '', dateOfBirth: '', leftOn: '', rosterSeen: '',
};
const staff = [
  { ...base, id: 's1', name: 'A', department: 'Coffee' },
  { ...base, id: 's2', name: 'B', department: 'Floor', isManager: true, sortOrder: 1, skills: ['PIC / Keyholder'] },
  { ...base, id: 's3', name: 'C', department: 'Bar', sortOrder: 2, skills: ['Cocktail / Bar'] },
];
const settings = { minRestHours: 11, maxConsecutiveDays: 5, minManagersPerDay: 1, phLieuRate: 1, phLieuAlert: 3, utcOffset: 4, cover: { Total: { weekday: 3, weekend: 2 } } };
const empty = { staff, codes, settings, entries: [], holidayEntries: [], holidays: [], sick: [], lieu: [], swaps: [], leaveRequests: [], leaveAdjustments: [] };
const week = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
const mk = entries => new Rota({ ...empty, entries });

// An empty week is not silent: nobody is on duty and nothing is assigned.
const blank = scheduleChecks(mk([]), week, '2026-11-30');
ok('an empty week reports missing shifts', blank.filter(c => c.kind === 'missing').length === staff.length * week.length);
ok('an empty week reports coverage', blank.some(c => c.kind === 'coverage' && c.reason === 'Nobody assigned'));
ok('coverage names no person', blank.filter(c => c.kind === 'coverage').every(c => !c.staffId));

// Rest: a midnight close followed by an 05:00 opening leaves 5 hours.
const rest = scheduleChecks(mk([
  { staffId: 's1', date: '2026-12-01', code: '13:00-00:00', note: '' },
  { staffId: 's1', date: '2026-12-02', code: '05:00-16:00', note: '' },
]), ['2026-12-02'], '2026-11-30');
const restHit = rest.find(c => c.kind === 'rest');
ok('a five-hour turnaround is a rest breach', !!restHit && restHit.reason === '5h rest before');
ok('the breach points at the cell', restHit.staffId === 's1' && restHit.date === '2026-12-02');

// Cap: one entry per person-week, filed on the Monday.
const cap = scheduleChecks(mk(week.slice(0, 6).map(date => ({ staffId: 's1', date, code: '05:00-16:00', note: '' }))), week, '2026-11-30');
ok('a sixth day breaches a five-day cap', cap.filter(c => c.kind === 'cap').length === 1);
ok('the cap breach is filed on the Monday', cap.find(c => c.kind === 'cap').date === '2026-11-30');

// Run: six in a row against a five-day maximum.
ok('a six-day run is flagged', cap.some(c => c.kind === 'run' && c.reason === '6 days in a row'));

// Skills: Coffee needs a barista, Bar needs a bartender.
const skills = scheduleChecks(mk([{ staffId: 's1', date: '2026-12-01', code: '05:00-16:00', note: '' }]), ['2026-12-01'], '2026-11-30');
ok('a Coffee shift without the barista skill is flagged', skills.some(c => c.kind === 'skills' && c.staffId === 's1'));
ok('a qualified Bar shift is not flagged', !skills.some(c => c.kind === 'skills' && c.staffId === 's3'));

// Certs: inside the window, outside it, and already expired.
const soon = scheduleChecks(new Rota({ ...empty, staff: [{ ...staff[0], certExpiryDate: '2026-12-30' }] }), ['2026-12-01'], '2026-11-30');
ok('a certificate expiring in 30 days is flagged', soon.some(c => c.kind === 'cert' && c.reason.includes('30 days')));
const far = scheduleChecks(new Rota({ ...empty, staff: [{ ...staff[0], certExpiryDate: '2028-01-01' }] }), ['2026-12-01'], '2026-11-30');
ok('a certificate two years out is not flagged', !far.some(c => c.kind === 'cert'));
const gone = scheduleChecks(new Rota({ ...empty, staff: [{ ...staff[0], certExpiryDate: '2026-11-01' }] }), ['2026-12-01'], '2026-11-30');
ok('an expired certificate is flagged', gone.some(c => c.kind === 'cert' && c.reason.includes('expired')));

// Counts are the strip's numbers.
const counts = checkCounts(blank);
ok('counts add up to the list', Object.values(counts).reduce((a, b) => a + b, 0) === blank.length);
ok('every kind has a count key', CHECK_KINDS.every(k => typeof counts[k] === 'number'));
ok('only known kinds appear', blank.every(c => CHECK_KINDS.includes(c.kind)));
ok('checks are ordered by date', blank.every((c, i) => i === 0 || blank[i - 1].date <= c.date));


// ── the shared shift picker ────────────────────────────────────────────────
ok('an early start groups as Opening', groupOfTimes({ start: 300, end: 960 }) === 'Opening');
ok('a late finish groups as Closing', groupOfTimes({ start: 780, end: 1440 }) === 'Closing');
ok('a daytime shift groups as Mid', groupOfTimes({ start: 660, end: 1080 }) === 'Mid');
ok('a code with no hours has no group', groupOfTimes(null) === 'Other');

// Recent assignments must not change the picker's fixed time-of-day groups or create a Recent section.
const pick = mk([
  { staffId: 's1', date: '2026-11-29', code: '13:00-00:00', note: '' },
  { staffId: 's1', date: '2026-11-30', code: '05:00-16:00', note: '' },
]);
const offered = shiftChoices(pick, staff[0], '2026-12-01');
ok('every configured code is offered', offered.length === codes.length);
ok('historical work stays in its time-of-day group', offered.find(c => c.code === '05:00-16:00').group === 'Opening');
ok('no choice is assigned to Recent', offered.every(c => c.group !== 'Recent'));

// The picker prints a short code; the full range stays in the tooltip and the accessible name.
ok('a clock range reads short', shortCode('07:00-18:00') === '07-18');
ok('a midnight close reads short', shortCode('13:00-00:00') === '13-00');
ok('a short status is untouched', shortCode('Off') === 'Off' && shortCode('Sick') === 'Sick' && shortCode('PH') === 'PH');
ok('a long status is abbreviated', shortCode('Pending OFF') === 'Pend. OFF' && shortCode('Bereavement') === 'Bereav.');
ok('leave statuses are abbreviated too', shortCode('Vacation') === 'Vac.' && shortCode('Maternity') === 'Mat.');
ok('a status is matched case-insensitively', shortCode('vacation') === 'Vac.' && shortCode('Bereavement ') === 'Bereav.');
ok('every offered time code shortens', offered.every(c => !c.code.includes(':') || shortCode(c.code).length < c.code.length));

const noHistory = shiftChoices(mk([]), staff[0], '2026-12-01');
ok('recent history does not change available code order', offered.map(c => c.code).join('|') === noHistory.map(c => c.code).join('|'));
ok('a non-working code is not offered as a shift', offered.find(c => c.code === 'Off').group === 'Non-working');
ok('groups drop the empty headings', groupedChoices(offered).every(g => g.items.length > 0));

// The picker warns before the tap, not after it.
const almostFull = mk(week.slice(0, 5).map(date => ({ staffId: 's1', date, code: '05:00-16:00', note: '' })));
const sixth = shiftChoices(almostFull, staff[0], '2026-12-05').find(c => c.code === '05:00-16:00');
ok('an over-cap choice warns before it is taken', sixth.notes.some(n => n.includes('6/5')));
const afterClose = shiftChoices(mk([{ staffId: 's1', date: '2026-11-30', code: '13:00-00:00', note: '' }]), staff[0], '2026-12-01').find(c => c.code === '05:00-16:00');
ok('a short turnaround warns before it is taken', afterClose.notes.some(n => n.includes('rest before')));


if (failures.length) {
  console.error(`✗ ${failures.length} failed\n${failures.map(f => `  ${f}`).join('\n')}`);
  process.exit(1);
}
console.log(`✓ schedule checks: ${passed} assertions`);
