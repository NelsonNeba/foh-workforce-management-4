import { absenceOn, addDays, dow, mondayOf, Rota, toDate, weeksTouching } from './rota';
import type { RosterData } from './types';

export type Opts = {
  mode: 'week' | 'month';
  weekStart: string;
  rotation: 1 | 2;
  patternStart: string;
  enforce: boolean;
};

export type DraftCell = { code: string; swapped: boolean; edited?: boolean };

/** A department's required skill: a Coffee cell needs a barista, a Bar cell a bartender. */
export const DEPT_REQUIRED_SKILL: Record<string, string> = {
  Coffee: 'Specialty Coffee / Barista',
  Bar: 'Cocktail / Bar',
};

/**
 * Generate the draft, then apply the manager's manual edits *before* the checks run, so the four
 * counters and the on-duty row describe the draft that is about to be published rather than the
 * one the generator first produced.
 */
export function buildDraft(data: RosterData, days: string[], o: Opts, overrides: Map<string, string> = new Map()) {
  const sim = new Rota(data);
  const cells = new Map<string, DraftCell>();
  let swapped = 0;
  let kept = 0;
  const withPattern = sim.staff.filter(s => s.patternA.some(Boolean));

  // A week with anything already on it is not this generator's to touch. It fills gaps in empty
  // weeks and leaves a scheduled week exactly as the manager left it.
  const weekDays = (w: string) => Array.from({ length: 7 }, (_, i) => addDays(w, i));
  const scopeWeeks = weeksTouching(days);
  const rosteredWeeks = scopeWeeks.filter(w => weekDays(w).some(d => sim.staff.some(s => Boolean(sim.get(s.id, d)))));
  const rostered = new Set(rosteredWeeks);

  for (const d of days) {
    if (rostered.has(mondayOf(d))) continue;
    const weeks = Math.round((toDate(mondayOf(d)).getTime() - toDate(mondayOf(o.patternStart)).getTime()) / (7 * 86400000));
    const useB = o.rotation === 2 && Math.abs(weeks) % 2 === 1;
    for (const s of withPattern) {
      // Second line of defence: a cell that already holds a shift is reported, never replaced. The week
      // rule above normally makes this unreachable, but a caller passing a narrower day list must still
      // not be able to overwrite a published shift.
      const existing = sim.get(s.id, d);
      if (existing) {
        kept++;
        continue;
      }
      // A block on the staff record outranks the pattern: someone on maternity leave is not available
      // to be drafted, whether or not a cell was painted there before.
      const away = absenceOn(s, d);
      if (away) {
        cells.set(`${s.id}|${d}`, { code: away, swapped: false });
        continue;
      }
      const pat = useB && s.patternB.some(Boolean) ? s.patternB : s.patternA;
      let code = pat[(dow(d) + 6) % 7] || 'Off';
      let sw = false;
      if (o.enforce && sim.isWork(code) && sim.runLength(s.id, addDays(d, -1)) + 1 > sim.settings.maxConsecutiveDays) {
        code = 'Off';
        sw = true;
        swapped++;
      }
      sim.set(s.id, d, code);
      cells.set(`${s.id}|${d}`, { code, swapped: sw });
    }
  }

  // What the generator produced, so a manual change that matches it is not counted as an edit.
  const generated = new Map([...cells].map(([k, v]) => [k, v.code]));

  for (const [key, code] of overrides) {
    const [staffId, date] = key.split('|');
    if (!cells.has(key)) continue;
    const employee = withPattern.find(s => s.id === staffId);
    if (!employee || absenceOn(employee, date)) continue;
    // Choosing the code the generator already produced is not an edit; the page's counter relies on
    // this, so the rule lives here rather than in the view.
    if (generated.get(key) === code) continue;
    sim.set(staffId, date, code);
    cells.set(key, { code, swapped: false, edited: true });
  }

  // Skill gaps: a drafted working cell whose person lacks the department's required skill.
  const skillGaps: string[] = [];
  for (const [key, cell] of cells) {
    if (!cell.code || sim.kind(cell.code) !== 'Working') continue;
    const person = withPattern.find(x => x.id === key.split('|')[0]);
    const required = person ? DEPT_REQUIRED_SKILL[person.department] : '';
    if (person && required && !person.skills.includes(required)) skillGaps.push(key);
  }

  const attention = days.filter(d => {
    const st = sim.day(d);
    return st.tooFewManagers || st.belowTarget;
  });
  let shortRests = 0;
  for (const s of withPattern)
    for (const d of days) {
      const r = sim.isWork(sim.get(s.id, d)) ? sim.restGap(s.id, d) : null;
      if (r !== null && r < sim.settings.minRestHours) shortRests++;
    }
  let overCap = 0;
  for (const w of weeksTouching(days)) for (const s of withPattern) if (sim.weekTotal(s.id, w) > s.weeklyCapDays) overCap++;
  const noPattern = sim.staff.filter(s => !s.patternA.some(Boolean));

  const unavailable = sim.staff
    .filter(s => s.absenceKind && s.absenceFrom)
    .map(s => ({
      id: s.id,
      name: s.name,
      kind: s.absenceKind,
      from: s.absenceFrom,
      to: s.absenceTo || s.absenceFrom,
      days: days.filter(d => absenceOn(s, d)).length,
    }))
    .filter(x => x.days > 0);

  return {
    sim,
    cells,
    generated,
    swapped,
    kept,
    scopeWeeks,
    rosteredWeeks,
    attention,
    shortRests,
    overCap,
    skillGaps,
    noPattern,
    withPattern,
    unavailable,
  };
}

export type Issue = { kind: 'Coverage' | 'Rest' | 'Cap' | 'Skills'; date: string; staffId?: string; reason: string };
export function draftIssues(d: ReturnType<typeof buildDraft>, days: string[]) {
  const result: Issue[] = [];
  const { sim } = d;
  for (const date of d.attention) {
    const st = sim.day(date);
    result.push({
      kind: 'Coverage',
      date,
      reason: `${st.onDuty}/${st.target} on duty · ${st.tooFewManagers ? 'Manager cover missing' : 'Below target'}`,
    });
  }
  for (const s of d.withPattern) {
    const staffId = s.id;
    for (const date of days) {
      const rest = sim.isWork(sim.get(staffId, date)) ? sim.restGap(staffId, date) : null;
      if (rest !== null && rest < sim.settings.minRestHours)
        result.push({
          kind: 'Rest',
          date,
          staffId,
          reason: `${s.name} · ${sim.get(staffId, addDays(date, -1))} → ${sim.get(staffId, date)} · ${rest.toFixed(1)}h rest / ${sim.settings.minRestHours}h required`,
        });
    }
    for (const w of d.scopeWeeks) {
      const n = sim.weekTotal(staffId, w);
      if (n > s.weeklyCapDays)
        result.push({
          kind: 'Cap',
          date: w < days[0] ? days[0] : w,
          staffId,
          reason: `${s.name} · ${n} days / ${s.weeklyCapDays} allowed · week of ${w}`,
        });
    }
  }
  for (const k of d.skillGaps) {
    const [staffId, date] = k.split('|');
    const s = d.withPattern.find(x => x.id === staffId);
    if (s)
      result.push({ kind: 'Skills', staffId, date, reason: `${s.name} · missing ${DEPT_REQUIRED_SKILL[s.department]}` });
  }
  return result.sort((a, b) => a.date.localeCompare(b.date));
}
