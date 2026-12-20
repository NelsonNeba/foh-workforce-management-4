import { VisualElement, VisualScope } from './visual-content';
import { useMemo, useState } from 'react';
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarCheck2, ChevronLeft, ChevronRight, UserPlus } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { DatePicker } from '@project/components/ui/date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { Switch } from '@project/components/ui/switch';
import { Label } from '@project/components/ui/label';
import { cn } from '@project/components/lib/utils';
import { Pill, SearchInput, ShiftChip, Stat } from './bits';
import { useMonthRota, useRosterMutation } from '../lib/queries';
import { addDays, DOW, dow, HOURS, monthDays, monthLabel, shortDate, todayIso, toIso, ymOf } from '../lib/rota';
import { saveEntries } from '../lib/roster.functions';
import type { DeptGroupFilter } from '../lib/types';

export function CoveragePanel({
  ym,
  filter,
  date,
  onDate,
  monthly,
  changeMode,
}: {
  ym: string;
  filter: DeptGroupFilter;
  date?: string;
  monthly: boolean;
  changeMode: (monthly: boolean) => void;
  onDate: (d: string) => void;
}) {
  const today = todayIso();
  const { rota } = useMonthRota(ym);

  const mDays = monthDays(ym);
  const activeDays = mDays.filter(d => rota.activeDates.has(d));
  const stats = activeDays.map(d => rota.day(d, filter));

  const selectedDate = useMemo(() => {
    if (date && ymOf(date) === ym) return date;
    if (ymOf(today) === ym) return today;
    return activeDays[0] ?? mDays[0];
  }, [date, ym, today, activeDays, mDays]);

  const selectDate = onDate;

  const avg = stats.length ? stats.reduce((a, s) => a + s.onDuty, 0) / stats.length : 0;
  const lowest = stats.reduce<(typeof stats)[number] | null>((m, s) => (!m || s.onDuty < m.onDuty ? s : m), null);
  const below = stats.filter(s => s.belowTarget).length;
  const fewMgr = stats.filter(s => s.tooFewManagers).length;
  const chart = stats.map(s => ({
    date: s.date,
    day: Number(s.date.slice(8)),
    label: shortDate(s.date),
    onDuty: s.onDuty,
    target: s.target,
    below: s.belowTarget,
    selected: s.date === selectedDate,
  }));
  const maxHourly = Math.max(1, ...stats.flatMap(s => s.hourly));
  const dayStats = rota.day(selectedDate, filter);

  return (
    <VisualElement as="div" visualId="components-insights-coverage-tsx-div-63-4">
      <VisualElement as="div" visualId="components-insights-coverage-tsx-div-64-6" className="mb-2 grid grid-cols-2 gap-2 md:grid-cols-4">
        <VisualElement as="button" visualId="components-insights-coverage-tsx-button-65-8" className="text-left" onClick={() => changeMode(true)}>
          <VisualScope visualId="components-insights-coverage-tsx-Stat-66-10"><Stat label="Avg on duty" value={stats.length ? avg.toFixed(1) : '—'} hint={`${stats.length} rostered days`} /></VisualScope>
        </VisualElement>
        <VisualElement as="button" visualId="components-insights-coverage-tsx-button-68-8" className="text-left" disabled={!lowest} onClick={() => lowest && selectDate(lowest.date)}>
          <VisualScope visualId="components-insights-coverage-tsx-Stat-69-10"><Stat label="Lowest day" value={lowest?.onDuty ?? '—'} hint={lowest ? shortDate(lowest.date) : undefined} /></VisualScope>
        </VisualElement>
        {(['belowTarget', 'tooFewManagers'] as const).map(k => {
          const dates = stats.filter(s => s[k]);
          const count = k === 'belowTarget' ? below : fewMgr;
          return (
            <VisualElement as="button" visualId="components-insights-coverage-tsx-button-75-12" visualInstance={k}
              key={k}
              className="text-left"
              disabled={!dates.length}
              onClick={() => selectDate(dates[(dates.findIndex(s => s.date === selectedDate) + 1) % dates.length].date)}
            >
              <VisualScope visualId="components-insights-coverage-tsx-Stat-81-14"><Stat
                label={k === 'belowTarget' ? 'Below target' : 'Manager shortfalls'}
                value={stats.length ? count : '—'}
                hint={count ? 'Next affected day →' : undefined}
                tone={count ? 'bad' : undefined}
              /></VisualScope>
            </VisualElement>
          );
        })}
      </VisualElement>
      <VisualElement as="div" visualId="components-insights-coverage-tsx-div-91-6" className="mb-2 flex gap-1 text-xs">
        {['Daily coverage', 'Monthly analysis'].map((label, i) => (
          <VisualElement as="button" visualId="components-insights-coverage-tsx-button-93-10" visualInstance={label}
            key={label}
            aria-pressed={monthly === Boolean(i)}
            className="min-h-11 rounded-full px-3 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            onClick={() => changeMode(Boolean(i))}
          >
            {label}
          </VisualElement>
        ))}
      </VisualElement>
      {monthly ? (
        <>
          {/* Monthly Daily Staffing Chart + Heatmap */}
          {activeDays.length === 0 ? (
            <VisualElement as="p" visualId="components-insights-coverage-tsx-p-107-12" className="mb-4 rounded-lg border border-border bg-card p-6 text-center text-xs text-muted-foreground">
              No shifts rostered in {monthLabel(ym)} yet.
            </VisualElement>
          ) : (
            <VisualElement as="div" visualId="components-insights-coverage-tsx-div-111-12" className="mb-5 grid gap-4 xl:grid-cols-[1.15fr_1fr]">
              <VisualElement as="div" visualId="components-insights-coverage-tsx-div-112-14" className="rounded-lg border border-border bg-card p-4">
                <VisualElement as="div" visualId="components-insights-coverage-tsx-div-113-16" className="mb-2 flex items-center justify-between">
                  <VisualElement as="h2" visualId="components-insights-coverage-tsx-h2-114-18" className="text-xs font-semibold">Daily staffing vs minimum cover</VisualElement>
                  <VisualElement as="span" visualId="components-insights-coverage-tsx-span-115-18" className="text-xs text-muted-foreground">Click any bar to inspect day</VisualElement>
                </VisualElement>
                <VisualElement as="div" visualId="components-insights-coverage-tsx-div-117-16" className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={chart}
                      onClick={state => {
                        const payload = state?.activePayload?.[0]?.payload as { date?: string } | undefined;
                        if (payload?.date) selectDate(payload.date);
                      }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis dataKey="day" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={24} />
                      <Tooltip labelFormatter={(_, items) => items?.[0]?.payload?.label ?? ''} />
                      <Bar dataKey="onDuty" name="On duty" radius={[3, 3, 0, 0]} className="cursor-pointer">
                        {chart.map(c => (
                          <Cell
                            key={c.date}
                            fill={
                              c.selected
                                ? 'hsl(var(--primary))'
                                : c.below
                                  ? 'hsl(var(--destructive))'
                                  : 'hsl(var(--chart-2))'
                            }
                          />
                        ))}
                      </Bar>
                      <Line dataKey="target" name="Target" stroke="currentColor" strokeWidth={2} dot={false} type="step" />
                    </ComposedChart>
                  </ResponsiveContainer>
                </VisualElement>
              </VisualElement>

              <VisualElement as="div" visualId="components-insights-coverage-tsx-div-150-14" className="overflow-auto rounded-lg border border-border bg-card p-4">
                <VisualElement as="div" visualId="components-insights-coverage-tsx-div-151-16" className="mb-2 flex items-center justify-between">
                  <VisualElement as="h2" visualId="components-insights-coverage-tsx-h2-152-18" className="text-xs font-semibold">Hourly staffing heatmap</VisualElement>
                  <VisualElement as="span" visualId="components-insights-coverage-tsx-span-153-18" className="text-xs text-muted-foreground">Click row to drill down</VisualElement>
                </VisualElement>
                <VisualElement as="table" visualId="components-insights-coverage-tsx-table-155-16" className="w-full border-collapse text-xs">
                  <VisualElement as="thead" visualId="components-insights-coverage-tsx-thead-156-18">
                    <VisualElement as="tr" visualId="components-insights-coverage-tsx-tr-157-20">
                      <VisualElement as="th" visualId="components-insights-coverage-tsx-th-158-22" />
                      {HOURS.map(h => (
                        <VisualElement as="th" visualId="components-insights-coverage-tsx-th-160-24" visualInstance={h} key={h} className="min-w-[22px] font-mono font-normal text-muted-foreground">
                          {String(h).padStart(2, '0')}
                        </VisualElement>
                      ))}
                    </VisualElement>
                  </VisualElement>
                  <VisualElement as="tbody" visualId="components-insights-coverage-tsx-tbody-166-18">
                    {stats.map(s => {
                      const isSelected = s.date === selectedDate;
                      return (
                        <VisualElement as="tr" visualId="components-insights-coverage-tsx-tr-170-24" visualInstance={s.date}
                          key={s.date}
                          onClick={() => selectDate(s.date)}
                          className={cn(
                            'cursor-pointer transition-colors hover:bg-muted/50',
                            isSelected && 'bg-primary/10 ring-1 ring-inset ring-primary/40',
                          )}
                        >
                          <VisualElement as="td" visualId="components-insights-coverage-tsx-td-178-26"
                            className={cn(
                              'whitespace-nowrap py-0.5 pr-2 font-semibold',
                              rota.isHoliday(s.date) && 'text-warning',
                              isSelected && 'text-primary',
                            )}
                          >
                            <VisualElement as="button" visualId="components-insights-coverage-tsx-button-185-28"
                              className="min-h-11 min-w-11"
                              onClick={e => {
                                e.stopPropagation();
                                selectDate(s.date);
                              }}
                            >
                              {DOW[dow(s.date)]} {Number(s.date.slice(8))}
                            </VisualElement>
                          </VisualElement>
                          {s.hourly.map((n, i) => (
                            <VisualElement as="td" visualId="components-insights-coverage-tsx-td-196-28" visualInstance={i} key={i} className="p-px">
                              <VisualElement as="div" visualId="components-insights-coverage-tsx-div-197-30"
                                className="grid h-4 place-items-center rounded-lg font-mono text-xs tabular-nums"
                                style={{
                                  backgroundColor: `hsl(var(--chart-1) / ${n ? 0.12 + (n / maxHourly) * 0.78 : 0.03})`,
                                }}
                              >
                                {n || ''}
                              </VisualElement>
                            </VisualElement>
                          ))}
                        </VisualElement>
                      );
                    })}
                  </VisualElement>
                </VisualElement>
              </VisualElement>
            </VisualElement>
          )}
        </>
      ) : (
        <>
          {/* Selected Day Drill-Down Header & Controls */}
          <VisualElement as="div" visualId="components-insights-coverage-tsx-div-219-10" className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-3">
            <VisualElement as="div" visualId="components-insights-coverage-tsx-div-220-12" className="flex flex-wrap items-center gap-2">
              <VisualElement as="div" visualId="components-insights-coverage-tsx-div-221-14">
                <VisualElement as="div" visualId="components-insights-coverage-tsx-div-222-16" className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Day Drill-Down</VisualElement>
                <VisualElement as="div" visualId="components-insights-coverage-tsx-div-223-16" className="flex items-center gap-2 text-base font-semibold tracking-[-0.02em]">
                  <VisualElement as="span" visualId="components-insights-coverage-tsx-span-224-18">{shortDate(selectedDate)}</VisualElement>
                  {selectedDate === today && <VisualScope visualId="components-insights-coverage-tsx-Pill-225-45"><Pill tone="good">Today</Pill></VisualScope>}
                  {rota.isHoliday(selectedDate) && <VisualScope visualId="components-insights-coverage-tsx-Pill-226-51"><Pill tone="warn">Public Holiday</Pill></VisualScope>}
                </VisualElement>
              </VisualElement>
              <VisualElement as="div" visualId="components-insights-coverage-tsx-div-229-14" className="flex items-center gap-1.5 text-xs">
                <VisualElement as="span" visualId="components-insights-coverage-tsx-span-230-16" className="rounded-full bg-muted px-2.5 py-0.5 font-mono font-semibold tabular-nums">
                  {dayStats.onDuty}/{dayStats.target} on duty · Shortfall {Math.max(0, -dayStats.gap)}
                </VisualElement>
                {dayStats.belowTarget ? <VisualScope visualId="components-insights-coverage-tsx-Pill-233-40"><Pill tone="bad">Below target</Pill></VisualScope> : <VisualScope visualId="components-insights-coverage-tsx-Pill-233-79"><Pill tone="good">At / above target</Pill></VisualScope>}
                <VisualElement as="span" visualId="components-insights-coverage-tsx-span-234-16"
                  className={cn(
                    'rounded-full bg-muted px-2.5 py-0.5 font-normal',
                    dayStats.tooFewManagers && 'bg-danger-subtle font-semibold text-destructive',
                  )}
                >
                  Managers ({dayStats.mod.length}): {dayStats.mod.join(', ') || 'None'}
                </VisualElement>
              </VisualElement>
            </VisualElement>

            <VisualElement as="div" visualId="components-insights-coverage-tsx-div-245-12" className="flex flex-wrap items-center gap-2">
              {selectedDate !== today && (
                <VisualElement as={Button} visualId="components-insights-coverage-tsx-Button-247-16"
                  variant="outline"
                  className="h-11 rounded-full border-primary bg-card px-3.5 text-xs font-normal text-primary hover:bg-primary/5"
                  onClick={() => selectDate(today)}
                >
                  <CalendarCheck2 className="mr-1.5 h-3.5 w-3.5" /> Today
                </VisualElement>
              )}
              <VisualElement as="div" visualId="components-insights-coverage-tsx-div-255-14" className="flex h-11 items-center rounded-full border border-border bg-background px-0.5">
                <VisualElement as={Button} visualId="components-insights-coverage-tsx-Button-256-16"
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 rounded-full"
                  onClick={() => selectDate(addDays(selectedDate, -1))}
                  aria-label="Previous day"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </VisualElement>
                <VisualElement as="div" visualId="components-insights-coverage-tsx-div-265-16" className="w-36">
                  <DatePicker
                    value={new Date(`${selectedDate}T12:00:00Z`)}
                    onChange={d => d && selectDate(toIso(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))))}
                  />
                </VisualElement>
                <VisualElement as={Button} visualId="components-insights-coverage-tsx-Button-271-16"
                  variant="ghost"
                  size="icon"
                  className="h-11 w-11 rounded-full"
                  onClick={() => selectDate(addDays(selectedDate, 1))}
                  aria-label="Next day"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </VisualElement>
              </VisualElement>
            </VisualElement>
          </VisualElement>

          <VisualScope visualId="components-insights-coverage-tsx-Timeline-284-10"><Timeline st={dayStats} rota={rota} date={selectedDate} /></VisualScope>
          <VisualScope visualId="components-insights-coverage-tsx-Relief-285-10"><Relief date={selectedDate} filter={filter} rota={rota} /></VisualScope>
        </>
      )}
    </VisualElement>
  );
}

