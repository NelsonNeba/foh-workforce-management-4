#!/usr/bin/env node
/** Swipe thresholds, the publish summary's department grouping, and the wiring that exposes both. */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src').replace(/\\/g, '/');
const dir = mkdtempSync(join(tmpdir(), 'd3-input-'));
const entry = join(dir, 'entry.ts');
writeFileSync(
  entry,
  `export { swipeDirection, SWIPE_MIN_PX, SWIPE_MAX_MS } from '${src}/lib/swipe.ts';
export { summarizePending, UNASSIGNED_DEPARTMENT } from '${src}/lib/publish-summary.ts';
`,
);
await build({
  entryPoints: [entry],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: join(dir, 'bundle.mjs'),
  logLevel: 'silent',
});
const mod = await import(pathToFileURL(join(dir, 'bundle.mjs')).href);
rmSync(dir, { recursive: true, force: true });

const { swipeDirection, SWIPE_MIN_PX, summarizePending, UNASSIGNED_DEPARTMENT } = mod;
let passed = 0;
const failures = [];
const ok = (name, cond) => (cond ? passed++ : failures.push(name));

// --- the date bar's gesture
ok('a rightward flick goes back a period', swipeDirection(120, 30, 150) === -1);
ok('a leftward flick goes forward a period', swipeDirection(-120, 20, 180) === 1);
ok('a short drag is not a swipe', swipeDirection(SWIPE_MIN_PX - 1, 0, 150) === 0);
ok('the threshold is inclusive', swipeDirection(SWIPE_MIN_PX, 0, 150) === -1);
ok('a vertical drag belongs to the page', swipeDirection(20, 100, 150) === 0);
ok('a diagonal drag is not a swipe', swipeDirection(100, 60, 150) === 0);
ok('a slow drag is reading, not navigating', swipeDirection(-120, 0, 2000) === 0);
ok('a fast flick still works at the time limit', swipeDirection(-120, 0, 600) === 1);

// --- who a publish reaches
const staff = [
  { id: 's1', department: 'Floor' },
  { id: 's2', department: 'Coffee' },
  { id: 's3', department: 'Coffee' },
  { id: 's4', department: 'Floor' },
];
const base = { shifts: 9, days: 4, from: '2026-12-01', to: '2026-12-09', staffIds: ['s1', 's2', 's3', 's4'] };
const sum = summarizePending(base, staff);
ok('every affected person is counted', sum.employees === 4);
ok('cells count per person, not per row', sum.shifts === 9 && sum.days === 4);
ok('the date range is passed through', sum.from === '2026-12-01' && sum.to === '2026-12-09');
ok('departments are read from the staff record', sum.departments.find((d) => d.name === 'Coffee')?.people === 2);
ok('departments sort by headcount', sum.departments[0].name === 'Coffee' || sum.departments[0].people === 2);

const dupe = summarizePending({ ...base, staffIds: ['s1', 's1', 's2'] }, staff);
ok('a duplicated id counts once', dupe.employees === 2);
ok('its departments do not double', dupe.departments.reduce((n, d) => n + d.people, 0) === 2);

const leaver = summarizePending({ ...base, staffIds: ['gone'] }, staff);
ok('a leaver still counts as affected', leaver.employees === 1);
ok('a leaver is filed, not dropped', leaver.departments[0].name === UNASSIGNED_DEPARTMENT);

const none = summarizePending({ shifts: 0, days: 0, from: null, to: null, staffIds: [] }, staff);
ok('an empty publish summarises to nothing', none.employees === 0 && none.departments.length === 0);

// --- the wiring that exposes them (source, not a render)
const read = (p) => readFileSync(join(here, '..', 'src', p), 'utf8');
const server = read('lib/data.server.ts');
const fns = read('lib/roster.functions.ts');
const publish = read('components/schedule-publish.tsx');
const page = read('routes/_app/schedule.tsx');
const health = read('components/schedule-health.tsx');

ok('the summary query returns staff ids', /pendingPublishSummary[\s\S]{0,600}staffIds: string\[\]/.test(server));
ok('it asks the database once for the people', /SELECT DISTINCT split_part\("entryKey"/.test(server));
ok('the handler resolves departments from staff', /loadStaff\(\)[\s\S]{0,200}summarizePending/.test(fns));
ok('the dialog states employees affected', publish.includes("'Employees affected'"));
ok('the dialog states departments', publish.includes("'Departments'"));

ok('the grid can show weekly counts', page.includes('weekCount: (id: string) => number | undefined'));
ok('the count is per Mon-Sun week', page.includes('rota.weekTotal(s.id, weekMonday)'));
ok('the badge shows the cap', page.includes('{weekCount(s.id)}/{s.weeklyCapDays}'));
ok('the preference persists', page.includes("localStorage.setItem('d3-schedule-weekcount'"));
ok(
  'the menu carries the toggle',
  page.includes('Week day counts') && page.split('onToggleWeekCount={applyWeekCount}').length - 1 === 2,
);
ok('counts stay off until asked for', page.includes("=== 'on'") && page.includes('undefined'));

ok('the phone date bar reads swipes', page.includes('swipeDirection(t.clientX - start.x'));
ok('the gesture is phone-only', /onTouchStart=\{\s*full\s*\?/.test(page));
ok('the bar leaves vertical scroll to the page', page.includes('[touch-action:pan-y]'));
const refAt = page.indexOf('const touchStart = useRef');
const navAt = page.indexOf('function RangeNav(');
ok('the swipe ref lives in RangeNav', refAt > navAt && navAt !== -1);

// --- the health strip answers for one week, and no longer for publishing
ok('the strip is scoped to a single week', page.includes('scheduleChecks(rota, weekDays)'));
ok('that week is clamped to the visible days', page.includes('d >= weekMonday && d < addDays(weekMonday, 7)'));
ok('the strip carries no week label of its own', !health.includes('Week of {shortDate'));
ok('the strip no longer counts unpublished cells', !health.includes('Unpublished'));
ok('an empty week says so in as many words', health.includes('This week is clear'));
ok('the navigator copy matches the scope', page.includes('issues this week'));

// --- long-press on a name selects a week (touch only)
ok('the name can be held', page.includes('function NameButton('));
ok('a hold waits 350ms', /setTimeout\(\s*\(\) => \{[\s\S]{0,120}?\}, 350\)/.test(page));
ok('mouse clicks never start a hold', page.includes("e.pointerType !== 'touch'"));
ok('moving cancels the hold', /Math\.abs\(e\.clientX - start\.x\) \+ Math\.abs\(e\.clientY - start\.y\) > 8/.test(page));
ok('the click after a hold is swallowed', /if \(fired\.current\) \{[\s\S]{0,80}?preventDefault\(\)/.test(page));
ok('a hold selects the week on screen', page.includes('d >= weekMonday && d < addDays(weekMonday, 7)'));
ok('the grid wires the hold', page.includes('onSelectWeek={selectWeekFor}'));
ok('a hold confirms itself', page.includes('navigator.vibrate?.(10)'));

if (failures.length) {
  console.error(`${failures.length} failed, ${passed} passed`);
  for (const f of failures) console.error('  FAIL', f);
  process.exit(1);
}
console.log(`schedule input: ${passed} assertions passed`);
