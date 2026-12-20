#!/usr/bin/env node
/** The "SECTIONS TODAY" reader: the message a manager actually pastes, not a tidy one. */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src').replace(/./g, c => (c === String.fromCharCode(92) ? '/' : c));
const dir = mkdtempSync(join(tmpdir(), 'd3-stations-'));
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export * from '${src}/lib/stations.ts';` + String.fromCharCode(10) + `export * from '${src}/lib/deployments.ts';`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: join(dir, 'bundle.mjs'), logLevel: 'silent' });
const mod = await import(pathToFileURL(join(dir, 'bundle.mjs')).href);
rmSync(dir, { recursive: true, force: true });

const { STATIONS, stationOf, parseSectionsToday, resolveHolder, planFromPaste, withHolder, withoutHolder, byStation, sectionsMessage } = mod;
let passed = 0;
const failures = [];
const ok = (name, cond) => (cond ? passed++ : failures.push(name));
const NL = String.fromCharCode(10);

const message = [
  '*SECTIONS TODAY*',
  'COUNTER: Maya',
  'OUTSIDE: @Unknown user @Unknown user',
  'OLD 1LIFE: @Unknown user',
  'NEW 1LIFE: @Unknown user',
  'MEZZ: @Unknown user@Unknown user @Unknown user',
  'PASS: @Unknown user @Unknown user',
  'ALCOHOL BAR: @Unknown user @Unknown user pls you guys should help run the drinks',
  'COFFEE BAR: @Unknown user @Unknown user pls help with running water/coffee',
  'RUNNERS  @Unknown user @Unknown user',
  'DELIVERY @Unknown user',
  '*Sweetcorn Soup*',
  '*@Unknown user will be upstairs during the event of tonight pls. do your setup immediately after your break by 5pm. Thanks*',
  '@Unknown user will be upstairs until about 8pm to assist',
  '@Unknown user pls upstairs needs to be closed by 2:30 especially the stage side for set up.',
].join(NL);

const parsed = parseSectionsToday(message);

ok('the list is the ten stations the venue uses', STATIONS.length === 10 && STATIONS.join('|') === 'COUNTER|OUTSIDE|OLD 1LIFE|NEW 1LIFE|MEZZANINE|PASS|ALCOHOL BAR|COFFEE BAR|RUNNERS|DELIVERY');
ok('every section in the message is read', parsed.sections.length === 10);
ok('sections keep the venue order', parsed.sections.map(s => s.station).join('|') === STATIONS.join('|'));
ok('the short heading MEZZ becomes MEZZANINE', parsed.sections[4].station === 'MEZZANINE');
ok('holder counts are read per section', parsed.sections.map(s => s.holders.length).join(',') === '1,2,1,1,3,2,2,2,2,1');
ok('seventeen holders in total', parsed.sections.reduce((n, s) => n + s.holders.length, 0) === 17);
ok('a bare name with no @ is still a person', parsed.sections[0].holders[0] === 'Maya');
ok('concatenated handles split apart', parsed.sections[4].holders.length === 3);
ok('a section with no colon still parses', parsed.sections[8].holders.length === 2 && parsed.sections[9].holders.length === 1);
ok('prose after the names is kept, not counted as a person', parsed.sections[6].note.startsWith('pls you guys') && parsed.sections[6].holders.length === 2);
ok('the coffee instruction survives', parsed.sections[7].note.includes('water/coffee') && parsed.sections[7].holders.length === 2);
ok('four trailing lines are announcements, not sections', parsed.announcements.length === 4);
ok('nothing is filed as an unknown section', parsed.unknown.length === 0);

const people = [
  { id: 's1', name: 'Maya Haddad' },
  { id: 's2', name: 'Sara Ali' },
  { id: 's3', name: 'Sara Khan' },
];
ok('a unique first name resolves', resolveHolder('Maya', people) === 's1');
ok('a full name resolves', resolveHolder('Maya Haddad', people) === 's1');
ok('an unresolvable handle stays empty', resolveHolder('Unknown user', people) === null);
ok('an ambiguous name is not guessed', resolveHolder('Sara', people) === null);
ok('names match case-insensitively', resolveHolder('maya', people) === 's1');

ok('an alias resolves', stationOf('MEZZ') === 'MEZZANINE' && stationOf('old 1 life') === 'OLD 1LIFE');
ok('a stranger heading is not a station', stationOf('Milk tea') === null && stationOf('') === null);


// The paste becomes rows: resolved people are saved, those off that day are reported, strangers stay empty.
const plan = planFromPaste(parsed, people, id => id === 's1');
ok('the plan saves one row per resolved holder', plan.rows.length === 1 && plan.rows[0].station === 'COUNTER' && plan.rows[0].staffId === 's1');
ok('the section note rides along on the row', plan.rows[0].note === '');
ok('unresolvable names are reported, not saved', plan.unresolved.length === 16 && plan.unresolved.every(n => n === 'Unknown user'));
ok('a resolved person who is off that day is flagged', planFromPaste(parsed, people, () => false).lines[0].offDuty.length === 1);
ok('announcements survive the plan', plan.announcements.length === 4);
ok('adding a holder is idempotent', withHolder([], 'PASS', 's1').length === 1 && withHolder([{ station: 'PASS', staffId: 's1' }], 'PASS', 's1').length === 1);
ok('removing one holder leaves the others', withoutHolder([{ station: 'PASS', staffId: 's1' }, { station: 'PASS', staffId: 's2' }], 'PASS', 's1').length === 1);
ok('stations are grouped in venue order', Object.keys(byStation([{ station: 'DELIVERY' }])).join('|') === STATIONS.join('|'));


// The board written back out as a message, and read again: the app must parse its own export.
const msg = sectionsMessage([{ station: 'COUNTER', staffName: 'Maya' }, { station: 'MEZZANINE', staffName: 'A' }, { station: 'MEZZANINE', staffName: 'B' }], 'Sun 20 Dec');
ok('the message carries the header and the date', msg.split(String.fromCharCode(10))[0] === '*SECTIONS TODAY*' && msg.includes('Sun 20 Dec'));
ok('every station gets a line, empty ones included', STATIONS.every(s => msg.includes(s + ':')));
ok('a holder is written after the station', msg.includes('COUNTER: Maya'));
ok('several holders share a line', msg.includes('MEZZANINE: A B'));
ok('empty stations can be dropped', !sectionsMessage([], 'x', { includeEmpty: false }).includes('OUTSIDE:'));
const reread = parseSectionsToday(msg);
ok('the app can read its own export', reread.sections.length === 10 && reread.sections[0].holders.join(',') === 'Maya');
ok('a two-holder line survives the round trip', reread.sections[4].holders.length === 2);

if (failures.length) {
  console.error(`FAILED ${failures.length}` + NL + failures.map(f => '  ' + f).join(NL));
  process.exit(1);
}
console.log(`stations: ${passed} assertions`);
