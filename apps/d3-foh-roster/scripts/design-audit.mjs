#!/usr/bin/env node
/**
 * Design audit for the FOH app: contrast checker, touch-target validator, accessibility auditor.
 * Source + token based (the live app is behind the Zite sign-in wall), so it runs anywhere:
 *   node scripts/design-audit.mjs [--json]
 *
 * Contrast is computed from the real HSL tokens in src/index.css (light and dark) for every
 * foreground/background pair the screens actually use. Touch targets are measured from the
 * Tailwind height classes on every interactive element (44px floor, with the coarse-pointer
 * rule that raises h-9 only). Accessibility checks labels, roles, headings and input naming.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const src = join(root, 'src');
const json = process.argv.includes('--json');

const SCREENS = {
  'routes/_app/daily.tsx': 'Day Board',
  'routes/_app/schedule.tsx': 'Schedule',
  'routes/_app/weekly.tsx': 'Weekly Roster',
  'routes/_app/auto-schedule.tsx': 'Auto Schedule',
  'routes/_app/sick.tsx': 'Absence Log',
  'routes/_app/leave-plan.tsx': 'Leave Plan',
  'routes/_app/ph.tsx': 'PH & Lieu Ledger',
  'routes/_app/timesheet.tsx': 'Timesheet',
  'routes/_app/onboarding.tsx': 'Onboarding',
  'routes/_app/appraisals.index.tsx': 'Appraisals',
  'routes/_app/appraisals.$id.tsx': 'Appraisal detail',
  'routes/_app/analytics.tsx': 'Insights',
  'routes/_app/setup.tsx': 'Setup',
  'routes/_app/me.tsx': 'My Shifts',
  'routes/_app.tsx': 'Shell (nav)',
};
const SHARED = [
  'components/bits.tsx',
  'components/approvals.tsx',
  'components/away-blocks.tsx',
  'components/check-in-form.tsx',
  'components/draft-preview.tsx',
  'components/insights-coverage.tsx',
  'components/insights-team.tsx',
  'components/install-app.tsx',
  'components/my-reviews.tsx',
  'components/onboarding-item-dialog.tsx',
  'components/petty-cash-panel.tsx',
  'components/schedule-health.tsx',
  'components/schedule-publish.tsx',
  'components/setup-parts.tsx',
  'components/shift-choices.tsx',
  'components/station-board.tsx',
  'components/team-leave.tsx',
];

// ---------- colour maths ----------
const css = readFileSync(join(src, 'index.css'), 'utf8');
function blockTokens(selector) {
  const out = {};
  const re = new RegExp(`${selector}\\s*\\{([\\s\\S]*?)\\}`, 'g');
  let m;
  while ((m = re.exec(css))) {
    for (const line of m[1].split('\n')) {
      const t = line.match(/--([a-z0-9-]+):\s*([0-9.]+)\s+([0-9.]+)%\s+([0-9.]+)%/i);
      if (t) out[t[1]] = [Number(t[2]), Number(t[3]) / 100, Number(t[4]) / 100];
    }
  }
  return out;
}
const light = blockTokens(':root');
const dark = { ...light, ...blockTokens('\\.dark') };

function hslToRgb([h, s, l]) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return [r + m, g + m, b + m];
}
const lum = rgb => {
  const f = v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = rgb.map(f);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const la = lum(a), lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};
const hexToRgb = hex => {
  const h = hex.replace('#', '');
  const n = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  return [0, 2, 4].map(i => parseInt(n.slice(i, i + 2), 16) / 255);
};
const blend = (fg, alpha, bg) => fg.map((c, i) => c * alpha + bg[i] * (1 - alpha));

const PAIRS = [
  ['foreground', 'background', 4.5, 'body text on the page'],
  ['foreground', 'card', 4.5, 'body text on cards'],
  ['foreground', 'muted', 4.5, 'body text on muted bands'],
  ['card-foreground', 'card', 4.5, 'card text'],
  ['muted-foreground', 'background', 4.5, 'secondary text on the page'],
  ['muted-foreground', 'card', 4.5, 'secondary text on cards'],
  ['muted-foreground', 'muted', 4.5, 'secondary text on muted bands'],
  ['primary', 'background', 4.5, 'links/active text on the page'],
  ['primary', 'card', 4.5, 'links/active text on cards'],
  ['primary-foreground', 'primary', 4.5, 'text on primary buttons'],
  ['destructive', 'background', 4.5, 'destructive text on the page'],
  ['destructive', 'card', 4.5, 'destructive text on cards'],
  ['destructive-foreground', 'destructive', 4.5, 'text on destructive buttons'],
  ['warning', 'background', 4.5, 'warning text on the page'],
  ['warning', 'card', 4.5, 'warning text on cards'],
  ['warning', 'warning-subtle', 4.5, 'warning text on warning banners'],
  ['success', 'background', 4.5, 'success text on the page'],
  ['success', 'card', 4.5, 'success text on cards'],
  ['success', 'success-subtle', 4.5, 'success text on success banners'],
  ['danger', 'background', 4.5, 'danger text on the page'],
  ['danger', 'card', 4.5, 'danger text on cards'],
  ['danger', 'danger-subtle', 4.5, 'danger text on danger banners'],
  ['secondary-foreground', 'secondary', 4.5, 'text on secondary fills'],
  ['accent-foreground', 'accent', 4.5, 'text on accent fills'],
  ['sidebar-foreground', 'sidebar-background', 4.5, 'sidebar text'],
  ['sidebar-primary', 'sidebar-background', 4.5, 'sidebar accent text'],
];

// literal palette classes used in screens; each is checked in the mode and on the surface it applies to
const CHIP_COLORS = ['#cfe8ff', '#d9d2f0', '#dbeafe', '#dee8e8', '#e7e5e4', '#eeeeee', '#fbe2ec', '#fecaca', '#ffd6d6', '#ffe4c4'];
const LITERALS = [
  ['text-violet-700', '#6D28D9', 'light', 'page'],
  ['dark:text-violet-400', '#A78BFA', 'dark', 'page'],
  ['text-neutral-500', '#737373', 'light', 'page'],
  ['dark:text-neutral-400', '#A3A3A3', 'dark', 'page'],
  ['text-neutral-700', '#404040', 'both', 'chip'],
  ['text-neutral-800', '#262626', 'both', 'chip'],
  ['text-neutral-900', '#171717', 'both', 'chip'],
  ['dark:text-neutral-950', '#0A0A0A', 'dark', 'warning'],
];

// ---------- file walking ----------
const allTsx = [];
function collect(dir) {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, name.name);
    if (name.isDirectory()) collect(p);
    else if (name.name.endsWith('.tsx')) allTsx.push(p);
  }
}
collect(src);
const rel = p => p.slice(src.length + 1).replace(/\\/g, '/');
const screenOf = p => SCREENS[rel(p)] ?? (SHARED.includes(rel(p)) ? 'Shared components' : null);
const screenFiles = allTsx.filter(p => screenOf(p));
const read = p => readFileSync(p, 'utf8').replace(/<VisualElement as=\{(\w+)\}/g, '<$1').replace(/<VisualElement as="(\w+)"/g, '<$1');

/** The opening tag starting at `start` (handles nested braces and quotes). */
function openingTag(text, start) {
  let depth = 0, quote = null;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) { if (ch === quote && text[i - 1] !== '\\') quote = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    else if (ch === '>' && depth === 0) return text.slice(start, i + 1);
  }
  return text.slice(start);
}
/** The inner content of the element whose opening tag ends at `openEnd`. */
function innerContent(text, openEnd, tag) {
  const a = text.indexOf(`</${tag}>`, openEnd);
  const b = text.indexOf('</VisualElement>', openEnd);
  const ends = [a, b].filter(x => x >= 0);
  if (!ends.length) return '';
  return text.slice(openEnd, Math.min(...ends));
}

