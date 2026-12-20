import { monthCap, monthDays, monthLabel, shortDate, workedHoursIn, type Rota } from './rota';
import { sickDaysBefore, sickTierForDay, withinProbation } from './sick-tier';
import { VENUE_NAME, type Staff } from './types';

/**
 * One timesheet row.
 *
 * The sheet gets signed and handed to whoever pays, so a public holiday must not print 0.00 hours:
 * Article 28 of Federal Decree-Law 33/2021 makes it a paid day off, and this venue's shift codes all
 * pay ten hours, so that is the default.
 */
export const DEFAULT_PH_HOURS = 10;

export type DayRow = {
  code: string;
  /** What the Shift column prints — this is where "worked" vs "not worked" is spelled out. */
  label: string;
  /** null prints as a blank cell: no shift, which is not the same as a shift worth nothing. */
  hours: number | null;
  worked: 0 | 1;
  ph: boolean;
  /** Worked on a public holiday: the only case that earns a lieu day. */
  phWorked: boolean;
  /** A Holiday-kind cell on a date that is not in the holiday calendar: a lieu day being spent. */
  lieu: boolean;
  /** Sick leave only: which day of the 90-day year this is, and the tier it falls in (Art. 31). */
  sickDay: number | null;
  sickTier: string;
  holidayName: string;
};

export function timesheetDay(rota: Rota, staffId: string, date: string, phHours = DEFAULT_PH_HOURS): DayRow {
  const block = rota.blockOn(staffId, date);
  const code = block || rota.get(staffId, date);
  const worked = rota.works(staffId, date);
  // Also true when the roster carries a PH the holiday calendar does not.
  const ph = rota.phOn(staffId, date);
  const onCalendar = rota.isHoliday(date);
  const lieu = rota.lieuOn(staffId, date);
  const holidayName = onCalendar ? rota.holidayName(date) : '';
  const base = block ? `${rota.label(block)} — staff record` : rota.label(code);

  let label = base;
  // Sick leave carries its place in the year's entitlement, so the signed sheet says which tier the day is on
  // without printing a wage. Block wins first: a Sick cell inside a maternity block is a maternity day.
  let sickDay: number | null = null;
  let sickTier = '';
  if (rota.effectiveKind(staffId, date) === 'Sick') {
    const logged = rota.data.sick.some(e => e.staffId === staffId && e.fromDate <= date && date <= e.toDate);
    if (!logged) {
      // Painted sick with no episode behind it: the day counts, but its tier is unknown, and saying "day 1 of
      // 90" would understate a run that is not on the log.
      label = `${base} · not on the absence log`;
    } else {
      sickDay = sickDaysBefore(rota.data.sick, staffId, date) + 1;
      sickTier = sickTierForDay(sickDay);
      const hire = rota.allStaff.find(x => x.id === staffId)?.hireDate ?? '';
      const probation = withinProbation(hire, date) ? ' · within probation of hire, paid sick leave may not apply' : '';
      label = `${base} · sick day ${sickDay} of 90, ${sickTier.toLowerCase()} (Art. 31)${probation}`;
    }
  }
  if (onCalendar && worked) label = `${base} · PH worked — lieu day earned`;
  else if (lieu) label = 'PH lieu taken · not worked';
  else if (ph) label = `Public holiday${holidayName ? ` — ${holidayName}` : ''} · not worked`;

  return {
    code,
    label,
    hours: worked ? rota.paid(code) : ph ? phHours : null,
    worked: worked ? 1 : 0,
    ph,
    lieu,
    sickDay,
    sickTier,
    // Only a real calendar holiday earns a lieu day - spending one must not earn another.
    phWorked: onCalendar && worked,
    holidayName,
  };
}

/** The month's public-holiday arithmetic, so the footer can reconcile with the rows above it. */
export function monthPh(rota: Rota, staffId: string, days: string[], phHours = DEFAULT_PH_HOURS) {
  const rows = days.map(d => timesheetDay(rota, staffId, d, phHours));
  const phDays = rows.filter(r => r.ph && !r.lieu).length;
  const phWorked = rows.filter(r => r.phWorked).length;
  const phNotWorked = rows.filter(r => r.ph && !r.lieu && !r.worked).length;
  // Lieu days are paid but are not public holidays, so they are counted and printed separately.
  const lieuDays = rows.filter(r => r.lieu).length;
  const lieuHours = rows.filter(r => r.lieu && !r.worked).length * phHours;
  const phIdleHours = phNotWorked * phHours;
  return {
    phDays,
    phWorked,
    phNotWorked,
    lieuDays,
    lieuHours,
    phIdleHours,
    phPaidHours: phIdleHours + lieuHours,
    lieuEarned: phWorked * rota.settings.phLieuRate,
  };
}

