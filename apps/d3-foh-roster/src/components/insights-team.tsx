import { VisualElement, VisualScope } from './visual-content';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { getTeamOverview } from '../lib/roster.functions';
import { todayIso } from '../lib/rota';

export type Period = 30 | 90;

export const overviewQuery = (days: Period) => ({
  queryKey: ['team-overview', days] as const,
  queryFn: () => getTeamOverview({ data: { today: todayIso(), days } }),
});

function Delta({ value, invert = false, unit = '' }: { value: number | null; invert?: boolean; unit?: string }) {
  if (value === null) return null;
  const flat = Math.abs(value) < 0.05;
  const good = invert ? value < 0 : value > 0;
  const tone = flat ? 'text-muted-foreground' : good ? 'text-success' : 'text-destructive';
  const sign = value > 0 ? '+' : '';
  return (
    <VisualElement as="span" visualId="components-insights-team-tsx-span-20-4" className={`font-mono text-xs tabular-nums ${tone}`}>{flat ? '±0' : `${sign}${value.toFixed(1)}${unit}`}</VisualElement>
  );
}

function Tile({
  label,
  value,
  hint,
  tone = '',
  delta,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: string;
  delta?: React.ReactNode;
}) {
  return (
    <VisualElement as="div" visualId="components-insights-team-tsx-div-38-4" className="flex h-full min-w-0 flex-col rounded-lg border border-border bg-card px-3 py-2.5">
      <VisualElement as="div" visualId="components-insights-team-tsx-div-39-6" className="text-xs font-semibold text-muted-foreground" title={label}>
        {label}
      </VisualElement>
      <VisualElement as="div" visualId="components-insights-team-tsx-div-42-6" className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
        <VisualElement as="span" visualId="components-insights-team-tsx-span-43-8" className={`font-mono text-2xl leading-none tabular-nums ${tone}`}>{value}</VisualElement>
        {delta}
      </VisualElement>
      {hint && (
        <VisualElement as="div" visualId="components-insights-team-tsx-div-47-8" className="mt-1 line-clamp-2 text-xs leading-4 text-muted-foreground" title={hint}>
          {hint}
        </VisualElement>
      )}
    </VisualElement>
  );
}

const WorkforceStat = Tile;
function Panel({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <VisualElement as="section" visualId="components-insights-team-tsx-section-58-4" className="rounded-lg border border-border bg-card">
      <VisualElement as="header" visualId="components-insights-team-tsx-header-59-6" className="border-b border-border px-3 py-2">
        <VisualElement as="h2" visualId="components-insights-team-tsx-h2-60-8" className="text-sm font-semibold">{title}</VisualElement>
        {subtitle && <VisualElement as="p" visualId="components-insights-team-tsx-p-61-21" className="mt-0.5 text-xs text-muted-foreground">{subtitle}</VisualElement>}
      </VisualElement>
      <VisualElement as="div" visualId="components-insights-team-tsx-div-63-6" className="p-3">{children}</VisualElement>
    </VisualElement>
  );
}

function Bars({ rows, unit }: { rows: { label: string; value: number }[]; unit: string }) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return (
    <VisualElement as="ul" visualId="components-insights-team-tsx-ul-71-4" className="space-y-1.5">
      {rows.map(r => (
        <VisualElement as="li" visualId="components-insights-team-tsx-li-73-8" visualInstance={r.label} key={r.label} className="grid grid-cols-[7rem_1fr_auto] items-center gap-2 text-xs">
          <VisualElement as="span" visualId="components-insights-team-tsx-span-74-10" className="truncate text-muted-foreground">{r.label}</VisualElement>
          <VisualElement as="span" visualId="components-insights-team-tsx-span-75-10" className="h-2 overflow-hidden rounded-full bg-muted">
            <VisualElement as="span" visualId="components-insights-team-tsx-span-76-12"
              className="block h-full rounded-full bg-primary/70"
              style={{ width: `${Math.round((r.value / max) * 100)}%` }}
            />
          </VisualElement>
          <VisualElement as="span" visualId="components-insights-team-tsx-span-81-10" className="font-mono tabular-nums">
            {r.value} {unit}
          </VisualElement>
        </VisualElement>
      ))}
    </VisualElement>
  );
}

