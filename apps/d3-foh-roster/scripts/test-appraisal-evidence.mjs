/**
 * Tests for the evidence panel: the numbers a review shows must trace to stored rows, and protected leave
 * must never be counted as absence to judge. Run with:  node scripts/test-appraisal-evidence.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src');
const dir = mkdtempSync(join(tmpdir(), 'd3-evidence-'));
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export * from '${join(src, 'lib/appraisal-evidence.ts').replace(/\\/g, '/')}';`);
const out = join(dir, 'bundle.mjs');
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' });
const { buildEvidence, overlapDays } = await import(pathToFileURL(out).href);

let passed = 0;
const fails = [];
function eq(name, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) passed++;
  else fails.push(name + ': got ' + a + ', expected ' + e);
}

// Overlap is inclusive, and clipping matters.
eq('overlap full', overlapDays('2026-01-01', '2026-01-31', '2026-01-01', '2026-12-31'), 31);
eq('overlap one day', overlapDays('2026-03-04', '2026-03-04', '2026-01-01', '2026-12-31'), 1);
eq('overlap none', overlapDays('2025-12-01', '2025-12-31', '2026-01-01', '2026-12-31'), 0);
eq('overlap starts before', overlapDays('2025-12-20', '2026-01-05', '2026-01-01', '2026-12-31'), 5);
eq('overlap bad date', overlapDays('nonsense', '2026-01-05', '2026-01-01', '2026-12-31'), 0);

const base = {
  periodFrom: '2026-01-01',
  periodTo: '2026-12-31',
  certExpiryDate: '2027-03-01',
  skills: ['Barista', 'POS'],
  today: '2026-12-01',
  goals: [],
  absence: { kind: '', from: '', to: '' },
  episodes: [],
};

// Off days and holidays are rostered but not worked.
const ev = buildEvidence({
  ...base,
  entries: [
    { date: '2026-01-05', hours: 11 },
    { date: '2026-01-06', hours: 11 },
    { date: '2026-01-06', hours: 0 },
    { date: '2026-01-07', hours: 0 },
  ],
});
eq('worked days', ev.workedDays, 2);
eq('rostered days', ev.rosteredDays, 4);
eq('hours', ev.hours, 22);
eq('skills copied', ev.skills, ['Barista', 'POS']);
eq('cert days left', ev.certDaysLeft, 90);

// Sick: spells count distinct episodes, days clip to the period.
eq(
  'sick spells and days',
  (({ sickSpells, sickDays }) => ({ sickSpells, sickDays }))(
    buildEvidence({
      ...base,
      entries: [],
      episodes: [
        { fromDate: '2026-03-01', toDate: '2026-03-04', episodeKey: 'e1' },
        { fromDate: '2026-05-10', toDate: '2026-05-10', episodeKey: 'e2' },
        { fromDate: '2025-12-28', toDate: '2026-01-02', episodeKey: 'e3' },
      ],
    }),
  ),
  { sickSpells: 3, sickDays: 7 },
);

// A multi-month episode stored as several rows sharing a key is one spell.
eq(
  'sick multi row one spell',
  buildEvidence({
    ...base,
    entries: [],
    episodes: [
      { fromDate: '2026-02-20', toDate: '2026-03-10', episodeKey: 'same' },
      { fromDate: '2026-02-20', toDate: '2026-03-10', episodeKey: 'same' },
    ],
  }).sickSpells,
  1,
);

// Protected leave is context, and never enters the sick count.
const protectedEv = buildEvidence({
  ...base,
  entries: [],
  absence: { kind: 'Maternity', from: '2026-04-01', to: '2026-07-31' },
});
eq('protected kind', protectedEv.protectedKind, 'Maternity');
eq('protected days', protectedEv.protectedDays, 122);
eq('protected not sick', protectedEv.sickDays, 0);
eq('not protected kind', buildEvidence({ ...base, entries: [], absence: { kind: 'Annual', from: '2026-04-01', to: '2026-04-10' } }).protectedKind, '');

// Goals: dropped goals are neither met nor counted.
eq(
  'goals met',
  (({ goalsMet, goalsTotal }) => ({ goalsMet, goalsTotal }))(
    buildEvidence({
      ...base,
      entries: [],
      goals: [{ status: 'Done' }, { status: 'Open' }, { status: 'Dropped' }, { status: 'Done' }],
    }),
  ),
  { goalsMet: 2, goalsTotal: 3 },
);

// No certificate means no figure, not a zero or a guess.
eq('cert missing', buildEvidence({ ...base, entries: [], certExpiryDate: '' }).certDaysLeft, null);
eq('cert expired', buildEvidence({ ...base, entries: [], certExpiryDate: '2026-11-01' }).certDaysLeft, -30);

// Stations, punctuality, guest moments and cover: measured, not remembered.
const rich = buildEvidence({
  ...base,
  entries: [],
  stations: [
    { station: 'Cocktail / Bar', level: 'Signed off' },
    { station: 'POS & Cash Handling', level: 'Training' },
    { station: 'PIC / Keyholder', level: 'Can train others' },
  ],
  notes: [
    { kind: 'Late arrival', minutes: 10 },
    { kind: 'Late arrival', minutes: 5 },
    { kind: 'Praise', minutes: null },
    { kind: 'No-show', minutes: null },
    { kind: 'Complaint', minutes: null },
  ],
  swaps: { given: 2, taken: 1 },
});
eq('stations signed off of recorded', [rich.stationsSignedOff, rich.stationsTotal], [2, 3]);
eq('late count and minutes', [rich.lateArrivals, rich.lateMinutes], [2, 15]);
eq('no shows', rich.noShows, 1);
eq('praise and complaints', [rich.praise, rich.complaints], [1, 1]);
eq('swaps given and taken', [rich.swapsGiven, rich.swapsTaken], [2, 1]);

// With nothing logged, the panel reports zeros rather than inventing anything.
const bare = buildEvidence({ ...base, entries: [] });
eq('bare panel is zero, not guessed', [bare.stationsSignedOff, bare.stationsTotal, bare.lateArrivals, bare.praise, bare.swapsGiven], [0, 0, 0, 0, 0]);

rmSync(dir, { recursive: true, force: true });
for (const f of fails) console.error('FAIL ' + f);
console.log(`${passed} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