function Timeline({
  st,
  rota,
  date,
}: {
  st: ReturnType<ReturnType<typeof useMonthRota>['rota']['day']>;
  rota: ReturnType<typeof useMonthRota>['rota'];
  date: string;
}) {
  const people = [...st.on].sort(
    (a, b) => (rota.times(rota.get(a.id, date))?.start ?? 0) - (rota.times(rota.get(b.id, date))?.start ?? 0),
  );
  const max = Math.max(1, ...st.hourly);
  return (
    <VisualElement as="div" visualId="components-insights-coverage-tsx-div-306-4" className="mb-4 overflow-auto rounded-lg border border-border bg-card p-4">
      <VisualElement as="h2" visualId="components-insights-coverage-tsx-h2-307-6" className="mb-2.5 text-xs font-semibold">Hour-by-hour coverage · {shortDate(date)} (05:00 – 00:00)</VisualElement>
      <VisualElement as="table" visualId="components-insights-coverage-tsx-table-308-6" className="w-full border-collapse text-xs">
        <VisualElement as="thead" visualId="components-insights-coverage-tsx-thead-309-8">
          <VisualElement as="tr" visualId="components-insights-coverage-tsx-tr-310-10">
            <VisualElement as="th" visualId="components-insights-coverage-tsx-th-311-12" className="w-40 text-left" />
            {HOURS.map(h => (
              <VisualElement as="th" visualId="components-insights-coverage-tsx-th-313-14" visualInstance={h} key={h} className="min-w-[26px] text-center font-mono text-xs font-normal text-muted-foreground">
                {String(h).padStart(2, '0')}
              </VisualElement>
            ))}
          </VisualElement>
        </VisualElement>
        <VisualElement as="tbody" visualId="components-insights-coverage-tsx-tbody-319-8">
          {people.map(s => (
            <VisualElement as="tr" visualId="components-insights-coverage-tsx-tr-321-12" visualInstance={s.id} key={s.id}>
              <VisualElement as="td" visualId="components-insights-coverage-tsx-td-322-14" className="py-0.5 pr-2">
                <VisualElement as="span" visualId="components-insights-coverage-tsx-span-323-16" className="font-semibold">{s.name}</VisualElement>{' '}
                <VisualElement as="span" visualId="components-insights-coverage-tsx-span-324-16" className="text-xs text-muted-foreground">{s.department}</VisualElement>
              </VisualElement>
              {HOURS.map(h => (
                <VisualElement as="td" visualId="components-insights-coverage-tsx-td-327-16" visualInstance={h} key={h} className="p-px">
                  <VisualElement as="div" visualId="components-insights-coverage-tsx-div-328-18" className={cn('h-4 rounded-lg', rota.covers(s.id, date, h) ? 'bg-primary' : 'bg-muted/60')} />
                </VisualElement>
              ))}
            </VisualElement>
          ))}
          <VisualElement as="tr" visualId="components-insights-coverage-tsx-tr-333-10" className="border-t border-border">
            <VisualElement as="td" visualId="components-insights-coverage-tsx-td-334-12" className="pt-1.5 font-semibold">Staff per hour</VisualElement>
            {st.hourly.map((n, i) => (
              <VisualElement as="td" visualId="components-insights-coverage-tsx-td-336-14" visualInstance={i} key={i} className="p-px pt-1.5">
                <VisualElement as="div" visualId="components-insights-coverage-tsx-div-337-16"
                  className="grid h-6 place-items-center rounded-lg font-mono text-xs font-semibold tabular-nums"
                  style={{ backgroundColor: `hsl(var(--chart-1) / ${0.12 + (n / max) * 0.75})` }}
                >
                  {n}
                </VisualElement>
              </VisualElement>
            ))}
          </VisualElement>
        </VisualElement>
      </VisualElement>
      {people.length === 0 && (
        <VisualElement as="p" visualId="components-insights-coverage-tsx-p-349-8" className="py-4 text-center text-xs text-muted-foreground">Nobody is rostered for this day yet.</VisualElement>
      )}
    </VisualElement>
  );
}

