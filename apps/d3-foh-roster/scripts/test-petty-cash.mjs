#!/usr/bin/env node
/** Petty cash arithmetic: money, running balance, category buckets, and the import's head aliases. */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src').replace(/\\/g, '/');
const dir = mkdtempSync(join(tmpdir(), 'd3-cash-'));
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export * from '${src}/lib/petty-cash.ts';`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: join(dir, 'bundle.mjs'), logLevel: 'silent' });
const mod = await import(pathToFileURL(join(dir, 'bundle.mjs')).href);
rmSync(dir, { recursive: true, force: true });

const {
  sumMoney, round2, cashPosition, ledger, byHead, needsReceipt, classifyHead, entriesIn, toCsv, monthKey, money,
} = mod;

let passed = 0;
const failures = [];
const ok = (name, cond) => (cond ? passed++ : failures.push(name));

// Amounts are summed as money, not as floats: 0.1 + 0.2 is the classic way a cash book drifts by a fils.
ok('money sums without float drift', sumMoney([0.1, 0.2, 0.3]) === 0.6);
ok('round2 keeps two decimals', round2(1.005) === 1.01 && round2(-0) === 0);

const mk = (over = {}) => ({
  id: over.id ?? 'a', date: over.date ?? '2026-11-02', purpose: over.purpose ?? 'Paid ice',
  branch: over.branch ?? 'D3', head: 'head' in over ? over.head : 'Purchase', paidTo: over.paidTo ?? null,
  in: over.in ?? 0, out: over.out ?? 0, receipts: over.receipts ?? [], note: over.note ?? null,
  createdAt: over.createdAt ?? '2026-11-02T08:00:00Z',
});

const pos = cashPosition(500, [mk({ in: 200 }), mk({ out: 50.5 }), mk({ out: 100 })]);
ok('position totals in and out', pos.in === 200 && pos.out === 150.5);
ok('position movement is in minus out', pos.movement === 49.5);
ok('position closing adds the opening', pos.closing === 549.5);
ok('position counts entries', pos.entries === 3);

const unknown = cashPosition(null, [mk({ out: 10 })]);
ok('no opening means no closing, not zero', unknown.closing === null && unknown.movement === -10);

// The running balance follows the ledger order, including two rows on the same day.
const rows = ledger([
  mk({ id: 'a', date: '2026-11-03', out: 20, createdAt: '2026-11-03T09:00:00Z' }),
  mk({ id: 'b', date: '2026-11-02', in: 100, createdAt: '2026-11-02T09:00:00Z' }),
  mk({ id: 'c', date: '2026-11-02', out: 30, createdAt: '2026-11-02T11:00:00Z' }),
], 200);
ok('ledger orders by date then creation', rows.map(r => r.id).join('') === 'bca');
// 200 + 100 - 30 - 20, in the order b, c, a
ok('ledger runs the balance down the page', rows.map(r => r.balance).join(',') === '300,270,250');
ok('ledger with no opening reports null balances', ledger([mk({ out: 5 })], null).every(r => r.balance === null));

const heads = byHead([
  mk({ out: 100, head: 'Siege' }), mk({ out: 100, head: 'Siege' }), mk({ out: 40, head: null }), mk({ out: 10, head: 'Purchase' }),
]);
ok('heads bucket by name, biggest first', heads.map(h => h.head).join(',') === 'Siege,Uncategorised,Purchase');
ok('uncategorised is a bucket, not folded in', heads[1].out === 40 && heads[1].head === 'Uncategorised');
ok('shares are of the outflow', Math.round(heads[0].share * 100) === 80);

ok('an outflow with no receipt is flagged', needsReceipt([mk({ out: 20, receipts: [] })]).length === 1);
ok('an outflow with a receipt is not', needsReceipt([mk({ out: 20, receipts: [{ url: 'https://uploads.zite.com/x.jpg', filename: 'x.jpg' }] })]).length === 0);
ok('money in needs no receipt', needsReceipt([mk({ in: 500 })]).length === 0);

ok('repair variants collapse', classifyHead('Repair Maint').head === 'Repairs' && classifyHead('repairs').head === 'Repairs');
ok('consumables is purchase', classifyHead('Consumbales').head === 'Purchase');
ok('double space in temp staff still maps', classifyHead('Temp  staff').head === 'Temp staff');
ok('a person is paid-to, not a category', classifyHead('Joey').head === null && classifyHead('Joey').paidTo === 'Joey');
ok('unknown heads stay uncategorised', classifyHead('Gubbins').head === null && classifyHead(null).head === null);

ok('month filter keeps only that month', entriesIn([mk({ date: '2026-11-30' }), mk({ date: '2026-12-01' })], '2026-11').length === 1);
ok('monthKey reads YYYY-MM', monthKey('2026-12-09') === '2026-12');
ok('money prints two decimals', money(5) === '5.00' && money(null) === '');

const csv = toCsv([mk({ purpose: 'Ice, milk', out: 12.5 })]);
ok('csv has a header', csv.split('\n')[0].startsWith('Date,Purpose,Head'));
ok('csv quotes a comma', csv.includes('"Ice, milk"'));
ok('csv writes amounts plain', csv.includes(',12.50,'));

if (failures.length) {
  console.error(`FAILED ${failures.length}` + '\n' + failures.map(f => '  ' + f).join('\n'));
  process.exit(1);
}
console.log(`petty cash: ${passed} assertions`);
