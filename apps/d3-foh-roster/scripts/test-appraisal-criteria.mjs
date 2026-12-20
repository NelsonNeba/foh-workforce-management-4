/**
 * Tests for the criteria framework: which levels a criterion offers, grouping into the six categories, and the
 * arithmetic that turns the answers into an overall band.
 * Run with:  node scripts/test-appraisal-criteria.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src');
const dir = mkdtempSync(join(tmpdir(), 'd3-criteria-'));
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export * from '${join(src, 'lib/appraisal-criteria.ts').replace(/\\/g, '/')}';`);
const out = join(dir, 'bundle.mjs');
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' });
const { anchorFor, groupCriteria, levelsFor, overallPerformance, parseAnchors, ratingSummary, visibleCriteria } = await import(pathToFileURL(out).href);

let passed = 0;
const fails = [];
function eq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) passed++;
  else fails.push(name + ': got ' + a + ', expected ' + e);
}

// Anchors are one per line; blank lines are not a level.
eq('parse keeps five', parseAnchors('a\nb\nc\nd\ne'), ['a', 'b', 'c', 'd', 'e']);
eq('parse drops blanks', parseAnchors(' a \n\n b\n'), ['a', 'b']);

// Five anchors = the five levels; two anchors (grooming) = meets or below.
eq('five levels', levelsFor(['a', 'b', 'c', 'd', 'e']), ['Exceptional', 'Strong', 'Meets', 'Below', 'Poor']);
eq('two anchors map to meets/below', levelsFor(['fits', 'below']), ['Meets', 'Below']);
eq('three anchors spread across the scale', levelsFor(['a', 'b', 'c']), ['Exceptional', 'Meets', 'Poor']);
eq('four anchors skip a level', levelsFor(['a', 'b', 'c', 'd']), ['Exceptional', 'Strong', 'Below', 'Poor']);
eq('anchor text is the answer', anchorFor({ anchors: ['best', 'good', 'fine', 'weak', 'poor'] }, 'Meets'), 'fine');
eq('short criterion anchor', anchorFor({ anchors: ['fits', 'below'] }, 'Below'), 'below');

// Grouped into the six categories, in the template's order, manager-only hidden from staff.
const criteria = [
  { id: '1', category: 'Teamwork', order: 11, managerOnly: false },
  { id: '2', category: 'Teamwork', order: 10, managerOnly: true },
  { id: '3', category: 'Work Ethic', order: 200, managerOnly: false },
  { id: '4', category: 'Integrity', order: 5, managerOnly: false },
];
eq('grouped by category', groupCriteria(criteria).map(g => [g.category, g.items.map(i => i.id)]), [
  ['Work Ethic', ['3']],
  ['Integrity', ['4']],
  ['Teamwork', ['2', '1']],
]);
// A category the template does not know (the capacity question) still groups, and comes after the six.
eq(
  'an extra category sorts last',
  groupCriteria([...criteria, { id: '5', category: 'Capacity', order: 270, managerOnly: false }]).map(g => g.category),
  ['Work Ethic', 'Integrity', 'Teamwork', 'Capacity'],
);
eq('staff lose manager criteria', visibleCriteria(criteria, false).map(c => c.id), ['1', '3', '4']);
eq('managers keep them', visibleCriteria(criteria, true).map(c => c.id), ['1', '2', '3', '4']);

// The overall is arithmetic on the answers: 5 down to 1, averaged, then read off thresholds.
const ids = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
eq('no ratings, no band', overallPerformance([], ids), { band: '', average: 0, rated: 0, of: 4, complete: false });
eq(
  'all meets is adequate',
  (({ band, average }) => ({ band, average }))(overallPerformance(ids.map(i => ({ criterionId: i.id, level: 'Meets' })), ids)),
  { band: 'Adequate', average: 3 },
);
eq(
  'mostly strong is good',
  overallPerformance(
    [{ criterionId: 'a', level: 'Exceptional' }, { criterionId: 'b', level: 'Strong' }, { criterionId: 'c', level: 'Strong' }, { criterionId: 'd', level: 'Meets' }],
    ids,
  ).band,
  'Good',
);
eq(
  'mostly poor is unsatisfactory',
  overallPerformance(
    [{ criterionId: 'a', level: 'Poor' }, { criterionId: 'b', level: 'Below' }, { criterionId: 'c', level: 'Below' }, { criterionId: 'd', level: 'Meets' }],
    ids,
  ).band,
  'Unsatisfactory',
);
eq('too few ratings, no band', overallPerformance([{ criterionId: 'a', level: 'Meets' }], ids).band, '');
eq('partial coverage flagged', overallPerformance([{ criterionId: 'a', level: 'Meets' }], ids).complete, false);
eq('unknown criterion ignored', overallPerformance([{ criterionId: 'zzz', level: 'Exceptional' }], ids).rated, 0);

// A tally of the manager's own ratings.
eq('summary counts', ratingSummary([{ level: 'Meets' }, { level: 'Meets' }, { level: 'Strong' }], 19).counts, {
  Exceptional: 0,
  Strong: 1,
  Meets: 2,
  Below: 0,
  Poor: 0,
});
eq('summary totals', (({ rated, of }) => [rated, of])(ratingSummary([{ level: 'Meets' }], 19)), [1, 19]);

rmSync(dir, { recursive: true, force: true });
for (const f of fails) console.error('FAIL ' + f);
console.log(`${passed} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
