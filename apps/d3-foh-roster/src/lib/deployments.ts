import { STATIONS, parseSectionsToday, resolveHolder, type StationName } from './stations';

export type Holder = { station: StationName; staffId: string; note?: string };
export type ResolvedLine = { station: StationName; note: string; matched: { staffId: string; name: string }[]; offDuty: { staffId: string; name: string }[]; unresolved: string[] };
export type PastePlan = { lines: ResolvedLine[]; rows: Holder[]; announcements: string[]; unknown: string[]; unresolved: string[] };

/**
 * Turns a parsed message into rows that can be saved. A name resolves to one person or to nobody; a person who
 * is not rostered that day is still saved, but reported separately so the manager sees it before they walk in.
 */
export function planFromPaste(
  parsed: ReturnType<typeof parseSectionsToday>,
  people: { id: string; name: string }[],
  onDuty: (staffId: string) => boolean,
): PastePlan {
  const rows: Holder[] = [];
  const unresolved: string[] = [];
  const lines = parsed.sections.map(section => {
    const matched: { staffId: string; name: string }[] = [];
    const offDuty: { staffId: string; name: string }[] = [];
    const missing: string[] = [];
    for (const written of section.holders) {
      const staffId = resolveHolder(written, people);
      if (!staffId) { missing.push(written); continue; }
      const person = people.find(p => p.id === staffId);
      const entry = { staffId, name: person?.name ?? written };
      (onDuty(staffId) ? matched : offDuty).push(entry);
      rows.push({ station: section.station, staffId, note: section.note });
    }
    unresolved.push(...missing);
    return { station: section.station, note: section.note, matched, offDuty, unresolved: missing };
  });
  return { lines, rows, announcements: parsed.announcements, unknown: parsed.unknown, unresolved };
}

/** The order stations are shown in: the venue order, never alphabetical, so the board matches the floor. */
export function byStation<T extends { station: string }>(rows: T[]): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const station of STATIONS) out[station] = rows.filter(r => r.station === station);
  return out;
}

/** One holder added or removed, without touching the rest of the day. */
export function withHolder(rows: Holder[], station: StationName, staffId: string): Holder[] {
  if (rows.some(r => r.station === station && r.staffId === staffId)) return rows;
  return [...rows, { station, staffId }];
}

export function withoutHolder(rows: Holder[], station: StationName, staffId: string): Holder[] {
  return rows.filter(r => !(r.station === station && r.staffId === staffId));
}

export type MessageRow = { station: StationName; staffName: string };

/**
 * The board written back out as the message managers actually send: one section per line, in venue order, the
 * heading in bold markers so it pastes into WhatsApp intact. Empty stations are included by default — a section
 * with no name on it is information, not noise — and can be dropped for a cleaner post.
 */
export function sectionsMessage(rows: MessageRow[], dateLabel: string, opts?: { includeEmpty?: boolean }): string {
  const includeEmpty = opts?.includeEmpty ?? true;
  const lines = ['*SECTIONS TODAY*', dateLabel, ''];
  for (const station of STATIONS) {
    const names = rows.filter(r => r.station === station).map(r => r.staffName.trim()).filter(Boolean);
    if (names.length === 0 && !includeEmpty) continue;
    lines.push(station + ': ' + names.join(' '));
  }
  return lines.join(String.fromCharCode(10)).trimEnd();
}
