/**
 * The stations a shift can be deployed to, and the one place that list is written down.
 *
 * Paste a "SECTIONS TODAY" message and this reads it: the section heading first, then the people after it,
 * then whatever prose was glued to them. It never invents a person — a name it cannot resolve is reported empty
 * so a manager picks somebody who is actually on duty.
 */
export const STATIONS = [
  'COUNTER',
  'OUTSIDE',
  'OLD 1LIFE',
  'NEW 1LIFE',
  'MEZZANINE',
  'PASS',
  'ALCOHOL BAR',
  'COFFEE BAR',
  'RUNNERS',
  'DELIVERY',
] as const;

export type StationName = (typeof STATIONS)[number];

/** How people actually type the headings: "MEZZ", "old 1 life", "coffee". */
const ALIASES: Record<string, StationName> = {
  MEZZ: 'MEZZANINE',
  MEZZANIN: 'MEZZANINE',
  ALCOHOL: 'ALCOHOL BAR',
  COFFEE: 'COFFEE BAR',
  RUNNER: 'RUNNERS',
  COUNTERS: 'COUNTER',
};

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const NORMALISED = STATIONS.map(name => ({ name, key: squash(name) }));
const ALIAS_KEYS = Object.entries(ALIASES).map(([key, name]) => ({ name, key: squash(key) }));

/** The station a heading names, or null when it is not one of ours. */
export function stationOf(label: string): StationName | null {
  const key = squash(label);
  if (!key) return null;
  const exact = NORMALISED.find(s => s.key === key);
  if (exact) return exact.name;
  const alias = ALIAS_KEYS.find(a => a.key === key);
  if (alias) return alias.name;
  // "MEZZ" for MEZZANINE, "1LIFE" for either 1LIFE: only when exactly one station answers.
  if (key.length < 4) return null;
  const prefixed = NORMALISED.filter(s => s.key.startsWith(key));
  if (prefixed.length === 1) return prefixed[0].name;
  return null;
}


const STOP_WORDS = new Set(['pls', 'please', 'kindly', 'do', 'help', 'you', 'needs', 'will', 'and', 'to', 'thanks']);
const isLetter = (ch: string) => (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z');
const isUpper = (ch: string) => ch >= 'A' && ch <= 'Z';

/**
 * Reads the people out of a section tail. A handle is @ plus at most two words: the second joins only when
 * capitalised (@Maya Haddad) or when it is the placeholder word user (@Unknown user). That is what stops a
 * greedy match from swallowing "pls you guys should help run the drinks" as a person.
 */
function readHolders(rest: string) {
  const holders: string[] = [];
  let leftover = '';
  let i = 0;
  while (i < rest.length) {
    if (rest[i] !== '@') {
      leftover += rest[i];
      i++;
      continue;
    }
    i++;
    const words: string[] = [];
    while (words.length < 2 && i < rest.length) {
      let j = i;
      while (j < rest.length && isLetter(rest[j] ?? '')) j++;
      const word = rest.slice(i, j);
      if (!word || STOP_WORDS.has(word.toLowerCase())) break;
      if (words.length > 0 && !isUpper(word[0] ?? '') && word.toLowerCase() !== 'user') break;
      words.push(word);
      i = j;
      while (i < rest.length && rest[i] === ' ') i++;
      if (i < rest.length && rest[i] === '@') break;
    }
    if (words.length > 0) holders.push(words.join(' '));
    else leftover += '@';
  }
  return { holders, leftover: leftover.trim() };
}
const BARE_NAME = /^[A-Z][A-Za-z.-]*$/;

export type SectionLine = { station: StationName; holders: string[]; note: string };
export type ParsedSections = { sections: SectionLine[]; unknown: string[]; announcements: string[] };

/** The person a written name can only mean: full name, then first name, then a unique prefix. */
export function resolveHolder(name: string, people: { id: string; name: string }[]): string | null {
  const want = squash(name);
  if (!want) return null;
  const full = people.filter(p => squash(p.name) === want);
  if (full.length === 1) return full[0].id;
  const first = people.filter(p => squash(p.name.split(' ')[0] ?? '') === want);
  if (first.length === 1) return first[0].id;
  const prefix = people.filter(p => squash(p.name).startsWith(want));
  return prefix.length === 1 ? prefix[0].id : null;
}

/** Reads a pasted SECTIONS TODAY message. Never throws: anything unrecognised is reported back. */
export function parseSectionsToday(text: string): ParsedSections {
  const sections: SectionLine[] = [];
  const unknown: string[] = [];
  const announcements: string[] = [];

  // A newline, spelled without an escape so this file needs no tricky quoting.
  const NEWLINE = String.fromCharCode(10);
  const lines = text
    .replace(/[*_~]/g, '')
    .split(NEWLINE)
    .map((l: string) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    if (line.toUpperCase().startsWith('SECTION')) continue;

    // A heading is the leading run of station characters, closed by a colon or by the @ of its first
    // person. Reading it by character beats a regex: ALCOHOL BAR cannot lose half its name to ALCOHOL, and
    // a section with no colon at all still parses.
    let end = 0;
    while (end < line.length && isHeadChar(line[end] ?? '')) end++;
    const heading = line.slice(0, end).trim();
    const station = heading ? stationOf(heading) : null;

    if (!station) {
      // All caps and short is a section we do not know; anything else is a sentence for the floor.
      const looksLikeHeading = heading.length >= 3 && heading === heading.toUpperCase();
      if (looksLikeHeading) unknown.push(line);
      else announcements.push(line);
      continue;
    }

    const closed = end < line.length && line[end] === ':';
    const rest = line.slice(closed ? end + 1 : end).trim();
    const { holders, leftover } = readHolders(rest);

    // Leading capitalised words after the handles are people who typed a name without an @; from the
    // first lowercase word on it is a sentence, not a name.
    const words = leftover.split(' ').filter(Boolean);
    while (words.length > 0 && BARE_NAME.test(words[0] ?? '')) holders.push(words.shift() as string);

    sections.push({ station, holders, note: words.join(' ') });
  }

  return { sections, unknown, announcements };
}

/** The characters a station heading is made of, as a plain test so no regex has to own it. */
function isHeadChar(ch: string) {
  return (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ' &/-'.includes(ch);
}