function Relief({
  date,
  filter,
  rota,
}: {
  date: string;
  filter: DeptGroupFilter;
  rota: ReturnType<typeof useMonthRota>['rota'];
}) {
  const working = rota.data.codes.filter(c => c.isWorkingShift);
  const [code, setCode] = useState(working[0]?.code ?? '');
  const [eligibleOnly, setEligibleOnly] = useState(false);
  const [q, setQ] = useState('');

  const assign = useRosterMutation(
    (staffId: string) => saveEntries({ data: { entries: [{ staffId, date, code }] } }),
    'Relief assigned',
  );
  const rawList = code ? rota.reliefCandidates(date, filter, code) : [];
  const eligibleCount = rawList.filter(c => c.eligible).length;
  const list = rawList.filter(c => {
    if (eligibleOnly && !c.eligible) return false;
    if (
      q.trim() &&
      !c.staff.name.toLowerCase().includes(q.trim().toLowerCase()) &&
      !c.staff.department.toLowerCase().includes(q.trim().toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  return (
    <VisualElement as="div" visualId="components-insights-coverage-tsx-div-388-4" className="rounded-lg border border-border bg-card p-4">
      <VisualElement as="div" visualId="components-insights-coverage-tsx-div-389-6" className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <VisualElement as="h2" visualId="components-insights-coverage-tsx-h2-390-8" className="text-xs font-semibold">
          Relief candidates · {shortDate(date)} ({eligibleCount} eligible)
        </VisualElement>
        <VisualElement as="div" visualId="components-insights-coverage-tsx-div-393-8" className="flex flex-wrap items-center gap-2">
          <VisualElement as="div" visualId="components-insights-coverage-tsx-div-394-10" className="flex h-11 items-center gap-2 rounded-full border border-border px-3">
            <Switch id="eligible-only" checked={eligibleOnly} onCheckedChange={setEligibleOnly} />
            <VisualElement as={Label} visualId="components-insights-coverage-tsx-Label-396-12" htmlFor="eligible-only" className="cursor-pointer text-xs font-normal text-muted-foreground">
              Eligible only
            </VisualElement>
          </VisualElement>
          <VisualScope visualId="components-insights-coverage-tsx-SearchInput-400-10"><SearchInput value={q} onChange={setQ} placeholder="Search candidate…" className="w-44" /></VisualScope>
          <VisualElement as="div" visualId="components-insights-coverage-tsx-div-401-10" className="flex items-center gap-1.5 text-xs text-muted-foreground">
            Cover shift
            <Select value={code} onValueChange={setCode}>
              <SelectTrigger aria-label="Eligible only" className="h-9 w-36 rounded-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {working.map(c => (
                  <SelectItem key={c.id} value={c.code}>
                    {c.code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </VisualElement>
        </VisualElement>
      </VisualElement>
      <VisualElement as="div" visualId="components-insights-coverage-tsx-div-418-6" className="divide-y divide-border">
        {list.map(c => (
          <VisualElement as="div" visualId="components-insights-coverage-tsx-div-420-10" visualInstance={c.staff.id} key={c.staff.id} className="flex flex-wrap items-center gap-2 py-2 text-xs">
            <VisualElement as="div" visualId="components-insights-coverage-tsx-div-421-12" className="w-32 font-semibold">{c.staff.name}</VisualElement>
            <VisualElement as="div" visualId="components-insights-coverage-tsx-div-422-12" className="w-24 text-muted-foreground">{c.staff.department}</VisualElement>
            <VisualScope visualId="components-insights-coverage-tsx-ShiftChip-423-12"><ShiftChip code={c.current} rota={rota} /></VisualScope>
            <VisualElement as="div" visualId="components-insights-coverage-tsx-div-424-12" className="text-muted-foreground tabular-nums">
              Week → {c.weekDays}/{c.staff.weeklyCapDays}
            </VisualElement>
            {c.eligible ? (
              <VisualScope visualId="components-insights-coverage-tsx-Pill-428-14"><Pill tone="good">Eligible</Pill></VisualScope>
            ) : (
              <VisualElement as="span" visualId="components-insights-coverage-tsx-span-430-14" className="text-destructive">{c.issues.join(' · ')}</VisualElement>
            )}
            <VisualElement as={Button} visualId="components-insights-coverage-tsx-Button-432-12"
              size="sm"
              variant={c.eligible ? 'default' : 'outline'}
              className={cn(
                'ml-auto h-11 sm:h-11 rounded-full px-3 text-xs font-normal',
                !c.eligible && 'border-primary text-primary',
              )}
              disabled={assign.isPending}
              title={assign.isPending ? 'Assigning…' : 'Assign this person to the selected day'}
              onClick={() => assign.mutate(c.staff.id)}
            >
              <UserPlus className="mr-1 h-3 w-3" /> Assign
            </VisualElement>
          </VisualElement>
        ))}
        {list.length === 0 && (
          <VisualElement as="p" visualId="components-insights-coverage-tsx-p-448-10" className="py-3 text-center text-xs text-muted-foreground">
            {rawList.length === 0
              ? 'Everyone in this group is already working or absent.'
              : 'No relief candidates match the current filters.'}
          </VisualElement>
        )}
      </VisualElement>
    </VisualElement>
  );
}
