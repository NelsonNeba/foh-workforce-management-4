#!/usr/bin/env node
/**
 * Renders the new schedule panels to static markup. Type-checking proves the props line up; this
 * proves they actually produce text — a strip that renders an empty string, or an employee panel
 * printing "undefined", passes a type check and fails a manager.
 */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src').replace(/\\/g, '/');
const dir = mkdtempSync(join(tmpdir(), 'd3-render-'));
mkdirSync(join(dir, 'stubs'));

writeFileSync(join(dir, 'stubs/button.tsx'), `export const Button = ({ children, asChild, ...rest }: any) => <button {...rest}>{children}</button>;`);
writeFileSync(join(dir, 'stubs/utils.ts'), `export const cn = (...v: any[]) => v.filter(Boolean).join(' ');`);
writeFileSync(
  join(dir, 'stubs/dialog.tsx'),
  `export const Dialog = ({ children }: any) => <div>{children}</div>;
export const DialogContent = ({ children }: any) => <div>{children}</div>;
export const DialogTitle = ({ children }: any) => <div>{children}</div>;`,
);
writeFileSync(join(dir, 'stubs/router.tsx'), `export const Link = ({ children, to }: any) => <a href={to}>{children}</a>;`);

writeFileSync(
  join(dir, 'entry.tsx'),
  `import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ScheduleHealth, IssueNavigator, CoveragePanel, PersonPanel } from '${src}/components/schedule-health.tsx';
import { ShiftChoices } from '${src}/components/shift-choices.tsx';
import { Rota } from '${src}/lib/rota.ts';
export { h, renderToStaticMarkup, ScheduleHealth, IssueNavigator, CoveragePanel, PersonPanel, ShiftChoices, Rota };`,
);