export function TeamPanel({
  days,
  open,
}: {
  days: Period;
  open: (target: 'hours' | 'rest' | 'cover', date?: string) => void;
}) {
  const { data: o } = useQuery(overviewQuery(days));

  if (!o) {
    return (
      <VisualElement as="div" visualId="components-insights-team-tsx-div-101-6" className="rounded-lg border border-border bg-card p-6 text-center text-xs text-muted-foreground">
        Loading the last {days} days…
      </VisualElement>
    );
  }

  const reasonRows = Object.entries(o.off.byKind).sort((a, b) => b[1] - a[1]);
  const absentToday = reasonRows.filter(([k]) => k !== 'Off' && k !== 'Holiday').reduce((a, [, n]) => a + n, 0);
  const restToday = (o.off.byKind.Off ?? 0) + (o.off.byKind.Holiday ?? 0);

  // Six fields a working roster needs: two dates, an address, a rate, an emergency contact and a pattern.
  const completeness = Math.round(
    ((o.coverage.hireDates + o.coverage.birthDates + o.coverage.emails + o.coverage.rates + o.coverage.emergency) /
      Math.max(1, o.coverage.staff * 5)) *
      100,
  );

  const pending = o.pending.leave + o.pending.swaps;
  const action = 'block min-h-11 text-left text-primary hover:underline';
  const fold = 'rounded-lg border border-border bg-card px-3 text-sm';
  const summary = 'cursor-pointer py-3 font-semibold';
  return (
    <VisualElement as="div" visualId="components-insights-team-tsx-div-123-4" className="space-y-2">
      <VisualElement as="div" visualId="components-insights-team-tsx-div-124-6" className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <VisualElement as="button" visualId="components-insights-team-tsx-button-125-8" onClick={() => open('hours')} className="min-w-0 rounded-lg text-left hover:ring-1 hover:ring-primary">
          {' '}
          <VisualScope visualId="components-insights-team-tsx-Tile-127-10"><Tile
            label="Labour hours"
            value={o.kpis.scheduledHours.toLocaleString()}
            hint={`${o.kpis.hoursPerPerson.toFixed(0)} h per person`}
            delta={<VisualScope visualId="components-insights-team-tsx-Delta-131-19"><Delta value={o.deltas.scheduledHours} unit="h" /></VisualScope>}
          /></VisualScope>
        </VisualElement>
        <VisualElement as="button" visualId="components-insights-team-tsx-button-134-8" onClick={() => open('hours')} className="min-w-0 rounded-lg text-left hover:ring-1 hover:ring-primary">
          {' '}
          <VisualScope visualId="components-insights-team-tsx-Tile-136-10"><Tile
            label="Capacity used"
            value={`${o.kpis.utilisation.toFixed(0)}%`}
            hint={`of ${o.kpis.capacityHours.toLocaleString()} h`}
            delta={<VisualScope visualId="components-insights-team-tsx-Delta-140-19"><Delta value={o.deltas.utilisation} unit=" pts" /></VisualScope>}
          /></VisualScope>
        </VisualElement>
        <Link to="/sick" className="min-w-0 rounded-lg text-left hover:ring-1 hover:ring-primary">
          {' '}
          <VisualScope visualId="components-insights-team-tsx-Tile-145-10"><Tile
            label="Unplanned absence"
            value={`${o.kpis.absenceRate.toFixed(1)}%`}
            hint={`${o.kpis.sickDays} sick · ${o.kpis.unauthorisedDays} unauthorised · ${o.kpis.leaveRate.toFixed(0)}% planned leave`}
            tone={o.kpis.absenceRate > 6 ? 'text-warning' : ''}
            delta={<VisualScope visualId="components-insights-team-tsx-Delta-150-19"><Delta value={o.deltas.absenceRate} invert unit=" pts" /></VisualScope>}
          /></VisualScope>
        </Link>
        <VisualElement as="button" visualId="components-insights-team-tsx-button-153-8" onClick={() => open('rest')} className="min-w-0 rounded-lg text-left hover:ring-1 hover:ring-primary">
          {' '}
          <VisualScope visualId="components-insights-team-tsx-Tile-155-10"><Tile
            label="Rest breaches"
            value={o.kpis.restBreaches}
            hint={`under ${o.minRestHours}h between shifts`}
            tone={o.kpis.restBreaches > 0 ? 'text-destructive' : ''}
            delta={<VisualScope visualId="components-insights-team-tsx-Delta-160-19"><Delta value={o.deltas.restBreaches} invert /></VisualScope>}
          /></VisualScope>
        </VisualElement>
      </VisualElement>
      <VisualElement as="div" visualId="components-insights-team-tsx-div-164-6" className="grid grid-cols-2 gap-x-3 rounded-lg border border-border bg-card px-3 text-xs tabular-nums sm:grid-cols-4 [&>*]:flex [&>*]:min-h-11 [&>*]:items-center [&>*]:justify-between">
        <VisualElement as="a" visualId="components-insights-team-tsx-a-165-8"
          href="#workforce"
          onClick={() => document.querySelector<HTMLDetailsElement>('#workforce')?.setAttribute('open', '')}
        >
          Employees <VisualElement as="strong" visualId="components-insights-team-tsx-strong-169-20">{o.headcount.active}</VisualElement>
        </VisualElement>
        <VisualElement as="a" visualId="components-insights-team-tsx-a-171-8" href="#absent">
          Off today <VisualElement as="strong" visualId="components-insights-team-tsx-strong-172-20">{absentToday}</VisualElement>
        </VisualElement>
        <Link to="/daily" search={{ approvals: true }} hash="approvals">
          Pending <VisualElement as="strong" visualId="components-insights-team-tsx-strong-175-18">{pending}</VisualElement>
        </Link>
        <VisualElement as="button" visualId="components-insights-team-tsx-button-177-8" onClick={() => open('cover', o.upcoming.shortDays[0])}>
          Cover · next {days}d <VisualElement as="strong" visualId="components-insights-team-tsx-strong-178-31">{o.upcoming.rosteredDays ? `${o.upcoming.coverCompliance.toFixed(0)}%` : '—'}</VisualElement>
        </VisualElement>
      </VisualElement>
      <VisualElement as="div" visualId="components-insights-team-tsx-div-181-6" className="grid gap-2 lg:grid-cols-2">
        <VisualScope visualId="components-insights-team-tsx-Panel-182-8"><Panel title="Needs attention">
          <VisualElement as="div" visualId="components-insights-team-tsx-div-183-10" className="grid text-xs">
            <VisualElement as="button" visualId="components-insights-team-tsx-button-184-12" className={action} onClick={() => open('cover', o.upcoming.shortDays[0])}>
              Cover shortfalls · {o.upcoming.coverShort} of {o.upcoming.rosteredDays} built days ·{' '}
              {o.upcoming.unrosteredDays} unbuilt →
            </VisualElement>
            <VisualElement as="button" visualId="components-insights-team-tsx-button-188-12" className={action} onClick={() => open('rest')}>
              Rest breaches · {o.kpis.restBreaches} · View this month’s fatigue flags →
            </VisualElement>
            <Link
              className="flex min-h-11 items-center text-primary"
              to="/daily"
              search={{ approvals: true }}
              hash="approvals"
            >
              Pending · {o.pending.leave} leave · {o.pending.swaps} swaps →
            </Link>
          </VisualElement>
          {o.upcoming.shortDays.length > 0 && (
            <VisualElement as="details" visualId="components-insights-team-tsx-details-201-12">
              <VisualElement as="summary" visualId="components-insights-team-tsx-summary-202-14" className={summary}>Shortfall dates</VisualElement>
              <VisualElement as="div" visualId="components-insights-team-tsx-div-203-14" className="flex flex-wrap">
                {o.upcoming.shortDays.map(d => (
                  <VisualElement as="button" visualId="components-insights-team-tsx-button-205-18" visualInstance={d} key={d} className="min-h-11 px-2 text-xs text-primary" onClick={() => open('cover', d)}>
                    {d}
                  </VisualElement>
                ))}
              </VisualElement>
            </VisualElement>
          )}
        </Panel></VisualScope>
        <VisualElement as="div" visualId="components-insights-team-tsx-div-213-8" id="absent" className="scroll-mt-16">
          <VisualScope visualId="components-insights-team-tsx-Panel-214-10"><Panel title="Absent today" subtitle={`${restToday} on rest or holiday excluded`}>
            {absentToday === 0 ? (
              <VisualElement as="p" visualId="components-insights-team-tsx-p-216-14" className="text-xs text-muted-foreground">Nobody is absent today.</VisualElement>
            ) : (
              <VisualScope visualId="components-insights-team-tsx-Bars-218-14"><Bars
                rows={reasonRows
                  .filter(([k]) => k !== 'Off' && k !== 'Holiday')
                  .map(([kind, n]) => ({ label: kind, value: n }))}
                unit="people"
              /></VisualScope>
            )}
          </Panel></VisualScope>
        </VisualElement>{' '}
        <VisualScope visualId="components-insights-team-tsx-Panel-227-8"><Panel title="Headcount by department" subtitle="active staff, bands merged back to their department">
          <VisualScope visualId="components-insights-team-tsx-Bars-228-10"><Bars rows={o.departments.map(d => ({ label: d.department, value: d.people }))} unit="people" /></VisualScope>
        </Panel></VisualScope>
        <VisualScope visualId="components-insights-team-tsx-Panel-230-8"><Panel title="Days off taken this year, by type" subtitle="approved leave requests plus sickness episodes">
          {o.daysOff.length === 0 ? (
            <VisualElement as="p" visualId="components-insights-team-tsx-p-232-12" className="text-xs text-muted-foreground">
              No approved leave or sickness recorded this year yet. Unpaid leave is not counted until it stops painting
              ‘Off’.
            </VisualElement>
          ) : (
            <VisualScope visualId="components-insights-team-tsx-Bars-237-12"><Bars rows={o.daysOff.map(d => ({ label: d.type, value: d.days }))} unit="days" /></VisualScope>
          )}
        </Panel></VisualScope>
      </VisualElement>
      <VisualElement as="details" visualId="components-insights-team-tsx-details-241-6" className={fold}>
        <VisualElement as="summary" visualId="components-insights-team-tsx-summary-242-8" className={summary}>Team milestones</VisualElement>
        <VisualElement as="div" visualId="components-insights-team-tsx-div-243-8" className="grid gap-2 pb-3 lg:grid-cols-2">
          {' '}
          <VisualScope visualId="components-insights-team-tsx-Panel-245-10"><Panel
            title={`Birthdays - next ${o.window} days`}
            subtitle={o.canSeeBirthdays ? 'date of birth is manager-only' : undefined}
          >
            {!o.canSeeBirthdays ? (
              <VisualElement as="p" visualId="components-insights-team-tsx-p-250-14" className="text-xs text-muted-foreground">Visible to managers only.</VisualElement>
            ) : o.birthdays.length === 0 ? (
              <VisualElement as="p" visualId="components-insights-team-tsx-p-252-14" className="text-xs text-muted-foreground">
                {o.coverage.birthDates === 0
                  ? 'No birth dates recorded yet - add them in Setup.'
                  : `None in the next ${o.window} days.`}
              </VisualElement>
            ) : (
              <VisualElement as="ul" visualId="components-insights-team-tsx-ul-258-14" className="space-y-1.5 text-xs">
                {o.birthdays.map(b => (
                  <VisualElement as="li" visualId="components-insights-team-tsx-li-260-18" visualInstance={b.name} key={b.name} className="flex items-center justify-between gap-2">
                    <VisualElement as="span" visualId="components-insights-team-tsx-span-261-20" className="truncate">{b.name}</VisualElement>
                    <VisualElement as="span" visualId="components-insights-team-tsx-span-262-20" className="shrink-0 font-mono tabular-nums text-muted-foreground">
                      {b.date.slice(5)} · {b.inDays === 0 ? 'today' : `in ${b.inDays}d`} · turns {b.years}
                    </VisualElement>
                  </VisualElement>
                ))}
              </VisualElement>
            )}
          </Panel></VisualScope>
          <VisualScope visualId="components-insights-team-tsx-Panel-270-10"><Panel title={`Work anniversaries - next ${o.window} days`} subtitle="from hire dates">
            {o.anniversaries.length === 0 ? (
              <VisualElement as="p" visualId="components-insights-team-tsx-p-272-14" className="text-xs text-muted-foreground">
                {o.coverage.hireDates === 0
                  ? 'No hire dates recorded yet - add them in Setup.'
                  : `None in the next ${o.window} days.`}
              </VisualElement>
            ) : (
              <VisualElement as="ul" visualId="components-insights-team-tsx-ul-278-14" className="space-y-1.5 text-xs">
                {o.anniversaries.map(a => (
                  <VisualElement as="li" visualId="components-insights-team-tsx-li-280-18" visualInstance={a.name} key={a.name} className="flex items-center justify-between gap-2">
                    <VisualElement as="span" visualId="components-insights-team-tsx-span-281-20" className="truncate">{a.name}</VisualElement>
                    <VisualElement as="span" visualId="components-insights-team-tsx-span-282-20" className="shrink-0 font-mono tabular-nums text-muted-foreground">
                      {a.date.slice(5)} · {a.inDays === 0 ? 'today' : `in ${a.inDays}d`} · {a.years}{' '}
                      {a.years === 1 ? 'year' : 'years'}
                    </VisualElement>
                  </VisualElement>
                ))}
              </VisualElement>
            )}
          </Panel></VisualScope>
        </VisualElement>
      </VisualElement>
      <VisualElement as="details" visualId="components-insights-team-tsx-details-293-6" id="workforce" className={fold + ' scroll-mt-16'}>
        <VisualElement as="summary" visualId="components-insights-team-tsx-summary-294-8" className={summary}>Workforce details · {o.coverage.staff} on the books</VisualElement>
        <VisualElement as="div" visualId="components-insights-team-tsx-div-295-8" className="grid grid-cols-2 gap-2 pb-3">
          {' '}
          <WorkforceStat
            label="Data completeness"
            value={`${completeness}%`}
            hint={`${o.coverage.emails} of ${o.coverage.staff} have an email`}
            tone={completeness < 60 ? 'text-warning' : ''}
          />
          <WorkforceStat
            label="Avg years"
            value={o.tenure.years === null ? '—' : o.tenure.years.toFixed(1)}
            hint={o.tenure.years === null ? 'no hire dates yet' : `over ${o.tenure.coverage} of ${o.tenure.total} people`}
          />
        </VisualElement>
      </VisualElement>
      <VisualElement as="details" visualId="components-insights-team-tsx-details-310-6" className="text-xs text-muted-foreground">
        <VisualElement as="summary" visualId="components-insights-team-tsx-summary-311-8" className="cursor-pointer py-3">About these figures</VisualElement>Hours and absence compare the last {days} days
        with the preceding period. Cover looks ahead. Monthly reports open on the current month. Labour cost as a percentage
        of revenue is unavailable because revenue is not recorded.
      </VisualElement>
    </VisualElement>
  );
}
