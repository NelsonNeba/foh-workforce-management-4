/**
 * Tests for the appraisal rules: when a cycle exists, when probation ends, who reviews whom, and which staff
 * still need a review. The module is pure, so it bundles with esbuild and runs as plain JS.
 * Run with:  node scripts/test-appraisal.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src');
const dir = mkdtempSync(join(tmpdir(), 'd3-appraisal-'));
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export * from '${join(src, 'lib/appraisal.ts').replace(/\\/g, '/')}';`);
const out = join(dir, 'bundle.mjs');
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' });
const { canAcknowledge, canWriteSelfReview, checkInDue, dueCheckIns, goalMarkFor, leadsTeam, missingCycle, needsSecondReviewer, pickReviewer, probationEnd, reviewWindow, sharedWithPerson } = await import(pathToFileURL(out).href);

let passed = 0;
const fails = [];
function eq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) passed++;
  else fails.push(name + ': got ' + a + ', expected ' + e);
}

// A cycle covers its calendar year and is due at the end of it.
eq('window', reviewWindow(2026), { cycle: '2026', from: '2026-01-01', to: '2026-12-31', due: '2027-01-15' });

// Probation ends six months after the hire date, clamped to the month end.
eq('probation 1 Jul', probationEnd('2026-07-01'), '2027-01-01');
eq('probation 31 Aug clamps', probationEnd('2026-08-31'), '2027-02-28');
eq('probation custom months', probationEnd('2026-07-01', 3), '2026-10-01');
eq('probation no hire date', probationEnd(''), '');
eq('probation bad date', probationEnd('not-a-date'), '');

const staff = [
  { id: 'floorman', isManager: true, active: true, filterGroup: 'Floor' },
  { id: 'barman', isManager: true, active: true, filterGroup: 'Bar' },
  { id: 'caryl', isManager: false, active: true, filterGroup: 'Floor' },
  { id: 'gone', isManager: true, active: false, filterGroup: 'Floor' },
  { id: 'solo', isManager: false, active: true, filterGroup: 'Coffee' },
];

// Same group first, then any active manager, never the person themselves, never an inactive one.
eq('reviewer same group', pickReviewer({ id: 'caryl', filterGroup: 'Floor' }, staff), 'floorman');
eq('reviewer fallback', pickReviewer({ id: 'solo', filterGroup: 'Coffee' }, staff), 'floorman');
eq('reviewer never self', pickReviewer({ id: 'floorman', filterGroup: 'Floor' }, staff), 'barman');
eq('reviewer none', pickReviewer({ id: 'a', filterGroup: 'X' }, []), '');
eq(
  'reviewer skips inactive',
  pickReviewer(
    { id: 'a', filterGroup: 'Floor' },
    [
      { id: 'gone', isManager: true, active: false, filterGroup: 'Floor' },
      { id: 'barman', isManager: true, active: true, filterGroup: 'Bar' },
    ],
  ),
  'barman',
);

const people = [
  { id: 'a', name: 'A', active: true },
  { id: 'b', name: 'B', active: false },
  { id: 'c', name: 'C', active: true, leftOn: '2026-06-01' },
];

// Everyone active and still here who has no row for this cycle.
eq('missing none', missingCycle(people, [{ staffId: 'a', cycle: '2026' }, { staffId: 'c', cycle: '2026' }], '2026'), []);
eq('missing keeps name', missingCycle(people, [], '2026'), [people[0]]);
eq('missing other cycle counts', missingCycle(people, [{ staffId: 'a', cycle: '2025' }], '2026'), [people[0]]);
eq(
  'missing excludes departed',
  missingCycle([{ id: 'c', name: 'C', active: true, leftOn: '2026-06-01' }], [], '2026'),
  [],
);

// What the person may see: a working document stays on the server until it is discussed.
const review = { status: 'Manager review', band: 'Meets', strengths: 'Reliable', development: 'Delegation' };
eq('draft hides band', sharedWithPerson(review).band, '');
eq('draft hides strengths', sharedWithPerson(review).strengths, '');
eq('draft keeps status', sharedWithPerson(review).status, 'Manager review');
eq('discussed reveals', sharedWithPerson({ ...review, status: 'Discussed' }).band, 'Meets');
eq('acknowledged reveals', sharedWithPerson({ ...review, status: 'Acknowledged' }).strengths, 'Reliable');

// Who may do what, and when.
eq('write while self review', canWriteSelfReview('Self review'), true);
eq('write while not started', canWriteSelfReview('Not started'), true);
eq('no write after sending', canWriteSelfReview('Manager review'), false);
eq('no write once acknowledged', canWriteSelfReview('Acknowledged'), false);
eq('ack only after discussion', canAcknowledge('Discussed'), true);
eq('no ack before discussion', canAcknowledge('Manager review'), false);
eq('no double ack', canAcknowledge('Acknowledged'), false);

// Probation is legal; the 90-day check-in is management.
eq('check-in 1 Jul', checkInDue('2026-07-01'), '2026-09-29');
eq('check-in custom days', checkInDue('2026-07-01', 30), '2026-07-31');
eq('check-in no hire', checkInDue(''), '');

const starters = [
  { id: 'new', name: 'New', active: true, hireDate: '2026-09-10' },
  { id: 'old', name: 'Old', active: true, hireDate: '2024-01-10' },
  { id: 'done', name: 'Done', active: true, hireDate: '2026-09-10' },
  { id: 'gone', name: 'Gone', active: false, hireDate: '2026-09-10' },
  { id: 'left', name: 'Left', active: true, hireDate: '2026-09-10', leftOn: '2026-11-01' },
];
eq('check-in fires near the date', dueCheckIns(starters, [], '2026-12-05').map(s => s.id), ['new', 'done']);
eq('check-in skips existing', dueCheckIns(starters, [{ staffId: 'done', kind: '90-day' }], '2026-12-05').map(s => s.id), ['new']);
eq('check-in skips inactive and departed', dueCheckIns([starters[3], starters[4]], [], '2026-12-05'), []);
eq('check-in ignores people hired long ago', dueCheckIns([starters[1]], [], '2026-12-05'), []);
eq('check-in catches up but not forever', dueCheckIns([{ id: 'late', name: 'L', active: true, hireDate: '2026-07-01' }], [], '2026-12-05'), []);

// A Below or an Exceeds needs a second name.
eq('second needed unsatisfactory', needsSecondReviewer('Unsatisfactory'), true);
eq('second needed excellent', needsSecondReviewer('Excellent'), true);
eq('second not needed for good', needsSecondReviewer('Good'), false);

// The goal mark follows the goals, not the other way round.
eq('mark no goals', goalMarkFor([]), 'No goals');
eq('mark all done', goalMarkFor([{ status: 'Done' }, { status: 'Done' }]), 'Met');
eq('mark none done', goalMarkFor([{ status: 'Open' }]), 'Not met');
eq('mark mixed', goalMarkFor([{ status: 'Done' }, { status: 'Open' }]), 'Partly met');
eq('mark ignores dropped', goalMarkFor([{ status: 'Done' }, { status: 'Dropped' }]), 'Met');

// Who is rated on the "(if applicable)" criteria: a manager, or a PIC running the shift.
eq('a manager leads', leadsTeam({ isManager: true, isPic: false }), true);
eq('a PIC leads', leadsTeam({ isManager: false, isPic: true }), true);
eq('crew does not lead', leadsTeam({ isManager: false, isPic: false }), false);

rmSync(dir, { recursive: true, force: true });
for (const f of fails) console.error('FAIL ' + f);
console.log(`${passed} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