// ---------- 1. contrast ----------
const contrast = [];
for (const mode of ['light', 'dark']) {
  const T = mode === 'light' ? light : dark;
  for (const [fg, bg, need, label] of PAIRS) {
    if (!T[fg] || !T[bg]) continue;
    const r = ratio(hslToRgb(T[fg]), hslToRgb(T[bg]));
    contrast.push({ mode, fg, bg, need, label, ratio: Number(r.toFixed(2)), pass: r >= need });
  }
  const chrome = T.chrome ?? [0, 0, 0];
  const white = [1, 1, 1];
  for (const [name, alpha] of [['white', 1], ['white/75', 0.75], ['white/60', 0.6], ['white/55', 0.55]]) {
    const fg = blend(white, alpha, hslToRgb(chrome));
    const r = ratio(fg, hslToRgb(chrome));
    contrast.push({ mode, fg: name, bg: 'chrome', need: 4.5, label: `chrome text (${name})`, ratio: Number(r.toFixed(2)), pass: r >= 4.5 });
  }
  for (const [cls, hex, applies, on] of LITERALS) {
    if (applies !== 'both' && applies !== mode) continue;
    const used = screenFiles.some(p => read(p).includes(cls));
    if (!used) continue;
    if (on === 'chip') {
      const worst = Math.min(...CHIP_COLORS.map(c => ratio(hexToRgb(hex), hexToRgb(c))));
      contrast.push({ mode, fg: cls, bg: 'shift chip', need: 4.5, label: `${cls} on shift chips (worst)`, ratio: Number(worst.toFixed(2)), pass: worst >= 4.5 });
    } else if (on === 'warning') {
      if (!T.warning) continue;
      const r = ratio(hexToRgb(hex), hslToRgb(T.warning));
      contrast.push({ mode, fg: cls, bg: 'warning', need: 4.5, label: `${cls} on warning fill`, ratio: Number(r.toFixed(2)), pass: r >= 4.5 });
    } else {
      for (const bg of ['background', 'card']) {
        if (!T[bg]) continue;
        const r = ratio(hexToRgb(hex), hslToRgb(T[bg]));
        contrast.push({ mode, fg: cls, bg, need: 4.5, label: `${cls} on ${bg}`, ratio: Number(r.toFixed(2)), pass: r >= 4.5 });
      }
    }
  }
}

