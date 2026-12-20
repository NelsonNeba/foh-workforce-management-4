/**
 * Tests for the 30/60/90 check-in: the 1-5 scale, the three sections, who may still write, and the merge rule
 * that keeps one side's save from wiping the other side's answer.
 * Run with:  node scripts/test-check-in.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src');
const dir = mkdtempSync(join(tmpdir(), 'd3-checkin-'));
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export * from '${join(src, 'lib/check-in.ts').replace(/\\/g, '/')}';`);
const out = join(dir, 'bundle.mjs');
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' });
const { answerProgress, canEditSide, groupPrompts, isAnswered, mergeAnswer, ratingLabel } = await import(pathToFileURL(out).href);

let passed = 0;
const fails = [];
function eq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) passed++;
  else fails.push(name + ': got ' + a + ', expected ' + e);
}

// The template's scale, best to worst.
eq('label 5', ratingLabel(5), 'Outstanding');
eq('label 4', ratingLabel(4), 'Surpasses');
eq('label 1', ratingLabel(1), 'Significantly below');
eq('label none', ratingLabel(null), '');
eq('label out of range', ratingLabel(9), '');

// Three parts, in the template's order, each sorted.
const prompts = [
  { id: 'q1', section: 'Question', order: 200 },
  { id: 'c2', section: 'Category rating', order: 60 },
  { id: 'c1', section: 'Category rating', order: 10 },
  { id: 's1', section: 'Statement', order: 100 },
];
eq('grouped', groupPrompts(prompts).map(g => [g.section, g.items.map(i => i.id)]), [
  ['Category rating', ['c1', 'c2']],
  ['Statement', ['s1']],
  ['Question', ['q1']],
]);

// The employee owns their column until they send it; the supervisor always owns theirs.
eq('employee writes while self review', canEditSide('Self review', 'employee'), true);
eq('employee writes while not started', canEditSide('Not started', 'employee'), true);
eq('employee locked after sending', canEditSide('Manager review', 'employee'), false);
eq('employee locked once acknowledged', canEditSide('Acknowledged', 'employee'), false);
eq('supervisor always writes', canEditSide('Acknowledged', 'supervisor'), true);

// Ratings count for rated sections; text counts for questions.
const rated = { id: 'a1', appraisalId: 'p', staffId: 's', promptId: 'c1', employeeRating: 4, supervisorRating: null, employeeComment: '', supervisorComment: '' };
const answeredQ = { id: 'a2', appraisalId: 'p', staffId: 's', promptId: 'q1', employeeRating: null, supervisorRating: null, employeeComment: 'more bar time', supervisorComment: '' };
eq('rating counts as answered', isAnswered(rated, 'employee', 'Category rating'), true);
eq('missing supervisor rating is not', isAnswered(rated, 'supervisor', 'Category rating'), false);
eq('comment answers a question', isAnswered(answeredQ, 'employee', 'Question'), true);
eq('blank comment does not', isAnswered({ ...answeredQ, employeeComment: '   ' }, 'employee', 'Question'), false);
eq('no answer row is not answered', isAnswered(undefined, 'employee', 'Question'), false);

eq('progress counts employee side', answerProgress([rated, answeredQ], [{ id: 'c1', section: 'Category rating', order: 10, prompt: '', definition: '' }, { id: 'q1', section: 'Question', order: 200, prompt: '', definition: '' }], 'employee'), { answered: 2, of: 2 });
eq('progress counts supervisor side', answerProgress([rated, answeredQ], [{ id: 'c1', section: 'Category rating', order: 10, prompt: '', definition: '' }, { id: 'q1', section: 'Question', order: 200, prompt: '', definition: '' }], 'supervisor'), { answered: 0, of: 2 });

// The merge rule: one side's save never emits the other side's fields.
eq('employee patch touches employee only', mergeAnswer(rated, { employeeRating: 5 }), { employeeRating: 5 });
eq('supervisor patch touches supervisor only', mergeAnswer(rated, { supervisorRating: 2 }), { supervisorRating: 2 });
eq('new row seeds both comments', mergeAnswer(undefined, { employeeRating: 3 }), { employeeRating: 3, employeeComment: '', supervisorComment: '' });
eq('empty patch on existing row is empty', mergeAnswer(rated, {}), {});

rmSync(dir, { recursive: true, force: true });
for (const f of fails) console.error('FAIL ' + f);
console.log(`${passed} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
