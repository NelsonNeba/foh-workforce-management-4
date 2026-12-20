/**
 * The criteria framework: twenty-one anchored criteria, grouped into the six categories from the 7shifts template
 * (Work Ethic, Integrity, Overall Skills, Service/Hospitality, Dependability, Teamwork) plus a seventh, Capacity.
 * The anchors come from the Restaurant Association form - a manager picks the description that fits, and the pick
 * is the answer.
 *
 * The overall band is derived from those answers: score each level 5 down to 1, average the rated criteria, and
 * read the band off the average. Nothing is invented - the band is arithmetic on the manager's own choices.
 *
 * The form's Health section is not carried over as written: a medical judgement has no place in a review record.
 * The capacity question it asked survives, reworded as 'Fitness for the post', in a seventh category that exists
 * only as data ('Capacity'), so the form still asks it without recording health. Delete that row and the form is
 * twenty criteria again, with no code change.
 */
export const CRITERIA_LEVELS = ['Exceptional', 'Strong', 'Meets', 'Below', 'Poor'] as const;
export const CRITERIA_SECTIONS = ['Job performance', 'Personal characteristics', 'Capacity'] as const;

export const CRITERIA_CATEGORIES = [
  'Work Ethic',
  'Integrity',
  'Overall Skills',
  'Service / Hospitality',
  'Dependability',
  'Teamwork',
] as const;

/** What each category means, from the 7shifts template - shown above its criteria. */
export const CATEGORY_DEFINITIONS: Record<string, string> = {
  'Work Ethic': 'Exhibits high standards. Initiates their job responsibilities, never waits to be asked.',
  Integrity: 'Honest, transparent and candid with others, and does what is right without exception.',
  'Overall Skills': 'Demonstrates the knowledge and skills for the position, and actively seeks to improve them.',
  'Service / Hospitality': 'Dedicated to customer service; takes prompt action to resolve issues.',
  Dependability: 'Availability, attendance, punctuality, and adherence to standards.',
  Teamwork: 'Gets along with the team and contributes to an energised, safe and healthy workplace.',
};

/** Score of each level, used only to turn the answers into an overall band. */
export const LEVEL_SCORE: Record<string, number> = {
  Exceptional: 5,
  Strong: 4,
  Meets: 3,
  Below: 2,
  Poor: 1,
};

export type CriteriaLevel = (typeof CRITERIA_LEVELS)[number];

export type CriterionRow = {
  id: string;
  criterion: string;
  section: string;
  category: string;
  order: number;
  managerOnly: boolean;
  anchors: string[];
};

export type RatingRow = {
  id: string;
  appraisalId: string;
  staffId: string;
  criterionId: string;
  level: string;
  comment: string;
};

export function parseAnchors(text: string): string[] {
  return text
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
}

/**
 * Which levels a criterion can be rated at. Five anchors map one-to-one onto the five levels. A two-anchor
 * criterion is a pass/fail (grooming): meets the standard or does not. Three or four anchors are spaced evenly
 * across the scale, so the middle answer is the middle level rather than the second one.
 */
export function levelsFor(anchors: string[]): string[] {
  if (anchors.length >= CRITERIA_LEVELS.length) return [...CRITERIA_LEVELS];
  if (anchors.length === 2) return ['Meets', 'Below'];
  const last = CRITERIA_LEVELS.length - 1;
  return anchors.map((_, i) => CRITERIA_LEVELS[Math.round((i * last) / (anchors.length - 1))]) as unknown as string[];
}

/** The description shown as the answer for a level - this is the option text on screen. */
export function anchorFor(criterion: { anchors: string[] }, level: string): string {
  const levels = levelsFor(criterion.anchors);
  const index = levels.indexOf(level);
  return index >= 0 ? (criterion.anchors[index] ?? '') : '';
}

/** Delegating and Developing others only apply to someone with a team. */
export function visibleCriteria<T extends { managerOnly: boolean }>(criteria: T[], isManager: boolean): T[] {
  return criteria.filter(c => isManager || !c.managerOnly);
}

/** Grouped in the six categories, each sorted by the form's order. */
export function groupCriteria<T extends { category: string; order: number }>(
  criteria: T[],
): { category: string; items: T[] }[] {
  const known = CRITERIA_CATEGORIES.filter(category => criteria.some(c => c.category === category));
  const extra = [...new Set(criteria.map(c => c.category))].filter(c => !CRITERIA_CATEGORIES.includes(c as never));
  return [...known, ...extra].map(category => ({
    category,
    items: criteria.filter(c => c.category === category).sort((a, b) => a.order - b.order),
  }));
}

/**
 * The overall performance, read off the answers. Average of the rated criteria on the 5-to-1 scale:
 * Excellent 4.5 and above, Good 3.5, Adequate 2.5, Unsatisfactory below. A band needs most criteria rated -
 * four ratings and 60% coverage - or it is not a summary of anything.
 */
export function overallPerformance(
  ratings: { criterionId: string; level: string }[],
  criteria: { id: string }[],
): { band: string; average: number; rated: number; of: number; complete: boolean } {
  const known = new Set(criteria.map(c => c.id));
  const scores = ratings.filter(r => known.has(r.criterionId) && r.level in LEVEL_SCORE).map(r => LEVEL_SCORE[r.level]);
  const of = criteria.length;
  const rated = scores.length;
  if (!rated) return { band: '', average: 0, rated: 0, of, complete: false };
  const average = Math.round((scores.reduce((a, b) => a + b, 0) / rated) * 100) / 100;
  const complete = rated >= 4 && rated / Math.max(of, 1) >= 0.6;
  if (!complete) return { band: '', average, rated, of, complete: false };
  const band = average >= 4.5 ? 'Excellent' : average >= 3.5 ? 'Good' : average >= 2.5 ? 'Adequate' : 'Unsatisfactory';
  return { band, average, rated, of, complete: true };
}

/** A count of what has been rated, for the progress line. */
export function ratingSummary(ratings: { level: string }[], criteriaCount: number) {
  const counts = Object.fromEntries(CRITERIA_LEVELS.map(level => [level, 0])) as Record<CriteriaLevel, number>;
  for (const rating of ratings) {
    if (rating.level in counts) counts[rating.level as CriteriaLevel] += 1;
  }
  return { counts, rated: ratings.length, of: criteriaCount };
}
