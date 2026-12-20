/**
 * The evidence panel on a review: what the roster can actually say about a period, and nothing more.
 *
 * Every field here is either a number traced back to a stored row, or explicitly absent - there is no
 * default, no sample, and no estimate. The one rule that matters: protected absence (maternity, parental,
 * bereavement) is shown as context and never counted as something to judge.
 */
export const PROTECTED_KINDS = ['Maternity', 'Parental', 'Bereavement'];

export type EvidenceEntry = { date: string; hours: number };
export type EvidenceEpisode = { fromDate: string; toDate: string; episodeKey: string };

export type EvidenceInput = {
  periodFrom: string;
  periodTo: string;
  entries: EvidenceEntry[];
  episodes: EvidenceEpisode[];
  absence: { kind: string; from: string; to: string };
  certExpiryDate: string;
  skills: string[];
  today: string;
  goals: { status: string }[];
  stations?: { station: string; level: string }[];
  notes?: { kind: string; minutes: number | null }[];
  swaps?: { given: number; taken: number };
};

export type Evidence = {
  rosteredDays: number;
  workedDays: number;
  hours: number;
  sickSpells: number;
  sickDays: number;
  protectedKind: string;
  protectedDays: number;
  certExpiryDate: string;
  certDaysLeft: number | null;
  skills: string[];
  goalsMet: number;
  goalsTotal: number;
  stationsSignedOff: number;
  stationsTotal: number;
  lateArrivals: number;
  lateMinutes: number;
  noShows: number;
  praise: number;
  complaints: number;
  extraMile: number;
  swapsGiven: number;
  swapsTaken: number;
};

const DAY = 86_400_000;
const at = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

/** Whole days of overlap between two inclusive ranges; 0 when they do not touch. */
export function overlapDays(aFrom: string, aTo: string, bFrom: string, bTo: string): number {
  const start = Math.max(at(aFrom), at(bFrom));
  const end = Math.min(at(aTo), at(bTo));
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return Math.round((end - start) / DAY) + 1;
}

export function buildEvidence(input: EvidenceInput): Evidence {
  // Working days only: a code with zero hours (off, PH not worked, holiday) is rostered but not worked.
  const worked = input.entries.filter(e => e.hours > 0);
  const uniqueDays = new Set(worked.map(e => e.date));

  const inPeriod = input.episodes.filter(e => overlapDays(e.fromDate, e.toDate, input.periodFrom, input.periodTo) > 0);
  const spells = new Set(inPeriod.map(e => e.episodeKey || `${e.fromDate}~${e.toDate}`));
  const sickDays = inPeriod.reduce((sum, e) => sum + overlapDays(e.fromDate, e.toDate, input.periodFrom, input.periodTo), 0);

  const kind = input.absence.kind;
  const protectedKind = PROTECTED_KINDS.includes(kind) ? kind : '';
  const protectedDays =
    protectedKind && input.absence.from && input.absence.to
      ? overlapDays(input.absence.from, input.absence.to, input.periodFrom, input.periodTo)
      : 0;

  const certDaysLeft =
    input.certExpiryDate && Number.isFinite(at(input.certExpiryDate))
      ? Math.round((at(input.certExpiryDate) - at(input.today)) / DAY)
      : null;

  const countable = input.goals.filter(g => g.status !== 'Dropped');
  const stations = input.stations ?? [];
  const notes = input.notes ?? [];
  const count = (kind: string) => notes.filter(n => n.kind === kind).length;

  return {
    rosteredDays: input.entries.length,
    workedDays: uniqueDays.size,
    hours: Math.round(worked.reduce((sum, e) => sum + e.hours, 0) * 10) / 10,
    sickSpells: spells.size,
    sickDays,
    protectedKind,
    protectedDays,
    certExpiryDate: input.certExpiryDate,
    certDaysLeft,
    skills: [...input.skills],
    goalsMet: countable.filter(g => g.status === 'Done').length,
    goalsTotal: countable.length,
    stationsSignedOff: new Set(
      stations.filter(s => s.level === 'Signed off' || s.level === 'Can train others').map(s => s.station),
    ).size,
    stationsTotal: new Set(stations.map(s => s.station)).size,
    lateArrivals: count('Late arrival'),
    lateMinutes: notes.filter(n => n.kind === 'Late arrival').reduce((sum, n) => sum + (n.minutes ?? 0), 0),
    noShows: count('No-show'),
    praise: count('Praise'),
    complaints: count('Complaint'),
    extraMile: count('Extra mile'),
    swapsGiven: input.swaps?.given ?? 0,
    swapsTaken: input.swaps?.taken ?? 0,
  };
}