// ---------- 2. touch targets ----------
const TOUCH = [];
const hPx = cls => {
  const m = cls.match(/\bh-(\d+(?:\.\d+)?)\b/);
  if (m) return Number(m[1]) * 4;
  const a = cls.match(/\bh-\[(\d+(?:\.\d+)?)px\]/);
  if (a) return Number(a[1]);
  return null;
};
const minHPx = cls => {
  const m = cls.match(/\bmin-h-(\d+(?:\.\d+)?)\b/);
  if (m) return Number(m[1]) * 4;
  const a = cls.match(/\bmin-h-\[(\d+(?:\.\d+)?)px\]/);
  if (a) return Number(a[1]);
  const r = cls.match(/\bmin-h-\[(\d+(?:\.\d+)?)rem\]/);
  if (r) return Number(r[1]) * 16;
  return null;
};
const pyPx = cls => {
  const m = cls.match(/\bpy-(\d+(?:\.\d+)?)\b/);
  return m ? Number(m[1]) * 4 : 0;
};
const textPx = cls => {
  const m = cls.match(/\btext-\[(\d+(?:\.\d+)?)px\]/);
  if (m) return Number(m[1]);
  if (/\btext-xs\b/.test(cls)) return 12;
  if (/\btext-sm\b/.test(cls)) return 14;
  if (/\btext-base\b/.test(cls)) return 16;
  if (/\btext-lg\b/.test(cls)) return 18;
  if (/\btext-xl\b/.test(cls)) return 20;
  return 14;
};
const INTERACTIVE = /<(button|Button|Link|a|Input|Select|Checkbox|Switch|Textarea|AlertDialogAction|AlertDialogCancel|DropdownMenuItem|TabsTrigger)\b/g;
for (const p of screenFiles) {
  const text = read(p);
  let m;
  INTERACTIVE.lastIndex = 0;
  while ((m = INTERACTIVE.exec(text))) {
    const tag = m[1];
    const open = openingTag(text, m.index);
    const cm = open.match(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{cn\(([^)]*)\))/);
    const cls = cm ? (cm[1] ?? cm[2] ?? cm[3] ?? '') : '';
    const h = hPx(cls);
    const minh = minHPx(cls);
    const py = pyPx(cls);
    const lineH = textPx(cls) * 1.35;
    const height = h ?? minh ?? (py ? py * 2 + lineH : null);
    if (height === null) continue;
    // the coarse-pointer rule raises h-6..h-10 on button/a/input to 44px
    const covered = ['button', 'Button', 'Link', 'a', 'Input', 'AlertDialogAction', 'AlertDialogCancel'].includes(tag);
    const effective = covered && h !== null && h >= 24 && h <= 40 ? 44 : height;
    if (effective < 44) {
      const line = text.slice(0, m.index).split('\n').length;
      TOUCH.push({
        screen: screenOf(p), file: rel(p), line, tag,
        height: Math.round(effective), className: cls.trim().slice(0, 120),
        snippet: text.slice(m.index, m.index + 120).replace(/\s+/g, ' '),
      });
    }
  }
}