await build({
  entryPoints: [join(dir, 'entry.tsx')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  jsx: 'automatic',
  nodePaths: [join(here, '..', '..', '..', 'node_modules')],
  // React itself must stay external: react-dom/server is CommonJS and needs real node builtins.
  external: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/server', 'lucide-react'],
  outfile: join(here, '..', '.render-test.mjs'),
  logLevel: 'silent',
  alias: {
    '@project/components/ui/button': join(dir, 'stubs/button.tsx'),
    '@project/components/ui/dialog': join(dir, 'stubs/dialog.tsx'),
    '@project/components/lib/utils': join(dir, 'stubs/utils.ts'),
    '@tanstack/react-router': join(dir, 'stubs/router.tsx'),
  },
});
const bundlePath = join(here, '..', '.render-test.mjs');
const mod = await import(pathToFileURL(bundlePath).href);
rmSync(bundlePath, { force: true });
const { h, renderToStaticMarkup: render, ScheduleHealth, IssueNavigator, CoveragePanel, PersonPanel, ShiftChoices, Rota } = mod;
rmSync(dir, { recursive: true, force: true });

let passed = 0;
const failures = [];
const ok = (name, cond) => (cond ? passed++ : failures.push(name));
const clean = html => !/undefined|NaN|\[object Object\]/.test(html);

const codes = [
  ['c1', '05:00-16:00', 'Opening', '05:00', '16:00', 10, true, 'Working'],
  ['c2', '13:00-00:00', 'Closing', '13:00', '00:00', 10, true, 'Working'],
  ['c3', 'Off', 'Off', '', '', 0, false, 'Off'],
].map(([id, code, label, startTime, endTime, paidHours, isWorkingShift, kind], i) => ({
  id, code, label, startTime, endTime, breakMinutes: 60, paidHours, colorHex: '#cfe8ff', isWorkingShift, kind, sortOrder: i,
}));
const base = {
  role: 'Barista', filterGroup: 'Coffee', isManager: false, isPic: false, weeklyCapDays: 5, hourlyRate: 12,
  phoneNotes: '', notes: '', email: '', sortOrder: 0, patternA: [], patternB: [], active: true,
  annualLeaveAllowance: 30, emergencyContact: '', skills: [], certExpiryDate: '', hireDate: '',
  absenceKind: '', absenceFrom: '', absenceTo: '', birthDate: '', dateOfBirth: '', leftOn: '', rosterSeen: '',
};
const staff = [
  { ...base, id: 's1', name: 'Amina', department: 'Coffee' },
  { ...base, id: 's2', name: 'Bilal', department: 'Floor', isManager: true, sortOrder: 1 },
];
const settings = { minRestHours: 11, maxConsecutiveDays: 5, minManagersPerDay: 1, phLieuRate: 1, phLieuAlert: 3, utcOffset: 4, cover: { Total: { weekday: 2, weekend: 2 } } };
const data = { staff, codes, settings, entries: [], holidayEntries: [], holidays: [], sick: [], lieu: [], swaps: [], leaveRequests: [], leaveAdjustments: [] };
const rota = new Rota({
  ...data,
  entries: [
    { staffId: 's2', date: '2026-12-01', code: '05:00-16:00', note: '' },
    { staffId: 's1', date: '2026-12-02', code: '13:00-00:00', note: '' },
  ],
});

// The strip: a clean schedule, then a crowded one.
const cleanHtml = render(h(ScheduleHealth, { checks: [], active: null, onPick() {} }));
ok('a clean schedule says so', cleanHtml.includes('This week is clear'));
ok('the clean strip is still marked up', cleanHtml.length > 100);

const checks = [
  { kind: 'coverage', date: '2026-12-01', reason: '1/2 on duty' },
  { kind: 'rest', date: '2026-12-02', staffId: 's1', staffName: 'Amina', reason: '5h rest before' },
  { kind: 'cap', date: '2026-12-07', staffId: 's1', staffName: 'Amina', reason: '6/5 days that week' },
];
const busyHtml = render(h(ScheduleHealth, { checks, active: 'rest', onPick() {} }));
ok('the strip counts each kind', busyHtml.includes('Coverage') && busyHtml.includes('Rest') && busyHtml.includes('Over cap'));
ok('the strip no longer carries the publish backlog', !busyHtml.includes('Unpublished'));
ok('the strip prints no placeholder text', clean(busyHtml));

// The navigator names the issue and offers the jump.
const navHtml = render(h(IssueNavigator, { checks: [checks[1]], index: 0, onStep() {}, onJump() {}, onClose() {} }));
ok('the navigator names the person and the reason', navHtml.includes('Amina') && navHtml.includes('5h rest before'));
ok('the navigator offers the jump', navHtml.includes('Show in grid'));
ok('the navigator prints no placeholder text', clean(navHtml));

// The picker mirrors the compact screenshot structure: one-line identity/current/clear header,
// four columns for work codes, then the three-column status grid. Warning text remains unchanged.
rota.set('s1', '2026-12-03', 'Off');
const pickHtml = render(h(ShiftChoices, { rota, staff: staff[0], date: '2026-12-03', onSet() {} }));
ok('the picker offers every configured code', ['05:00-16:00', '13:00-00:00', 'Off'].every(code => pickHtml.includes(code)));
ok('the picker shortens work codes on the face', pickHtml.includes('05-16') && pickHtml.includes('13-00'));
ok('work choices use four columns', pickHtml.includes('grid-cols-4'));
ok('statuses use three columns', pickHtml.includes('grid-cols-3'));
ok('the picker has a named status section', pickHtml.includes('aria-label="Status"') && pickHtml.includes('Status'));
ok('the picker shows staff and date in one header', pickHtml.includes('Amina') && pickHtml.includes('Thu 3 Dec'));
ok('the current code is presented as a badge', pickHtml.includes('aria-label="Current:') && pickHtml.includes('Off'));
ok('the clear icon has an accessible name', pickHtml.includes('Clear Amina'));
ok('the paid hours remain available in the tooltip', pickHtml.includes('11h'));
ok('the reason is in the accessible name and tooltip', pickHtml.includes('5h rest before'));
ok('tinted chips pin their ink instead of inheriting the theme', pickHtml.includes('color:#171717'));
ok('a risky option wears the grid glyph plate', pickHtml.includes('rounded-[3px] bg-white px-0.5'));
ok('the marker uses a token tone, not a palette colour', /text-(danger|warning)/.test(pickHtml));
ok('the picker chip matches the schedule cell height', pickHtml.includes('h-[30px]') && pickHtml.includes('lg:h-[24px]'));
ok('the picker chip matches the schedule cell type', pickHtml.includes('lg:text-xs') && pickHtml.includes('text-[11px]'));
ok('no 36px minimum is left on the chips', !pickHtml.includes('min-h-9'));
ok('the marker names the rule to a screen reader', /short rest|over weekly cap|long run/.test(pickHtml));
ok('the reason is not crammed into the chip any more', !pickHtml.includes('mt-0.5 block truncate'));
ok('a count line stands in until one is inspected', pickHtml.includes('would break a rule'));

// Two rules on one choice show two shapes: rest and cap together are common on a sixth day.
const tight = new Rota({
  ...data,
  entries: [
    ['2026-11-30', '05:00-16:00'],
    ['2026-12-01', '05:00-16:00'],
    ['2026-12-02', '05:00-16:00'],
    ['2026-12-03', '05:00-16:00'],
    ['2026-12-04', '13:00-00:00'],
  ].map(([date, code]) => ({ staffId: 's1', date, code, note: '' })),
});
const tightHtml = render(h(ShiftChoices, { rota: tight, staff: staff[0], date: '2026-12-05', onSet() {} }));
ok('no chip carries more than one shape', tightHtml.split('<button').slice(1).every(c => (c.match(/rounded-\[3px\] bg-white/g) || []).length <= 1));
ok('every rule is still named in text for that chip', tightHtml.includes('short rest, over weekly cap, long run'));
ok('both rules are named to a screen reader', /short rest/.test(tightHtml) && /over weekly cap/.test(tightHtml));
ok('the picker prints no placeholder text', clean(pickHtml));

// The day panel reads the roster, not a mock.
const coverHtml = render(h(CoveragePanel, { rota, date: '2026-12-01', days: ['2026-12-01'], onClose() {} }));
ok('the coverage panel reports on duty', coverHtml.includes('On duty') && coverHtml.includes('Target'));
ok('the coverage panel names the manager on duty', coverHtml.includes('Bilal'));
ok('the coverage panel links to the day board', coverHtml.toLowerCase().includes('day board'));
ok('the coverage panel prints no placeholder text', clean(coverHtml));

// The person panel reads the month.
const personHtml = render(h(PersonPanel, { rota, staff: staff[1], ym: '2026-12', onClose() {} }));
ok('the person panel headers the month', personHtml.includes('Bilal') && personHtml.includes('Floor'));
ok('the person panel counts days', personHtml.includes('Days'));
ok('the person panel prints no placeholder text', clean(personHtml));

if (failures.length) {
  console.error(`✗ ${failures.length} failed\n${failures.map(f => `  ${f}`).join('\n')}`);
  process.exit(1);
}
console.log(`✓ schedule render: ${passed} assertions`);
