import type { AutomationLogEntry } from './types';

/**
 * The last run of each automation. The point of this table is that a scheduled job cannot shout for
 * help: if the sending channel is broken, the only place the failure can be seen is in the app.
 */
export function latestRuns(rows: AutomationLogEntry[]): AutomationLogEntry[] {
  const byAutomation = new Map<string, AutomationLogEntry>();
  for (const row of rows) {
    const prev = byAutomation.get(row.automation);
    if (!prev || row.ran > prev.ran) byAutomation.set(row.automation, row);
  }
  return [...byAutomation.values()].sort((a, b) => a.automation.localeCompare(b.automation));
}

export function failingRuns(rows: AutomationLogEntry[]) {
  return latestRuns(rows).filter(r => r.failed > 0);
}