/**
 * Every headline number a timesheet prints, computed once.
 *
 * This exists because the same three formulas were hand-written in the page, the individual workbook and
 * the batch summary, and they drifted: the cap ignored public holidays on two of the three, so a signed
 * sheet claimed someone was 15 days short in a month they had worked in full.
 */
export function monthSummary(rota: Rota, s: Staff, days: string[]) {
  const ph = monthPh(rota, s.id, days, rota.settings.phPaidHours);
  const worked = days.filter(d => rota.works(s.id, d)).length;
  const workedHours = workedHoursIn(rota, s.id, days);
  const leave = { annual: 0, sick: 0, absence: 0, unauthorised: 0 };
  for (const d of days) {
    const k = rota.effectiveKind(s.id, d);
    if (k === 'Vacation') leave.annual += 1;
    else if (k === 'Sick') leave.sick += 1;
    else if (k === 'Absent') leave.unauthorised += 1;
    else if (k === 'Maternity' || k === 'Parental' || k === 'Bereavement') leave.absence += 1;
  }
  return {
    worked,
    cap: monthCap(days, rota.holidaySet, s.weeklyCapDays),
    workedHours,
    ph,
    paidHours: workedHours + ph.phPaidHours,
    leave,
  };
}

/**
 * The workbook body, as plain rows.
 *
 * Kept here rather than in export-excel so the sheet that gets signed can be asserted in a test: the excel
 * module needs a spreadsheet dependency to run, this does not.
 */
export function timesheetRows(rota: Rota, s: Staff, ym: string): (string | number)[][] {
  const days = monthDays(ym);
  const sum = monthSummary(rota, s, days);
  const lieu = rota.lieu(s.id);
  const rows: (string | number)[][] = [
    [`${VENUE_NAME} Monthly Timesheet`],
    [`${s.name} · ${s.role} (${s.department}) · ${monthLabel(ym)}`],
    [],
    ['Date', 'Code', 'Shift', 'Start', 'End', 'Hours', 'Worked'],
  ];
  for (const d of days) {
    const r = timesheetDay(rota, s.id, d, rota.settings.phPaidHours);
    const c = rota.codes.get(r.code);
    rows.push([
      shortDate(d),
      r.code || '—',
      r.label || '—',
      r.worked && c?.startTime ? c.startTime : '—',
      r.worked && c?.endTime ? c.endTime : '—',
      r.hours === null ? '' : Number(r.hours.toFixed(1)),
      r.worked,
    ]);
  }
  rows.push([]);
  rows.push(['Total on site', '', '', '', '', Number(sum.workedHours.toFixed(1)), sum.worked]);
  rows.push([
    `Public holidays — ${sum.ph.phNotWorked} paid, not worked · ${sum.ph.phWorked} worked`,
    '',
    '',
    '',
    '',
    Number(sum.ph.phIdleHours.toFixed(1)),
    '',
  ]);
  rows.push([`PH lieu taken — ${sum.ph.lieuDays} day(s), paid`, '', '', '', '', Number(sum.ph.lieuHours.toFixed(1)), '']);
  rows.push(['Total hours (on site + paid days off)', '', '', '', '', Number(sum.paidHours.toFixed(1)), '']);
  rows.push([`Monthly Cap (${s.weeklyCapDays} days/week, public holidays excluded)`, '', '', '', '', '', sum.cap]);
  rows.push(['Difference vs Cap', '', '', '', '', '', sum.worked - sum.cap]);
  rows.push([
    `Leave taken — ${sum.leave.annual} annual · ${sum.leave.sick} sick · ${sum.leave.absence} absence · ${sum.leave.unauthorised} unauthorised`,
    '',
    '',
    '',
    '',
    '',
    sum.leave.annual + sum.leave.sick + sum.leave.absence + sum.leave.unauthorised,
  ]);
  rows.push(['PH lieu earned this month', '', '', '', '', '', sum.ph.lieuEarned]);
  rows.push(['PH Lieu Balance (days)', '', '', '', '', '', Number(lieu.balance.toFixed(1))]);
  rows.push([]);
  rows.push(['Employee Signature: ________________________', '', '', 'Manager Signature: ________________________']);
  return rows;
}