// ---------- 3. accessibility ----------
const A11Y = [];
const add = (p, line, rule, detail, snippet) => A11Y.push({ screen: screenOf(p), file: rel(p), line, rule, detail, snippet: snippet?.trim().slice(0, 140) });

for (const p of screenFiles) {
  const text = read(p);
  const isScreen = rel(p).startsWith('routes/_app/');

  // icon-only buttons without an accessible name
  const iconNames = new Set();
  const imp = text.match(/import\s*\{([^}]+)\}\s*from\s*'lucide-react'/);
  if (imp) for (const n of imp[1].split(',')) iconNames.add(n.trim().split(/\s+as\s+/).pop());
  let m;
  const BTN = /<(button|Button)\b/g;
  while ((m = BTN.exec(text))) {
    const tag = m[1];
    const open = openingTag(text, m.index);
    const openEnd = m.index + open.length;
    const inner = innerContent(text, openEnd, tag);
    const hasLabel = /aria-label=|aria-labelledby=|title=/.test(open);
    const hasSrOnly = /sr-only/.test(inner);
    // strip lucide icon tags only; any other component or text counts as a name
    let stripped = inner;
    for (const name of iconNames) {
      stripped = stripped.replace(new RegExp(`<${name}\\b[^>]*/>`, 'g'), '').replace(new RegExp(`<${name}\\b[\\s\\S]*?</${name}>`, 'g'), '');
    }
    stripped = stripped.replace(/<[^>]+>|<\/[^>]+>/g, '').replace(/\s+/g, '');
    const hasText = stripped.length > 0 || /<[A-Z]/.test(inner.replace(new RegExp(`<(${[...iconNames].join('|')})\\b[^>]*/>`, 'g'), ''));
    if (!hasLabel && !hasText && !hasSrOnly) {
      const line = text.slice(0, m.index).split('\n').length;
      add(p, line, 'icon-only control has no accessible name', 'button with only an icon and no aria-label', text.slice(m.index, m.index + 120));
    }
  }

  // inputs without a label: id referenced by a Label htmlFor, or aria-label
  const INPUT = /<(Input|Textarea)\b/g;
  while ((m = INPUT.exec(text))) {
    const open = openingTag(text, m.index);
    const idm = open.match(/\bid="([^"]+)"/);
    const id = idm?.[1];
    const labelled = /aria-label=/.test(open) || (id && new RegExp(`htmlFor="${id}"`).test(text));
    // a wrapping <label> ... </label> also names the control
    const before = text.slice(0, m.index);
    const wrapped = before.lastIndexOf('<label') > before.lastIndexOf('</label>');
    // <F label="..."> clones its aria-label onto the child (setup-parts.tsx)
    const inF = before.lastIndexOf('<F ') > before.lastIndexOf('</F>');
    if (!labelled && !wrapped && !inF) {
      const line = text.slice(0, m.index).split('\n').length;
      add(p, line, 'input has no programmatic label', `no <Label htmlFor> or aria-label for ${id ? `id="${id}"` : 'this input'}`, text.slice(m.index, m.index + 120));
    }
  }
  // Select: the accessible name lives on its SelectTrigger (the focusable button)
  const SEL = /<Select\b/g;
  while ((m = SEL.exec(text))) {
    const rest = text.slice(m.index, m.index + 600);
    const tr = rest.match(/<SelectTrigger\b/);
    if (!tr) continue;
    const trigStart = m.index + tr.index;
    const open = openingTag(text, trigStart);
    if (!/aria-label=|aria-labelledby=/.test(open)) {
      const line = text.slice(0, trigStart).split('\n').length;
      add(p, line, 'select has no programmatic label', 'SelectTrigger has no aria-label', open.slice(0, 120));
    }
  }

  // images without alt
  const IMG = /<img\b/g;
  while ((m = IMG.exec(text))) {
    const open = openingTag(text, m.index);
    if (!/alt=/.test(open)) {
      const line = text.slice(0, m.index).split('\n').length;
      add(p, line, 'image without alt', 'img has no alt attribute', open.slice(0, 120));
    }
  }

  if (isScreen) {
    const heads = [...text.matchAll(/<h([1-6])\b/g)].map(x => Number(x[1]));
    // PageHeader renders the screen's h1 (bits.tsx), so a file using it has an h1
    const hasH1 = heads.includes(1) || /<PageHeader\b/.test(text);
    if (heads.length && !hasH1) add(p, 1, 'no h1 on the screen', 'headings start at h' + heads[0], '');
    let prev = 0;
    for (const h of heads) {
      if (prev && h > prev + 1) add(p, 1, 'heading level skipped', `h${prev} → h${h}`, '');
      prev = h;
    }
    if (!/title:/.test(text) && !p.endsWith('appraisals.tsx')) add(p, 1, 'no document title', 'route head() sets no title', '');
  }
}

