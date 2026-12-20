#!/usr/bin/env node
/**
 * Structural checks for the master schedule. Not a render test: the rules below are the invariants
 * that are easy to lose in a refactor and expensive to lose in production — a publish that races its
 * own save, a filter reset that leaves a section on, a grid that quietly grew.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src');
const read = p => readFileSync(join(src, p), 'utf8');
const panel = read('components/petty-cash-panel.tsx');
const route = read('routes/_app/schedule.tsx');
const health = read('components/schedule-health.tsx');
const publish = read('components/schedule-publish.tsx');

let passed = 0;
const failures = [];
const ok = (name, cond) => (cond ? passed++ : failures.push(name));
const has = (name, haystack, needle) => ok(`${name} (${needle})`, haystack.includes(needle));

// ── reliability ────────────────────────────────────────────────────────────
ok('publishing no longer fires saves and publishes in the same tick', !/flushSaves\(\);\s*publish\.mutate/.test(route));
has('publish is gated by the save queue', route, 'drain={drainSaves}');
has('a failed write is reported and retryable', route, 'Save failed — retry');
has('the queue serialises jobs', read('lib/save-queue.ts'), 'async drain()');
has('publish review reads the whole roster', publish, 'previewPublish');
ok('publish review blocks when a save failed', publish.includes("toast.error('Some edits have not saved yet"));

// ── filters and history ────────────────────────────────────────────────────
ok('reset clears the section filter too', /resetFilters[\s\S]{0,220}section: undefined/.test(route));
ok('reset clears the health filter too', /resetFilters[\s\S]{0,260}setCheckFilter\(null\)/.test(route));
ok('the month change clears redo as well as undo', /useEffect\(\(\) => \{\s*undoRef\.current = \[\];\s*redoRef\.current = \[\];/.test(route));
has('undo and redo sit together in the header', route, 'aria-label="Redo"');

// ── the grid that the user asked to keep ───────────────────────────────────
has('mobile day column stays 42px', route, 'compact ? 42 : 56');
has('desktop shift height stays 24px', route, "h-[24px] px-1 text-xs");
has('mobile shift height stays 30px', route, "h-[30px] px-0.5 text-[11px]");
has('body cells keep p-0.5', route, 'border-b border-border p-0.5');
ok('no per-breakpoint padding crept back in', !route.includes('lg:p-1'));

// ── the new management surface ─────────────────────────────────────────────
has('the health strip is mounted', route, '<ScheduleHealth');
has('the issue navigator is mounted', route, '<IssueNavigator');
has('coverage opens from the row and the strip', route, 'setPanel(`date:${d}`)');
has('an employee panel opens from the name', route, 'setPanel(`person:${id}`)');
has('departments collapse', route, 'aria-expanded={!collapsed}');
ok('full screen exists', /setFull\(\(?\w+\)?\s*=>\s*!v\)/.test(route));
has('the bulk bar assigns over a selection', route, 'assignSelection(sc.code)');
has('a bulk edit cannot overwrite a staff block', route, 'absenceOn(person, date)');
has('the cell panel is the shared picker', route, '<ShiftChoices');

// Section holders: the day board mounts it, the board reads and writes deployments, and a hole is visible.
has('the day board has a stations tab', read('routes/_app/daily.tsx'), "{ value: 'stations', label: 'Stations' }");
has('petty cash is a third tab', read('routes/_app/daily.tsx'), "{ value: 'cash' as const, label: 'Petty cash' }");
has('the petty cash tab is admin-gated in the ui', read('routes/_app/daily.tsx'), 'maySeeCash ?');
has('every petty cash write is gated on the server', read('lib/petty-cash.functions.ts'), 'await requireAdmin(context.user)');
has('cash in and cash out are separate buttons', panel, "direction: 'in'");
has('cash out is its own button', panel, "direction: 'out'");
has('the export menu offers excel', panel, 'exportPettyCashExcel');
has('the export menu offers a pdf statement', panel, 'downloadPettyCashPdf');
has('head chips filter the table', panel, 'aria-pressed={headFilter === head.head}');
has('a locked month disables the write buttons', panel, 'disabled={locked}');
has('phones get cards instead of the table', panel, 'sm:hidden');
has('imported rows are marked', panel, 'isImported');
has('the opening can be carried from last month', panel, 'Carry forward');
has('getPettyCash reports last month closing', read('lib/petty-cash.functions.ts'), 'cashPosition(prevOpening.amount, prevEntries).closing');
has('a lock is enforced on the server, not just the ui', read('lib/petty-cash.functions.ts'), 'assertUnlocked(data.date.slice(0, 7))');
has('deletes check the lock too', read('lib/petty-cash.functions.ts'), 'assertEntryUnlocked(data.id)');
has('receipts cannot be added to a locked month', read('lib/petty-cash.functions.ts'), 'await assertEntryUnlocked(data.id);');
has('there is a lock switch', read('lib/petty-cash.functions.ts'), 'setCashLock');
has('the stations tab renders the board', read('routes/_app/daily.tsx'), "tab === 'stations'");
has('the board is only mounted on its tab', read('routes/_app/daily.tsx'), '<StationBoard rota={rota} date={date} />');
has('the message is generated from the board', read('components/station-board.tsx'), 'sectionsMessage(');
has('the message stays editable', read('components/station-board.tsx'), 'setDraft(e.target.value)');
has('export: copy', read('components/station-board.tsx'), 'navigator.clipboard.writeText(message)');
has('export: download', read('components/station-board.tsx'), "link.download = 'sections-'");
has('export: share where the device supports it', read('components/station-board.tsx'), 'nav.share({');
has('the board reads holders from the server', read('components/station-board.tsx'), 'getDeployments({ data: { date } })');
has('the board saves the date as a whole', read('components/station-board.tsx'), 'saveDeployments({');
has('an unheld station says so', read('components/station-board.tsx'), 'nobody');
has('the paste is read before it is applied', read('components/station-board.tsx'), 'readPaste');
has('only people on duty can be added by hand', read('components/station-board.tsx'), 'rota.works(s.id, date)');
ok('the old inline picker is gone', !route.includes('const renderCode = (sc:'));
has('the picker warns before the tap', read('lib/shift-choices.ts'), 'rota.previewIssues(staff, date, c.code)');
has("the picker prints short codes", read("components/shift-choices.tsx"), "shortCode(c.code)");
// The "build next week" notice: about the fortnight ahead, and it speaks when nothing is built.
has('the gap notice reads the fortnight ahead', route, 'horizon(todayIso(), 14, addDays)');
has('the gap notice names the first blank day', route, 'planGap(ahead)');
has('the notice has a case for everything being blank', route, 'gap.allBlank');
ok('the notice no longer reads the visible range', !route.includes('lastPlanned') && !route.includes('daysAfterPlan'));

ok('the picker has no Recent section', !read('lib/shift-choices.ts').includes("'Recent'"));
has('work shift grid is four columns', read('components/shift-choices.tsx'), 'grid grid-cols-4');
has('status grid is three columns', read('components/shift-choices.tsx'), 'grid grid-cols-3');
has('work and status split on the configured flag', read('components/shift-choices.tsx'), 'isWorkingShift === true');
ok('tinted chips carry their own ink token', read('components/shift-choices.tsx').includes('FILL_INK'));
ok('the reason moved to a hover/focus line', read('components/shift-choices.tsx').includes('{hint ??'));
has('a marked option names every rule', read('components/shift-choices.tsx'), 'allMarks.map(m => m.label)');
has('the picker wears the grid glyphs', read('components/shift-choices.tsx'), 'previewGlyphs(c.notes, 5)');
ok('the grid glyph source is shared, not copied', read('routes/_app/schedule.tsx').includes("from '../../lib/flags'") && !read('routes/_app/schedule.tsx').includes('function flagGlyph('));
ok('no bare dot marker is left', !read('components/shift-choices.tsx').includes('MARK_INK'));
has('picker chips use the cell height below 1024', read('components/shift-choices.tsx'), 'h-[30px]');
has('picker chips use the cell height above 1024', read('components/shift-choices.tsx'), 'lg:h-[24px]');
ok('picker chip heights equal the grid cell heights', read('routes/_app/schedule.tsx').includes("narrow ? 'h-[30px] px-0.5 text-[11px]' : 'h-[24px] px-1 text-xs'"));
has('staff and date share the compact header', read('components/shift-choices.tsx'), '{staff.name} <span className="text-muted-foreground">· {shortDate(date)}</span>');
has('clear X is accessible and names the person', read('components/shift-choices.tsx'), 'aria-label={`Clear ${staff.name}');
has('clear X is accessible and names the date', read('components/shift-choices.tsx'), 'on ${shortDate(date)}`}');
ok('full-width clear row is gone', !read('components/shift-choices.tsx').includes('Clear cell</button>'));
ok(
  "the picker does not print the paid hours",
  !read("components/shift-choices.tsx").includes(">{c.hours}h</span>"),
);
has("the picker keeps the hours on hover", read("components/shift-choices.tsx"), "c.hours > 0 ? `${c.hours}h`");
has("the picker popover cannot overflow a phone", read("routes/_app/schedule.tsx"), "calc(100vw-1rem)");

// ── tables ──────────────────────────────────────────────────────────────────
// Every route with a table needs a scroller: a squashed table loses columns silently on a phone.
const tableRoutes = ['analytics.tsx','appraisals.index.tsx','leave-plan.tsx','me.tsx','ph.tsx','schedule.tsx','setup.tsx','sick.tsx','timesheet.tsx','weekly.tsx'];
ok(
  'every table route can scroll instead of squashing',
  tableRoutes.every(f => { const src = read('routes/_app/' + f); return src.includes('overflow-x-auto') || src.includes('overflow-auto'); }),
);

// ── copy week ──────────────────────────────────────────────────────────────
has('copy week protects every classified absence', route, "const kind = sim.kind(existing);");
ok('copy week defaults to filling empty cells only', /useState\(true\);\s*const \[skipConflicts/.test(route));
has('copy week can target the selection', route, 'Selected (${selectedIds.length})');

// ── panels do not invent numbers ───────────────────────────────────────────
ok('coverage panel reads the roster', health.includes('const d = rota.day(date);'));
ok('person panel reads personMonth', health.includes('personMonth(rota, staff, days)'));
ok('no placeholder metrics in the strip', !/\b(12|24|36)\b on duty/.test(health));

if (failures.length) {
  console.error(`✗ ${failures.length} failed\n${failures.map(f => `  ${f}`).join('\n')}`);
  process.exit(1);
}
console.log(`✓ schedule ui: ${passed} invariants`);
