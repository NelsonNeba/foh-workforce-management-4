#!/usr/bin/env node
/**
 * Adds an aria-label to inputs, textareas and select triggers that have no
 * programmatic label. Works on the original JSX (VisualElement wrappers are
 * kept intact).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'src';
const files = [];
(function walk(d) {
  for (const e of readdirSync(d)) {
    const p = join(d, e);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.tsx')) files.push(p);
  }
})(ROOT);

const TAG_RE = /<(?:VisualElement as=\{(?:Input|Textarea)\}|Input|Textarea|SelectTrigger)(?=[\s>\/])/g;

function openTagEnd(text, start) {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth === 0) return i;
  }
  return -1;
}

function clean(s) {
  return s.replace(/<[^>]+>/g, ' ').replace(/\{[^}]*\}/g, ' ').replace(/\s+/g, ' ').trim();
}

function labelBefore(text, pos) {
  const before = text.slice(Math.max(0, pos - 1200), pos);
  const labels = [...before.matchAll(/<(?:Label|VisualElement as=\{Label\})(?=[\s>])[^>]*>([\s\S]*?)<\/(?:Label|VisualElement)>/g)];
  if (labels.length) {
    const t = clean(labels[labels.length - 1][1]);
    if (t && t.length <= 40) return t;
  }
  const lab = [...before.matchAll(/<(?:label|VisualElement as="label")(?=[\s>])[^>]*>([\s\S]*?)<\/(?:label|VisualElement)>/g)];
  if (lab.length) {
    const t = clean(lab[lab.length - 1][1]);
    if (t && t.length <= 40) return t;
  }
  const spans = [...before.matchAll(/<(?:span|VisualElement as="span")(?=[\s>])[^>]*>([\s\S]*?)<\/(?:span|VisualElement)>/g)];
  if (spans.length) {
    const t = clean(spans[spans.length - 1][1]);
    if (t && t.length <= 40) return t;
  }
  const divs = [...before.matchAll(/<(?:div|VisualElement as="div")(?=[\s>])[^>]*>([\s\S]*?)<\/(?:div|VisualElement)>/g)];
  if (divs.length) {
    const t = clean(divs[divs.length - 1][1]);
    if (t && t.length <= 40) return t;
  }
  return null;
}

let total = 0;
const unresolved = [];
for (const f of files) {
  let text = readFileSync(f, 'utf8');
  let changed = false;
  const inserts = [];
  TAG_RE.lastIndex = 0;
  let m;
  while ((m = TAG_RE.exec(text))) {
    const start = m.index;
    const end = openTagEnd(text, start);
    if (end < 0) continue;
    const tag = text.slice(start, end + 1);
    if (/\baria-label\b/.test(tag)) continue;
    const ph = tag.match(/placeholder="([^"]+)"/);
    let label = labelBefore(text, start);
    if (!label && ph) label = ph[1];
    if (!label) {
      const line = text.slice(0, start).split('\n').length;
      unresolved.push(`${f}:${line} <${m[0].replace(/^</, '')}>`);
      continue;
    }
    const esc = label.replace(/"/g, '&quot;');
    inserts.push({ at: start + m[0].length, str: ` aria-label="${esc}"` });
  }
  if (inserts.length) {
    inserts.sort((a, b) => b.at - a.at);
    for (const ins of inserts) text = text.slice(0, ins.at) + ins.str + text.slice(ins.at);
    writeFileSync(f, text);
    total += inserts.length;
    changed = true;
  }
}
console.log(`labelled ${total}`);
if (unresolved.length) console.log('unresolved:\n  ' + unresolved.join('\n  '));
