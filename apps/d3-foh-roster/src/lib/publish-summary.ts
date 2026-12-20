/** What one publish would change, as the review dialog states it. Pure, so it is testable without a database. */
export type PendingBase = {
  shifts: number;
  days: number;
  from: string | null;
  to: string | null;
  /** One id per person with at least one unpublished cell. */
  staffIds: string[];
};

export type PublishSummary = PendingBase & {
  employees: number;
  /** Departments in the order they were first seen, with the headcount waiting in each. */
  departments: { name: string; people: number }[];
};

export const UNASSIGNED_DEPARTMENT = 'Unassigned';

/**
 * Departments come from the staff record, not from the roster row: a cell knows who, not where.
 * A person with no staff record any more (a leaver) still counts as an affected employee — their
 * shifts are about to be published too — but is filed under Unassigned rather than dropped.
 */
export function summarizePending(base: PendingBase, staff: { id: string; department: string }[]): PublishSummary {
  const byId = new Map(staff.map(s => [s.id, s.department]));
  const departments = new Map<string, number>();
  const seen = new Set<string>();
  for (const id of base.staffIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const name = byId.get(id) || UNASSIGNED_DEPARTMENT;
    departments.set(name, (departments.get(name) ?? 0) + 1);
  }
  return {
    ...base,
    employees: seen.size,
    departments: [...departments.entries()]
      .map(([name, people]) => ({ name, people }))
      .sort((a, b) => b.people - a.people || a.name.localeCompare(b.name)),
  };
}