// ---------- report ----------
const out = {
  generatedAt: new Date().toISOString(),
  screens: [...new Set(screenFiles.map(screenOf))],
  contrast: { failures: contrast.filter(c => !c.pass), total: contrast.length },
  touch: TOUCH,
  a11y: A11Y,
};
if (json) {
  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
}

const byScreen = (items) => {
  const m = new Map();
  for (const it of items) {
    const k = it.screen ?? 'Shared components';
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(it);
  }
  return m;
};

console.log('DESIGN AUDIT — contrast / touch targets / accessibility');
console.log(`Screens: ${out.screens.length} · contrast pairs: ${out.contrast.total} · contrast failures: ${out.contrast.failures.length} · touch-target issues: ${out.touch.length} · a11y issues: ${out.a11y.length}`);
console.log('\n== CONTRAST FAILURES ==');
for (const c of out.contrast.failures) console.log(`  [${c.mode}] ${c.label}: ${c.ratio}:1 (needs ${c.need}:1)`);
console.log('\n== TOUCH TARGETS < 44px (phone) ==');
for (const [screen, items] of byScreen(out.touch)) {
  console.log(`  ${screen}`);
  for (const t of items) console.log(`    ${t.file}:${t.line} <${t.tag}> ${t.height}px — ${t.className}`);
}
console.log('\n== ACCESSIBILITY ==');
for (const [screen, items] of byScreen(out.a11y)) {
  console.log(`  ${screen}`);
  for (const a of items) console.log(`    ${a.file}:${a.line} ${a.rule} — ${a.detail}`);
}
