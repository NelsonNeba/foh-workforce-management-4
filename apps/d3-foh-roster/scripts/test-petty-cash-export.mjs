#!/usr/bin/env node
/** The petty cash statement: what the row list says, and what the printed page says. */
import { build } from 'esbuild';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src').replace(/\\/g, '/');
// The bundle has to sit inside the app so the external xlsx-js-style resolves from its node_modules.
const dir = join(here, '..', '.cash-export-test');
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export * from '${src}/lib/petty-cash-export.ts';`);
await build({
  entryPoints: [entry],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: join(dir, 'bundle.mjs'),
  // The workbook writer is browser-and-node capable but heavy; it is not what these assertions are about.
  external: ['xlsx-js-style'],
  logLevel: 'silent',
});
const mod = await import(pathToFileURL(join(dir, 'bundle.mjs')).href);
rmSync(dir, { recursive: true, force: true });

const { statementRows, pettyCashHtml, monthName } = mod;

let passed = 0;
const failures = [];
const ok = (name, cond) => (cond ? passed++ : failures.push(name));

const mk = (over = {}) => ({
  id: over.id ?? 'a', date: over.date ?? '2026-11-02', purpose: over.purpose ?? 'Paid ice',
  branch: 'branch' in over ? over.branch : 'D3', head: 'head' in over ? over.head : 'Purchase',
  paidTo: over.paidTo ?? null, in: over.in ?? 0, out: over.out ?? 0,
  receipts: over.receipts ?? [], note: null, createdAt: over.createdAt ?? '2026-11-02T08:00:00Z',
});

ok('month name reads in words', monthName('2026-11') === 'November 2026');

const entries = [
  mk({ id: 'b', date: '2026-11-03', out: 50 }),
  mk({ id: 'a', date: '2026-11-02', in: 500 }),
  mk({ id: 'c', date: '2026-11-04', out: 20, head: null, purpose: 'Unknown spend' }),
];
const rows = statementRows(entries, 1000);
ok('statement keeps ledger order', rows.map(r => r.date).join(',') === '2026-11-02,2026-11-03,2026-11-04');
ok('statement carries the running balance', rows.map(r => r.balance).join(',') === '1500,1450,1430');
ok('a missing head prints as Uncategorised', rows[2].head === 'Uncategorised');
ok('no opening means no balance column values', statementRows(entries, null).every(r => r.balance === null));

const html = pettyCashHtml({ ym: '2026-11', entries, opening: 1000, preparedBy: 'maya@onelife.ae' });
ok('html names the month', html.includes('November 2026'));
ok('html carries the closing figure', html.includes('1430.00'));
ok('html shows the opening', html.includes('1000.00'));
ok('html has a signature block', html.includes('Prepared by') && html.includes('Approved by'));
ok('html names who prepared it', html.includes('maya@onelife.ae'));
ok('html lists every row', (html.match(/<tr>/g) || []).length >= 3);

// A purpose is user text: it must never become markup in a document that gets signed.
const nasty = pettyCashHtml({ ym: '2026-11', entries: [mk({ purpose: '<script>alert(1)</script> & "x"' })], opening: null });
ok('purpose text is escaped', nasty.includes('&lt;script&gt;') && !nasty.includes('<script>alert'));
ok('quotes are escaped', nasty.includes('&quot;x&quot;'));
ok('no opening prints a dash, not a zero', nasty.includes('—'));

const empty = pettyCashHtml({ ym: '2026-12', entries: [], opening: null });
ok('an empty month says so', empty.includes('Nothing recorded in this month'));
ok('an empty month still has figures', empty.includes('Opening') && empty.includes('Closing'));

if (failures.length) {
  console.error(`FAILED ${failures.length}` + '\n' + failures.map(f => '  ' + f).join('\n'));
  process.exit(1);
}
console.log(`petty cash export: ${passed} assertions`);
