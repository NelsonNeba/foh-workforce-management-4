#!/usr/bin/env node
/** The "build next week" notice: where the rota has holes, and when there is nothing at all. */
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', 'src').replace(new RegExp(String.fromCharCode(92) + String.fromCharCode(92), 'g'), '/');
const dir = mkdtempSync(join(tmpdir(), 'd3-gap-'));
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export * from '${src}/lib/plan-gaps.ts';`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: join(dir, 'bundle.mjs'), logLevel: 'silent' });
const mod = await import(pathToFileURL(join(dir, 'bundle.mjs')).href);
rmSync(dir, { recursive: true, force: true });

const { planGap, horizon } = mod;
let passed = 0;
const failures = [];
const ok = (name, cond) => (cond ? passed++ : failures.push(name));
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

const full = planGap([{ date: '2026-12-14', onDuty: 3 }, { date: '2026-12-15', onDuty: 2 }]);
ok('a fully built stretch has no gap', full.first === null && full.blank.length === 0 && full.allBlank === false);
const empty = planGap([{ date: '2026-12-14', onDuty: 0 }, { date: '2026-12-15', onDuty: 0 }]);
ok('an unbuilt stretch is a gap, not silence', empty.allBlank === true && empty.first === '2026-12-14' && empty.blank.length === 2);
const hole = planGap([{ date: '2026-12-14', onDuty: 3 }, { date: '2026-12-15', onDuty: 0 }, { date: '2026-12-16', onDuty: 2 }]);
ok('a hole in the middle reports its first day', hole.first === '2026-12-15' && hole.blank.length === 1 && hole.allBlank === false);
const h = horizon('2026-12-17', 14, addDays);
ok('the horizon is inclusive', h.length === 14 && h[0] === '2026-12-17');
ok('the horizon reaches a fortnight', h[13] === '2026-12-30');

if (failures.length) {
  console.error(`FAILED ${failures.length}` + String.fromCharCode(10) + failures.map(f => '  ' + f).join(String.fromCharCode(10)));
  process.exit(1);
}
console.log(`plan gaps: ${passed} assertions`);
