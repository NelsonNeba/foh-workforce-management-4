/**
 * One shape per rule break, shared by the master schedule, the daily board and the picker.
 *
 * Colour alone is not a signal a colour-blind manager, or someone on a tablet where `title` never
 * appears, can read — so every rule break gets a distinct glyph as well as its tone. The picker used
 * to show a plain red dot for all of them, which meant "something is wrong" and nothing more.
 */
export type FlagKind = 'missing' | 'shortRest' | 'overCap' | 'longRun' | 'coverage';

export type FlagGlyph = { kind: FlagKind; char: string; tone: string; label: string };

const GLYPHS: Record<FlagKind, FlagGlyph> = {
  missing: { kind: 'missing', char: '?', tone: 'text-warning', label: 'unassigned' },
  shortRest: { kind: 'shortRest', char: '!', tone: 'text-danger', label: 'short rest' },
  overCap: { kind: 'overCap', char: '▲', tone: 'text-danger', label: 'over weekly cap' },
  longRun: { kind: 'longRun', char: '→', tone: 'text-violet-700', label: 'long run' },
  // The only rule break the legend does not name yet: a day left with too few managers on it.
  coverage: { kind: 'coverage', char: '⚑', tone: 'text-warning', label: 'too few managers' },
};

/** Most structural first, so two marks on one chip always read the same way round. */
export const FLAG_ORDER: FlagKind[] = ['missing', 'shortRest', 'overCap', 'longRun', 'coverage'];

export function flagGlyph(flags: Partial<Record<FlagKind, boolean>>): FlagGlyph | null {
  const kind = FLAG_ORDER.find(k => flags[k]);
  return kind ? GLYPHS[kind] : null;
}

/**
 * The picker's preview comes back as sentences ("6h rest before", "6-day run", "week 6/5 days",
 * "leaves too few managers"), so map each to the shape the grid would show. Anything unrecognised is
 * dropped rather than guessed — a wrong glyph is worse than no glyph.
 */
export function previewGlyphs(notes: string[], limit = 2): FlagGlyph[] {
  const kinds = new Set<FlagKind>();
  for (const note of notes) {
    if (note.includes('rest before') || note.includes('rest after')) kinds.add('shortRest');
    else if (note.startsWith('week ') && note.endsWith(' days')) kinds.add('overCap');
    else if (note.endsWith('-day run')) kinds.add('longRun');
    else if (note.includes('too few managers')) kinds.add('coverage');
  }
  return FLAG_ORDER.filter(k => kinds.has(k))
    .map(k => GLYPHS[k])
    .slice(0, limit);
}
