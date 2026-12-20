/**
 * The 30/60/90-day check-in, taken from the 7shifts staff check-in template: six rated categories, five
 * agreement statements and six open questions, with the employee and the supervisor answering separately.
 *
 * The dual rating is the whole point of this instrument - two people score the same six categories, and the gap
 * between them is the conversation. Nothing here averages the two into a single number.
 */
export const CHECK_IN_SCALE = [
  { value: 5, label: 'Outstanding' },
  { value: 4, label: 'Surpasses' },
  { value: 3, label: 'Meets' },
  { value: 2, label: 'Needs improvement' },
  { value: 1, label: 'Significantly below' },
] as const;

export const CHECK_IN_SECTIONS = ['Category rating', 'Statement', 'Question'] as const;
export type CheckInSection = (typeof CHECK_IN_SECTIONS)[number];

export type PromptRow = {
  id: string;
  prompt: string;
  section: string;
  order: number;
  definition: string;
};

export type AnswerRow = {
  id: string;
  appraisalId: string;
  staffId: string;
  promptId: string;
  employeeRating: number | null;
  supervisorRating: number | null;
  employeeComment: string;
  supervisorComment: string;
};

export function ratingLabel(value: number | null | undefined): string {
  if (!value) return '';
  return CHECK_IN_SCALE.find(s => s.value === value)?.label ?? '';
}

/** Categories first, then statements, then questions - the template's order. */
export function groupPrompts<T extends { section: string; order: number }>(prompts: T[]): { section: string; items: T[] }[] {
  return CHECK_IN_SECTIONS.map(section => ({
    section,
    items: prompts.filter(p => p.section === section).sort((a, b) => a.order - b.order),
  })).filter(group => group.items.length > 0);
}

/**
 * Whether a side may still write. The employee's answers are theirs until they send the check-in; the
 * supervisor can always add theirs.
 */
export function canEditSide(status: string, side: 'employee' | 'supervisor'): boolean {
  if (side === 'supervisor') return true;
  return status === 'Self review' || status === 'Not started';
}

/** A rating or a comment counts as answered; blank is blank. */
export function isAnswered(answer: AnswerRow | undefined, side: 'employee' | 'supervisor', section: string): boolean {
  if (!answer) return false;
  if (section === 'Question') {
    return Boolean((side === 'employee' ? answer.employeeComment : answer.supervisorComment).trim());
  }
  return Boolean(side === 'employee' ? answer.employeeRating : answer.supervisorRating);
}

export function answerProgress(
  answers: AnswerRow[],
  prompts: PromptRow[],
  side: 'employee' | 'supervisor',
): { answered: number; of: number } {
  const byPrompt = new Map(answers.map(a => [a.promptId, a]));
  const answered = prompts.filter(p => isAnswered(byPrompt.get(p.id), side, p.section)).length;
  return { answered, of: prompts.length };
}

/**
 * Applies only the fields the caller sent, so one side's save never wipes the other side's answer on the same row.
 */
export function mergeAnswer(
  existing: AnswerRow | undefined,
  patch: { employeeRating?: number; supervisorRating?: number; employeeComment?: string; supervisorComment?: string },
): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  if (patch.employeeRating !== undefined) record.employeeRating = patch.employeeRating;
  if (patch.supervisorRating !== undefined) record.supervisorRating = patch.supervisorRating;
  if (patch.employeeComment !== undefined) record.employeeComment = patch.employeeComment;
  if (patch.supervisorComment !== undefined) record.supervisorComment = patch.supervisorComment;
  if (!existing?.id) {
    // A new row still needs both sides present, or reading it back later is ambiguous.
    record.employeeComment ??= '';
    record.supervisorComment ??= '';
  }
  return record;
}
