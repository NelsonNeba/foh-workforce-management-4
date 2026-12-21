import { VisualElement, VisualScope } from '../../components/visual-content';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Fragment, useMemo, useState } from 'react';
import { z } from 'zod';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@project/components/ui/tabs';
import { cn } from '@project/components/lib/utils';
import {
  RouteError,
  DeptGroupTabs,
  ExportMenu,
  PageHeader,
  PageSkeleton,
  Pill,
  RouteMonthNav,
  SearchInput,
  SortableHeader,
  Stat,
  type SortState,
} from '../../components/bits';
import { exportMonthlyTotalsExcel } from '../../lib/export-excel';
import { CoveragePanel } from '../../components/insights-coverage';
import { TeamPanel, overviewQuery, type Period } from '../../components/insights-team';
import { CertWatch, TeamLeaveStrip } from '../../components/team-leave';
import { monthQuery, useMonthRota } from '../../lib/queries';
import {
  groupMatches,
  monthDays,
  monthLabel,
  personMonth,
  shortDate,
  sickDaysInRange,
  sortStaff,
  todayIso,
  weeksTouching,
} from '../../lib/rota';
import { DEPARTMENTS, DEPT_GROUP_FILTERS, GROUPS } from '../../lib/types';

export const Route = createFileRoute('/_app/analytics')({
  validateSearch: z.object({
    month: z.string().optional(),
    tab: z.enum(['overview', 'totals', 'compliance', 'coverage']).optional(),
    days: z.coerce.number().optional(),
    date: z.string().optional(),
    filter: z.enum(DEPT_GROUP_FILTERS).optional(),
    q: z.string().optional(),
    report: z.enum(['Summary', 'Attendance', 'Fatigue']).optional(),
    monthly: z.boolean().optional(),
    issue: z.enum(['cap', 'runs', 'rests']).optional(),
    flaggedOnly: z.boolean().optional(),
  }),
  loaderDeps: ({ search }) => ({
    ym: search.month ?? todayIso().slice(0, 7),
    days: (search.days === 90 ? 90 : 30) as Period,
    overview: (search.tab ?? 'overview') === 'overview',
  }),
  loader: async ({ context, deps }) => {
    // The Overview tab is the default, so its 30/90-day payload is fetched with the page rather
    // than after hydration. The other tabs are month-scoped and already covered by monthQuery.
    const [month] = await Promise.all([
      context.queryClient.ensureQueryData(monthQuery(deps.ym)),
      deps.overview ? context.queryClient.ensureQueryData(overviewQuery(deps.days)) : undefined,
    ]);
    return month;
  },
  head: () => ({ meta: [{ title: 'Insights · D3 FOH' }] }),
  pendingComponent: PageSkeleton,
  errorComponent: RouteError,
  component: AnalyticsPage,
});

type TotalsSortKey =
  | 'name'
  | 'days'
  | 'off'
  | 'vacation'
  | 'leave'
  | 'sick'
  | 'absent'
  | 'ph'
  | 'paidHours'
  | 'avgRest'
  | 'max7Short'
  | 'volatility'
  | 'max14Hours'
  | 'weekendShare'
  | 'closing';
type AuditSortKey = 'name' | 'department' | 'overCapWeeks' | 'maxRun' | 'shortRests' | 'weekend';

function conditionalCellClass(
  kind: 'rest' | 'short7' | 'flip' | 'hrs14' | 'weekend' | 'sick',
  val: number | null,
  minRest: number,
) {
  if (val === null) return '';
  if (kind === 'sick') {
    return val > 0 ? 'bg-danger-subtle font-semibold text-destructive' : '';
  }
  if (kind === 'rest') {
    if (val < minRest) return 'bg-danger-subtle font-semibold text-destructive';
    if (val < minRest + 1.5) return 'bg-warning-subtle/90 font-semibold text-warning';
    return '';
  }
  if (kind === 'short7') {
    if (val >= 2) return 'bg-danger-subtle font-semibold text-destructive';
    if (val === 1) return 'bg-warning-subtle/90 font-semibold text-warning';
    return '';
  }
  if (kind === 'flip') {
    if (val > 0.45) return 'bg-danger-subtle font-semibold text-destructive';
    if (val > 0.25) return 'bg-warning-subtle/90 font-semibold text-warning';
    return '';
  }
  if (kind === 'hrs14') {
    if (val > 110) return 'bg-danger-subtle font-semibold text-destructive';
    if (val > 96) return 'bg-warning-subtle/90 font-semibold text-warning';
    return '';
  }
  if (kind === 'weekend') {
    if (val > 0.65) return 'bg-warning-subtle/90 font-semibold text-warning';
    return '';
  }
  return '';
}

function AnalyticsPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const ym = search.month ?? todayIso().slice(0, 7);
  const tab = search.tab ?? 'overview';
  const period: Period = search.days === 90 ? 90 : 30;
  const filter = search.filter ?? 'All';
  const q = search.q ?? '';
  const issue = search.issue;
  const report = search.report ?? 'Summary';
  const [expanded, setExpanded] = useState<string | null>(null);
  const flaggedOnly = search.flaggedOnly ?? false;

  const [totalsSort, setTotalsSort] = useState<SortState<TotalsSortKey>>(null);
  const [auditSort, setAuditSort] = useState<SortState<AuditSortKey>>(null);

  const { rota, data } = useMonthRota(ym);
  const days = monthDays(ym);
  const weeks = weeksTouching(days);
  const min = data.settings.minRestHours;
  const staff = useMemo(() => sortStaff(rota.staff), [rota.staff]);

  const setSearch = (patch: Partial<typeof search>) =>
    navigate({ to: '.', search: prev => ({ ...prev, ...patch }), replace: true });

  const allRows = useMemo(
    () =>
      staff.map(s => {
        // Sick comes from the episode log as well as the cells - the ledger must agree with the Absence Log.
        const m = { ...personMonth(rota, s, days), sick: sickDaysInRange(rota, s.id, days) };
        const wk = weeks.map(w => rota.weekTotal(s.id, w));
        const overCapWeeks = wk.filter(n => n > s.weeklyCapDays).length;
        const hasComplianceViolation = overCapWeeks > 0 || m.maxRun > data.settings.maxConsecutiveDays || m.shortRests > 0;
        const hasFatigueFlag =
          (m.avgRest !== null && m.avgRest < min) || m.max7Short > 0 || m.volatility > 0.3 || m.max14Hours > 100;
        return { s, m, weeks: wk, overCapWeeks, hasComplianceViolation, hasFatigueFlag };
      }),
    [staff, rota, days, weeks, data.settings.maxConsecutiveDays, min],
  );

  const attention = useMemo(
    () =>
      days
        .filter(d => rota.activeDates.has(d))
        .map(d => rota.day(d))
        .filter(st => st.tooFewManagers || st.belowTarget),
    [days, rota],
  );
  const overCap = allRows.reduce((a, r) => a + r.overCapWeeks, 0);
  const shortRests = allRows.reduce((a, r) => a + r.m.shortRests, 0);
  const longRuns = allRows.filter(r => r.m.maxRun > data.settings.maxConsecutiveDays).length;
  const fatigueCount = allRows.filter(r => r.hasFatigueFlag).length;
  const violationCount = allRows.filter(r => r.hasComplianceViolation).length;

  const owed = useMemo(
    () =>
      staff
        .map(s => ({ s, l: rota.lieu(s.id) }))
        .filter(x => x.l.balance > data.settings.phLieuAlert)
        .sort((a, b) => b.l.balance - a.l.balance),
    [staff, rota, data.settings.phLieuAlert],
  );

  const baseFiltered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return allRows.filter(r => {
      if (!groupMatches(r.s, filter)) return false;
      if (query && !r.s.name.toLowerCase().includes(query) && !r.s.role.toLowerCase().includes(query)) return false;
      if (issue === 'cap' && !r.overCapWeeks) return false;
      if (issue === 'runs' && r.m.maxRun <= data.settings.maxConsecutiveDays) return false;
      if (issue === 'rests' && !r.m.shortRests) return false;
      if (flaggedOnly) {
        return tab === 'totals' ? r.hasFatigueFlag : r.hasComplianceViolation;
      }
      return true;
    });
  }, [allRows, filter, q, flaggedOnly, tab, issue, data.settings.maxConsecutiveDays]);

  const sortedTotals = useMemo(() => {
    if (!totalsSort) return baseFiltered;
    const mul = totalsSort.dir === 'asc' ? 1 : -1;
    return [...baseFiltered].sort((a, b) => {
      if (totalsSort.key === 'name') return a.s.name.localeCompare(b.s.name) * mul;
      if (totalsSort.key === 'avgRest') {
        const av = a.m.avgRest ?? (totalsSort.dir === 'asc' ? Infinity : -Infinity);
        const bv = b.m.avgRest ?? (totalsSort.dir === 'asc' ? Infinity : -Infinity);
        return (av - bv) * mul;
      }
      return (a.m[totalsSort.key] - b.m[totalsSort.key]) * mul;
    });
  }, [baseFiltered, totalsSort]);

  const sortedAudit = useMemo(() => {
    if (!auditSort) return baseFiltered;
    const mul = auditSort.dir === 'asc' ? 1 : -1;
    return [...baseFiltered].sort((a, b) => {
      if (auditSort.key === 'name') return a.s.name.localeCompare(b.s.name) * mul;
      if (auditSort.key === 'department') return a.s.department.localeCompare(b.s.department) * mul;
      if (auditSort.key === 'overCapWeeks') return (a.overCapWeeks - b.overCapWeeks) * mul;
      return (a.m[auditSort.key] - b.m[auditSort.key]) * mul;
    });
  }, [baseFiltered, auditSort]);

  const visibleDepartments = DEPARTMENTS.filter(d => baseFiltered.some(x => x.s.department === d));
  const hasFilters =
    !!issue || filter !== 'All' || q.trim() !== '' || flaggedOnly || totalsSort !== null || auditSort !== null;
  const activeFlagCount = tab === 'totals' ? fatigueCount : violationCount;

  type Row = (typeof allRows)[number];
  const labels: Record<TotalsSortKey | 'flags', string> = {
    name: 'Employee',
    days: 'Days',
    off: 'Off',
    vacation: 'Vacation',
    leave: 'Leave',
    sick: 'Sick',
    absent: 'Absent',
    ph: 'PH',
    paidHours: 'Hours',
    avgRest: 'Avg rest',
    max7Short: '7d short rests',
    volatility: 'Shift-flip',
    max14Hours: '14d max hrs',
    weekendShare: 'Weekend %',
    closing: 'Close / 05:00',
    flags: 'Fatigue flags',
  };
  type Key = keyof typeof labels;
  const views: Record<typeof report, Key[]> = {
    Summary: ['days', 'paidHours', 'off', 'leave', 'sick', 'flags'],
    Attendance: ['days', 'off', 'vacation', 'leave', 'sick', 'absent', 'ph'],
    Fatigue: ['paidHours', 'avgRest', 'max7Short', 'volatility', 'max14Hours', 'weekendShare', 'closing'],
  };
  const keys = views[report];
  const detailKeys = (Object.keys(labels) as Key[]).filter(k => k !== 'name');
  function metric({ m, hasFatigueFlag }: Row, k: Key) {
    if (k === 'flags') return hasFatigueFlag ? <VisualElement as="strong" visualId="routes--app-analytics-tsx-strong-262-47" className="text-destructive">Flagged</VisualElement> : '—';
    if (k === 'name') return null;
    const kind = (
      {
        avgRest: 'rest',
        max7Short: 'short7',
        volatility: 'flip',
        max14Hours: 'hrs14',
        weekendShare: 'weekend',
        sick: 'sick',
      } as const
    )[k as 'avgRest' | 'max7Short' | 'volatility' | 'max14Hours' | 'weekendShare' | 'sick'];
    const tone = kind ? conditionalCellClass(kind, m[k], min) : k === 'absent' && m.absent ? 'text-destructive' : '';
    const value =
      k === 'avgRest'
        ? m.avgRest === null
          ? '—'
          : `${m.avgRest.toFixed(1)}h`
        : k === 'volatility' || k === 'weekendShare'
          ? `${Math.round(m[k] * 100)}%`
          : k === 'closing'
            ? `${m.closing} / ${m.early}`
            : m[k];
    return (
      <VisualElement as="span" visualId="routes--app-analytics-tsx-span-286-6" className={cn('rounded px-1', tone)}>
        {tone.includes('destructive') ? '! ' : tone.includes('warning') ? '△ ' : ''}
        {value}
      </VisualElement>
    );
  }
  function details(row: Row) {
    return (
      <VisualElement as="dl" visualId="routes--app-analytics-tsx-dl-294-6" className="grid grid-cols-2 gap-x-4 gap-y-2 bg-muted/30 p-3 text-xs sm:grid-cols-3 xl:grid-cols-5">
        {detailKeys.map(k => (
          <VisualElement as="div" visualId="routes--app-analytics-tsx-div-296-10" visualInstance={k} key={k} className="flex flex-wrap justify-between gap-1">
            <VisualElement as="dt" visualId="routes--app-analytics-tsx-dt-297-12">{labels[k]}</VisualElement>
            <VisualElement as="dd" visualId="routes--app-analytics-tsx-dd-298-12">{metric(row, k)}</VisualElement>
          </VisualElement>
        ))}
      </VisualElement>
    );
  }
  function renderTotalsRow(row: Row) {
    const id = row.s.id;
    const show = expanded === id;
    return (
      <Fragment key={id}>
        <VisualElement as="tr" visualId="routes--app-analytics-tsx-tr-309-8" className="border-t border-border">
          <VisualElement as="td" visualId="routes--app-analytics-tsx-td-310-10" className="sticky left-0 bg-card px-2">
            <VisualElement as="button" visualId="routes--app-analytics-tsx-button-311-12"
              aria-expanded={show}
              className="min-h-11 text-left font-semibold text-primary sm:min-h-9"
              onClick={() => setExpanded(show ? null : id)}
            >
              {show ? '−' : '+'} {row.s.name} <VisualElement as="span" visualId="routes--app-analytics-tsx-span-316-46" className="font-normal text-muted-foreground">{row.s.department}</VisualElement>
            </VisualElement>
          </VisualElement>
          {keys.map(k => (
            <VisualElement as="td" visualId="routes--app-analytics-tsx-td-320-12" visualInstance={k} key={k} className="px-2 text-right">
              {metric(row, k)}
            </VisualElement>
          ))}
        </VisualElement>
        {show && (
          <VisualElement as="tr" visualId="routes--app-analytics-tsx-tr-326-10">
            <VisualElement as="td" visualId="routes--app-analytics-tsx-td-327-12" colSpan={keys.length + 1}>{details(row)}</VisualElement>
          </VisualElement>
        )}
      </Fragment>
    );
  }
  const goDate = (date: string) => setSearch({ date, month: date.slice(0, 7), tab: 'coverage', monthly: false });
  const frame =
    'max-h-[68dvh] overflow-auto rounded-lg border border-border bg-card print:max-h-none print:overflow-visible [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-muted [&_th:first-child]:left-0 [&_th:first-child]:z-20 [&_td:first-child]:sticky [&_td:first-child]:left-0 [&_td:first-child]:bg-card [&_tbody_tr]:h-9';
  return (
    <VisualElement as="div" visualId="routes--app-analytics-tsx-div-337-4" className="insights min-w-0 [&_button>div>.truncate]:whitespace-normal [&_button>div>.truncate]:normal-case [&_button>div>.truncate]:tracking-normal [&_button>div.flex.h-full]:px-3 [&_h1]:text-[22px] [&_h2]:text-sm [&_button]:touch-manipulation">
      <VisualScope visualId="routes--app-analytics-tsx-PageHeader-338-6"><PageHeader
        title="Insights"
        subtitle={
          tab === 'overview'
            ? `Last ${period} days against the ${period} before it - hours, coverage and absence`
            : tab === 'coverage'
              ? `${monthLabel(ym)} · coverage, hourly staffing and relief`
              : `Monthly hours, fatigue metrics & rule audit - ${monthLabel(ym)}`
        }
        nav={
          tab === 'overview' ? (
            <VisualElement as="div" visualId="routes--app-analytics-tsx-div-349-12" role="group" aria-label="Period" className="flex gap-1">
              {([30, 90] as const).map(d => (
                <VisualElement as="button" visualId="routes--app-analytics-tsx-button-351-16" visualInstance={d}
                  key={d}
                  className="min-h-11 rounded-full px-3 text-xs aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                  aria-pressed={period === d}
                  onClick={() => setSearch({ days: d })}
                >
                  {d}d
                </VisualElement>
              ))}
            </VisualElement>
          ) : (
            <VisualScope visualId="routes--app-analytics-tsx-RouteMonthNav-362-12"><RouteMonthNav ym={ym} /></VisualScope>
          )
        }
        actions={
          tab === 'totals' || tab === 'compliance' ? (
            <VisualScope visualId="routes--app-analytics-tsx-ExportMenu-367-12"><ExportMenu
              items={[{ label: 'Excel - one row per staff member', onSelect: () => exportMonthlyTotalsExcel(rota, ym) }]}
            /></VisualScope>
          ) : undefined
        }
      /></VisualScope>
      <Tabs
        value={tab}
        onValueChange={v => setSearch({ tab: v === 'overview' ? undefined : (v as 'totals' | 'compliance' | 'coverage') })}
      >
        <VisualElement as="div" visualId="routes--app-analytics-tsx-div-377-8" className="mb-2 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <TabsList className="h-auto max-w-full flex-wrap rounded-full border border-border bg-card p-0.5">
            <TabsTrigger
              value="overview"
              className="min-h-11 rounded-full px-1 sm:px-3 text-xs font-normal data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
            >
              Overview
            </TabsTrigger>
            <TabsTrigger
              value="totals"
              className="min-h-11 rounded-full px-1 sm:px-3 text-xs font-normal data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
            >
              Totals
            </TabsTrigger>
            <TabsTrigger
              value="compliance"
              className="min-h-11 rounded-full px-1 sm:px-3 text-xs font-normal data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
            >
              Compliance
              {(attention.length > 0 || violationCount > 0) && (
                <VisualElement as="span" visualId="routes--app-analytics-tsx-span-397-16" className="ml-1.5 rounded-full bg-danger-subtle px-1.5 py-0.5 text-xs font-semibold text-destructive">
                  {attention.length + violationCount}
                </VisualElement>
              )}
            </TabsTrigger>
            <TabsTrigger
              value="coverage"
              className="min-h-11 rounded-full px-1 sm:px-3 text-xs font-normal data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
            >
              Coverage
            </TabsTrigger>
          </TabsList>

          {tab !== 'overview' && (
            <VisualElement as="div" visualId="routes--app-analytics-tsx-div-411-12" className="flex flex-wrap items-center gap-2">
              <VisualScope visualId="routes--app-analytics-tsx-DeptGroupTabs-412-14"><DeptGroupTabs value={filter} onChange={v => setSearch({ filter: v === 'All' ? undefined : v })} /></VisualScope>
              {(tab === 'totals' || tab === 'compliance') && (
                <>
                  <VisualScope visualId="routes--app-analytics-tsx-SearchInput-415-18"><SearchInput
                    value={q}
                    onChange={v => setSearch({ q: v || undefined })}
                    placeholder="Search name or role…"
                  /></VisualScope>
                  <VisualElement as={Button} visualId="routes--app-analytics-tsx-Button-420-18"
                    type="button"
                    variant="outline"
                    aria-pressed={flaggedOnly}
                    onClick={() => setSearch({ issue: undefined, flaggedOnly: !flaggedOnly ? true : undefined })}
                    className={cn(
                      'min-h-11 rounded-full px-3.5 text-xs font-normal',
                      activeFlagCount > 0
                        ? 'border-destructive text-destructive hover:bg-destructive/5'
                        : 'border-primary text-primary hover:bg-primary/5',
                      flaggedOnly && 'bg-destructive/10 font-semibold',
                    )}
                  >
                    <AlertTriangle className="mr-1.5 h-3.5 w-3.5" />
                    {tab === 'totals' ? `Fatigue flags (${fatigueCount})` : `Violations only (${violationCount})`}
                  </VisualElement>
                  {hasFilters && (
                    <VisualElement as={Button} visualId="routes--app-analytics-tsx-Button-437-20"
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        setTotalsSort(null);
                        setAuditSort(null);
                        setSearch({ issue: undefined, filter: undefined, q: undefined, flaggedOnly: undefined });
                      }}
                      className="min-h-11 rounded-full px-1 text-xs font-normal text-primary hover:bg-primary/5 sm:min-h-9 sm:px-3"
                    >
                      Reset ({baseFiltered.length}/{allRows.length})
                    </VisualElement>
                  )}
                </>
              )}
            </VisualElement>
          )}
        </VisualElement>

        {(tab === 'totals' || tab === 'compliance') && (
          <>
            <VisualElement as="div" visualId="routes--app-analytics-tsx-div-458-12" className="mb-2 grid grid-cols-2 gap-2 md:grid-cols-4">
              <VisualElement as="button" visualId="routes--app-analytics-tsx-button-459-14"
                className="text-left"
                onClick={() => {
                  if (attention.length) goDate(attention[0].date);
                  else setSearch({ tab: 'coverage', monthly: true });
                }}
              >
                <VisualScope visualId="routes--app-analytics-tsx-Stat-466-16"><Stat
                  label="Days to review"
                  value={attention.length}
                  hint="Venue · cover or managers"
                  tone={attention.length ? 'bad' : undefined}
                /></VisualScope>
              </VisualElement>
              {(
                [
                  ['cap', 'Weeks over cap', overCap],
                  ['runs', `Runs over ${data.settings.maxConsecutiveDays} days`, longRuns],
                  ['rests', 'Short rests', shortRests],
                ] as const
              ).map(([id, label, value]) => (
                <VisualElement as="button" visualId="routes--app-analytics-tsx-button-480-16" visualInstance={id}
                  key={id}
                  aria-pressed={issue === id}
                  className="rounded-lg text-left aria-pressed:ring-2 aria-pressed:ring-primary"
                  onClick={() =>
                    setSearch({
                      issue: issue === id ? undefined : id,
                      flaggedOnly: undefined,
                    })
                  }
                >
                  <VisualScope visualId="routes--app-analytics-tsx-Stat-491-18"><Stat
                    label={label}
                    value={value}
                    hint={
                      id === 'rests'
                        ? `Under ${min}h · all staff`
                        : id === 'runs'
                          ? 'People · all staff'
                          : 'Person-weeks · all staff'
                    }
                    tone={value ? 'bad' : undefined}
                  /></VisualScope>
                </VisualElement>
              ))}
            </VisualElement>
            <VisualElement as="details" visualId="routes--app-analytics-tsx-details-506-12" className="mb-2 text-xs">
              <VisualElement as="summary" visualId="routes--app-analytics-tsx-summary-507-14" className="cursor-pointer py-3">
                Normal · <VisualElement as="span" visualId="routes--app-analytics-tsx-span-508-25" className="text-warning">△ Watch</VisualElement> · <VisualElement as="span" visualId="routes--app-analytics-tsx-span-508-73" className="text-destructive">! Breach</VisualElement> ·
                Thresholds ⓘ
              </VisualElement>
              <VisualElement as="div" visualId="routes--app-analytics-tsx-div-511-14" className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground print:hidden">
                <VisualElement as="span" visualId="routes--app-analytics-tsx-span-512-16" className="font-semibold uppercase tracking-wider text-foreground">Conditional highlights:</VisualElement>
                <VisualElement as="span" visualId="routes--app-analytics-tsx-span-513-16" className="inline-flex items-center gap-1.5">
                  <VisualElement as="span" visualId="routes--app-analytics-tsx-span-514-18" className="inline-block h-3.5 w-5 rounded-lg bg-success-subtle border border-success-border" /> Safe
                  rest / 0 short rests
                </VisualElement>
                <VisualElement as="span" visualId="routes--app-analytics-tsx-span-517-16" className="inline-flex items-center gap-1.5">
                  <VisualElement as="span" visualId="routes--app-analytics-tsx-span-518-18" className="inline-block h-3.5 w-5 rounded-lg bg-warning-subtle border border-warning-border" /> Watch
                  / elevated (&lt;+{1.5}h rest, &gt;96–110h/14d, &gt;25% flip, &gt;65% wknd)
                </VisualElement>
                <VisualElement as="span" visualId="routes--app-analytics-tsx-span-521-16" className="inline-flex items-center gap-1.5">
                  <VisualElement as="span" visualId="routes--app-analytics-tsx-span-522-18" className="inline-block h-3.5 w-5 rounded-lg bg-danger-subtle border border-danger-border" /> Breach (&lt;{min}h
                  rest, 2+ short rests, &gt;110h/14d, &gt;45% flip)
                </VisualElement>
              </VisualElement>
              <VisualElement as="p" visualId="routes--app-analytics-tsx-p-526-14">
                Fatigue filter: average rest below {min}h, any 7-day short rest, shift-flip above 30% or more than 100 hours
                in 14 days. Leave excludes vacation. Sick and unauthorised absence are highlighted separately.
              </VisualElement>
            </VisualElement>
          </>
        )}
        <TabsContent value="overview" className="mt-0">
          <VisualScope visualId="routes--app-analytics-tsx-TeamPanel-534-10"><TeamPanel
            days={period}
            open={(target, date) => {
              if (target === 'cover') {
                goDate(date ?? todayIso());
                return;
              }
              setTotalsSort(null);
              setSearch({
                month: todayIso().slice(0, 7),
                issue: undefined,
                q: undefined,
                filter: undefined,
                tab: 'totals',
                report: target === 'rest' ? 'Fatigue' : 'Summary',
                flaggedOnly: target === 'rest',
              });
            }}
          /></VisualScope>
        </TabsContent>
        <TabsContent value="coverage" className="mt-0">
          <VisualScope visualId="routes--app-analytics-tsx-CoveragePanel-555-10"><CoveragePanel
            ym={ym}
            monthly={search.monthly ?? false}
            changeMode={monthly => setSearch({ monthly })}
            filter={filter}
            date={search.date}
            onDate={goDate}
          /></VisualScope>
        </TabsContent>

        {/* TAB 1: TOTALS & FATIGUE */}
        <TabsContent value="totals" className="mt-0 text-xs tabular-nums">
          <VisualElement as="div" visualId="routes--app-analytics-tsx-div-567-10" className="mb-2 flex gap-1">
            {(Object.keys(views) as (typeof report)[]).map(v => (
              <VisualElement as="button" visualId="routes--app-analytics-tsx-button-569-14" visualInstance={v}
                key={v}
                className="min-h-11 rounded-full px-3 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                aria-pressed={v === report}
                onClick={() => {
                  setTotalsSort(null);
                  setSearch({ report: v });
                }}
              >
                {v}
              </VisualElement>
            ))}
          </VisualElement>
          {!sortedTotals.length ? (
            <VisualElement as="p" visualId="routes--app-analytics-tsx-p-583-12">No staff match the current filters.</VisualElement>
          ) : (
            <>
              <VisualElement as="div" visualId="routes--app-analytics-tsx-div-586-14" className="divide-y rounded-lg border bg-card md:hidden print:hidden">
                {sortedTotals.map(row => (
                  <VisualElement as="details" visualId="routes--app-analytics-tsx-details-588-18" visualInstance={row.s.id} key={row.s.id}>
                    <VisualElement as="summary" visualId="routes--app-analytics-tsx-summary-589-20" className="cursor-pointer p-3">
                      <VisualElement as="strong" visualId="routes--app-analytics-tsx-strong-590-22">{row.s.name}</VisualElement> · {row.s.department}
                      <VisualElement as="span" visualId="routes--app-analytics-tsx-span-591-22" className="mt-1 flex flex-wrap gap-2">
                        {keys.map(k => (
                          <VisualElement as="span" visualId="routes--app-analytics-tsx-span-593-26" visualInstance={k} key={k}>
                            {labels[k]} {metric(row, k)}
                          </VisualElement>
                        ))}
                      </VisualElement>
                    </VisualElement>
                    {details(row)}
                  </VisualElement>
                ))}
              </VisualElement>
              <VisualElement as="div" visualId="routes--app-analytics-tsx-div-603-14" className={cn(frame, 'hidden md:block print:block')}>
                <VisualElement as="table" visualId="routes--app-analytics-tsx-table-604-16" className="w-full border-separate border-spacing-0">
                  <VisualElement as="thead" visualId="routes--app-analytics-tsx-thead-605-18">
                    <VisualElement as="tr" visualId="routes--app-analytics-tsx-tr-606-20">
                      <VisualScope visualId="routes--app-analytics-tsx-SortableHeader-607-22"><SortableHeader
                        label="Employee"
                        sortKey="name"
                        sort={totalsSort}
                        onSort={setTotalsSort}
                        align="left"
                        defaultDir="asc"
                      /></VisualScope>
                      {keys.map(k =>
                        k === 'flags' ? (
                          <VisualElement as="th" visualId="routes--app-analytics-tsx-th-617-26" visualInstance={k} key={k} className="px-2 text-right">
                            Flags
                          </VisualElement>
                        ) : (
                          <VisualScope visualId="routes--app-analytics-tsx-SortableHeader-621-26" key={k} visualInstance={k}><SortableHeader
                            key={k}
                            label={labels[k]}
                            sortKey={k}
                            sort={totalsSort}
                            onSort={setTotalsSort}
                            align="right"
                            defaultDir={k === 'avgRest' ? 'asc' : 'desc'}
                          /></VisualScope>
                        ),
                      )}
                    </VisualElement>
                  </VisualElement>
                  <VisualElement as="tbody" visualId="routes--app-analytics-tsx-tbody-634-18">
                    {totalsSort
                      ? sortedTotals.map(renderTotalsRow)
                      : visibleDepartments.map(dep => {
                          const rows = baseFiltered.filter(r => r.s.department === dep);
                          return (
                            <Fragment key={dep}>
                              {rows.map(renderTotalsRow)}
                              <VisualElement as="tr" visualId="routes--app-analytics-tsx-tr-642-30" className="bg-muted font-semibold">
                                <VisualElement as="td" visualId="routes--app-analytics-tsx-td-643-32" className="px-2">
                                  {dep} total ({rows.length})
                                </VisualElement>
                                {keys.map(k => (
                                  <VisualElement as="td" visualId="routes--app-analytics-tsx-td-647-34" visualInstance={k} key={k} className="px-3 text-right">
                                    {k === 'flags'
                                      ? rows.filter(r => r.hasFatigueFlag).length
                                      : k === 'name' ||
                                          [
                                            'avgRest',
                                            'max7Short',
                                            'volatility',
                                            'max14Hours',
                                            'weekendShare',
                                            'closing',
                                          ].includes(k)
                                        ? '—'
                                        : Number(rows.reduce((n, r) => n + (r.m[k] ?? 0), 0).toFixed(2))}
                                  </VisualElement>
                                ))}
                              </VisualElement>
                            </Fragment>
                          );
                        })}
                  </VisualElement>
                </VisualElement>
              </VisualElement>
            </>
          )}
        </TabsContent>
        <TabsContent value="compliance" className="mt-0 space-y-2">
          <VisualElement as="section" visualId="routes--app-analytics-tsx-section-674-10" className={frame}>
            <VisualElement as="h2" visualId="routes--app-analytics-tsx-h2-675-12" className="border-b border-border px-4 py-2.5 text-xs font-semibold">
              Compliance audit - weekly days vs cap
            </VisualElement>
            <VisualElement as="table" visualId="routes--app-analytics-tsx-table-678-12" className="w-full min-w-[760px] border-separate border-spacing-0 text-xs">
              <VisualElement as="thead" visualId="routes--app-analytics-tsx-thead-679-14" className="bg-muted text-xs text-muted-foreground">
                <VisualElement as="tr" visualId="routes--app-analytics-tsx-tr-680-16" className="text-left">
                  <VisualScope visualId="routes--app-analytics-tsx-SortableHeader-681-18"><SortableHeader
                    label="Name"
                    sortKey="name"
                    sort={auditSort}
                    onSort={setAuditSort}
                    defaultDir="asc"
                    align="left"
                    className="px-3"
                  /></VisualScope>
                  <VisualScope visualId="routes--app-analytics-tsx-SortableHeader-690-18"><SortableHeader
                    label="Dept"
                    sortKey="department"
                    sort={auditSort}
                    onSort={setAuditSort}
                    defaultDir="asc"
                    align="left"
                  /></VisualScope>
                  {weeks.map(w => (
                    <VisualElement as="th" visualId="routes--app-analytics-tsx-th-699-20" visualInstance={w} key={w} className="px-2 text-center font-semibold">
                      Wk {shortDate(w).slice(4)}
                    </VisualElement>
                  ))}
                  <VisualScope visualId="routes--app-analytics-tsx-SortableHeader-703-18"><SortableHeader label="Over-cap wks" sortKey="overCapWeeks" sort={auditSort} onSort={setAuditSort} /></VisualScope>
                  <VisualScope visualId="routes--app-analytics-tsx-SortableHeader-704-18"><SortableHeader label="Peak run" sortKey="maxRun" sort={auditSort} onSort={setAuditSort} /></VisualScope>
                  <VisualScope visualId="routes--app-analytics-tsx-SortableHeader-705-18"><SortableHeader label="Short rests" sortKey="shortRests" sort={auditSort} onSort={setAuditSort} /></VisualScope>
                  <VisualScope visualId="routes--app-analytics-tsx-SortableHeader-706-18"><SortableHeader label="Weekend shifts" sortKey="weekend" sort={auditSort} onSort={setAuditSort} /></VisualScope>
                </VisualElement>
              </VisualElement>
              <VisualElement as="tbody" visualId="routes--app-analytics-tsx-tbody-709-14">
                {sortedAudit.length === 0 ? (
                  <VisualElement as="tr" visualId="routes--app-analytics-tsx-tr-711-18">
                    <VisualElement as="td" visualId="routes--app-analytics-tsx-td-712-20" colSpan={weeks.length + 6} className="px-6 py-6 text-center text-xs text-muted-foreground">
                      No staff match the current audit filters.
                    </VisualElement>
                  </VisualElement>
                ) : (
                  sortedAudit.map(({ s, m, weeks: wk, overCapWeeks }) => (
                    <VisualElement as="tr" visualId="routes--app-analytics-tsx-tr-718-20" visualInstance={s.id} key={s.id} className="border-t border-border hover:bg-muted/20">
                      <VisualElement as="td" visualId="routes--app-analytics-tsx-td-719-22" className="px-3 py-1.5 font-semibold">{s.name}</VisualElement>
                      <VisualElement as="td" visualId="routes--app-analytics-tsx-td-720-22" className="text-xs text-muted-foreground">{s.department}</VisualElement>
                      {wk.map((n, i) => (
                        <VisualElement as="td" visualId="routes--app-analytics-tsx-td-722-24" visualInstance={i}
                          key={i}
                          className={cn(
                            'px-2 text-center font-mono tabular-nums',
                            n > s.weeklyCapDays
                              ? 'bg-danger-subtle font-semibold text-destructive'
                              : n === s.weeklyCapDays
                                ? 'bg-warning-subtle/80 text-warning'
                                : '',
                          )}
                        >
                          {n > s.weeklyCapDays ? '! ' : n === s.weeklyCapDays ? '△ ' : ''}
                          {n}/{s.weeklyCapDays}
                        </VisualElement>
                      ))}
                      <VisualElement as="td" visualId="routes--app-analytics-tsx-td-737-22"
                        className={cn(
                          'px-2 text-center font-mono tabular-nums',
                          overCapWeeks > 0 ? 'bg-danger-subtle font-semibold text-destructive' : '',
                        )}
                      >
                        {overCapWeeks}
                      </VisualElement>
                      <VisualElement as="td" visualId="routes--app-analytics-tsx-td-745-22"
                        className={cn(
                          'px-2 text-center font-mono tabular-nums',
                          m.maxRun > data.settings.maxConsecutiveDays
                            ? 'bg-danger-subtle font-semibold text-destructive'
                            : m.maxRun === data.settings.maxConsecutiveDays
                              ? 'bg-warning-subtle/90 font-semibold text-warning'
                              : '',
                        )}
                      >
                        {m.maxRun}
                      </VisualElement>
                      <VisualElement as="td" visualId="routes--app-analytics-tsx-td-757-22"
                        className={cn(
                          'px-2 text-center font-mono tabular-nums',
                          conditionalCellClass('short7', m.shortRests, min),
                        )}
                      >
                        {m.shortRests}
                      </VisualElement>
                      <VisualElement as="td" visualId="routes--app-analytics-tsx-td-765-22"
                        className={cn(
                          'px-2 text-center font-mono tabular-nums',
                          m.weekend >= 6 && 'bg-warning-subtle/90 font-semibold text-warning',
                        )}
                      >
                        {m.weekend}
                      </VisualElement>
                    </VisualElement>
                  ))
                )}
              </VisualElement>
            </VisualElement>
          </VisualElement>

          <VisualScope visualId="routes--app-analytics-tsx-TeamLeaveStrip-780-10"><TeamLeaveStrip rota={rota} days={days} /></VisualScope>
          <VisualScope visualId="routes--app-analytics-tsx-CertWatch-781-10"><CertWatch staff={staff} /></VisualScope>
          <VisualElement as="details" visualId="routes--app-analytics-tsx-details-782-10" open={attention.length > 0} className="overflow-auto rounded-lg border border-border bg-card">
            <VisualElement as="summary" visualId="routes--app-analytics-tsx-summary-783-12" className="cursor-pointer px-3 py-3 text-sm font-semibold">
              Days needing attention · {attention.length}
            </VisualElement>
            {attention.length === 0 ? (
              <VisualElement as="p" visualId="routes--app-analytics-tsx-p-787-14" className="p-4 text-center text-xs text-muted-foreground">
                Every rostered day has a manager and meets minimum cover.
              </VisualElement>
            ) : (
              <VisualElement as="table" visualId="routes--app-analytics-tsx-table-791-14" className="w-full text-xs">
                <VisualElement as="thead" visualId="routes--app-analytics-tsx-thead-792-16" className="text-left text-xs text-muted-foreground">
                  <VisualElement as="tr" visualId="routes--app-analytics-tsx-tr-793-18">
                    <VisualElement as="th" visualId="routes--app-analytics-tsx-th-794-20" className="px-4 py-2 font-semibold">Date</VisualElement>
                    <VisualElement as="th" visualId="routes--app-analytics-tsx-th-795-20">On duty</VisualElement>
                    <VisualElement as="th" visualId="routes--app-analytics-tsx-th-796-20">Target</VisualElement>
                    <VisualElement as="th" visualId="routes--app-analytics-tsx-th-797-20">Gap</VisualElement>
                    <VisualElement as="th" visualId="routes--app-analytics-tsx-th-798-20">Managers</VisualElement>
                    <VisualElement as="th" visualId="routes--app-analytics-tsx-th-799-20">Issue</VisualElement>
                  </VisualElement>
                </VisualElement>
                <VisualElement as="tbody" visualId="routes--app-analytics-tsx-tbody-802-16">
                  {attention.map(st => (
                    <VisualElement as="tr" visualId="routes--app-analytics-tsx-tr-804-20" visualInstance={st.date} key={st.date} className="border-t border-border">
                      <VisualElement as="td" visualId="routes--app-analytics-tsx-td-805-22" className="px-4 py-1.5 font-semibold">
                        <VisualElement as="button" visualId="routes--app-analytics-tsx-button-806-24" className="min-h-11 text-primary" onClick={() => goDate(st.date)}>
                          {shortDate(st.date)}
                        </VisualElement>
                      </VisualElement>
                      <VisualElement as="td" visualId="routes--app-analytics-tsx-td-810-22" className="font-mono tabular-nums">{st.onDuty}</VisualElement>
                      <VisualElement as="td" visualId="routes--app-analytics-tsx-td-811-22" className="font-mono tabular-nums">{st.target}</VisualElement>
                      <VisualElement as="td" visualId="routes--app-analytics-tsx-td-812-22"
                        className={cn(
                          'font-mono tabular-nums',
                          st.gap < 0 ? 'bg-danger-subtle font-semibold text-destructive' : '',
                        )}
                      >
                        {st.gap}
                      </VisualElement>
                      <VisualElement as="td" visualId="routes--app-analytics-tsx-td-820-22"
                        className={cn(
                          'font-mono tabular-nums',
                          st.tooFewManagers && 'bg-danger-subtle font-semibold text-destructive',
                        )}
                      >
                        {st.mod.length}
                      </VisualElement>
                      <VisualElement as="td" visualId="routes--app-analytics-tsx-td-828-22" className="space-x-1">
                        {st.tooFewManagers && <VisualScope visualId="routes--app-analytics-tsx-Pill-829-46"><Pill tone="bad">0 managers</Pill></VisualScope>}
                        {st.belowTarget && <VisualScope visualId="routes--app-analytics-tsx-Pill-830-43"><Pill tone="warn">Below cover</Pill></VisualScope>}
                      </VisualElement>
                    </VisualElement>
                  ))}
                </VisualElement>
              </VisualElement>
            )}
          </VisualElement>

          <VisualElement as="div" visualId="routes--app-analytics-tsx-div-839-10" className="grid gap-4 lg:grid-cols-2">
            <VisualElement as="details" visualId="routes--app-analytics-tsx-details-840-12" open={owed.length > 0} className="overflow-auto rounded-lg border border-border bg-card">
              <VisualElement as="summary" visualId="routes--app-analytics-tsx-summary-841-14" className="cursor-pointer px-3 py-3 text-sm font-semibold">
                PH lieu owed above {data.settings.phLieuAlert.toFixed(1)} days · {owed.length}
              </VisualElement>
              {owed.length === 0 ? (
                <VisualElement as="p" visualId="routes--app-analytics-tsx-p-845-16" className="p-4 text-center text-xs text-muted-foreground">No one is over the alert threshold.</VisualElement>
              ) : (
                <VisualElement as="ul" visualId="routes--app-analytics-tsx-ul-847-16" className="divide-y divide-border">
                  {owed.map(o => (
                    <VisualElement as="li" visualId="routes--app-analytics-tsx-li-849-20" visualInstance={o.s.id} key={o.s.id} className="flex justify-between px-4 py-2 text-xs">
                      <VisualElement as="span" visualId="routes--app-analytics-tsx-span-850-22" className="font-semibold">{o.s.name}</VisualElement>
                      <VisualElement as="span" visualId="routes--app-analytics-tsx-span-851-22" className="font-mono tabular-nums text-destructive">{o.l.balance.toFixed(1)} days</VisualElement>
                    </VisualElement>
                  ))}
                </VisualElement>
              )}
            </VisualElement>
            <VisualElement as="details" visualId="routes--app-analytics-tsx-details-857-12" className="overflow-auto rounded-lg border border-border bg-card">
              <VisualElement as="summary" visualId="routes--app-analytics-tsx-summary-858-14" className="cursor-pointer px-3 py-3 text-sm font-semibold">
                Department group breakdown · {GROUPS.length}
              </VisualElement>
              <VisualElement as="table" visualId="routes--app-analytics-tsx-table-861-14" className="w-full text-xs">
                <VisualElement as="thead" visualId="routes--app-analytics-tsx-thead-862-16" className="text-left text-xs text-muted-foreground">
                  <VisualElement as="tr" visualId="routes--app-analytics-tsx-tr-863-18">
                    <VisualElement as="th" visualId="routes--app-analytics-tsx-th-864-20" className="px-4 py-2 font-semibold">Group</VisualElement>
                    <VisualElement as="th" visualId="routes--app-analytics-tsx-th-865-20">Staff</VisualElement>
                    <VisualElement as="th" visualId="routes--app-analytics-tsx-th-866-20">Days worked</VisualElement>
                    <VisualElement as="th" visualId="routes--app-analytics-tsx-th-867-20">Sick days</VisualElement>
                    <VisualElement as="th" visualId="routes--app-analytics-tsx-th-868-20">Short rests</VisualElement>
                  </VisualElement>
                </VisualElement>
                <VisualElement as="tbody" visualId="routes--app-analytics-tsx-tbody-871-16">
                  {GROUPS.map(g => {
                    const r = allRows.filter(x => x.s.filterGroup === g);
                    const totalSick = r.reduce((a, x) => a + x.m.sick, 0);
                    const totalShort = r.reduce((a, x) => a + x.m.shortRests, 0);
                    return (
                      <VisualElement as="tr" visualId="routes--app-analytics-tsx-tr-877-22" visualInstance={g} key={g} className="border-t border-border">
                        <VisualElement as="td" visualId="routes--app-analytics-tsx-td-878-24" className="px-4 py-1.5 font-semibold">{g}</VisualElement>
                        <VisualElement as="td" visualId="routes--app-analytics-tsx-td-879-24" className="font-mono tabular-nums">{r.length}</VisualElement>
                        <VisualElement as="td" visualId="routes--app-analytics-tsx-td-880-24" className="font-mono tabular-nums">{r.reduce((a, x) => a + x.m.days, 0)}</VisualElement>
                        <VisualElement as="td" visualId="routes--app-analytics-tsx-td-881-24"
                          className={cn(
                            'font-mono tabular-nums',
                            totalSick > 0 && 'bg-danger-subtle font-semibold text-destructive',
                          )}
                        >
                          {totalSick}
                        </VisualElement>
                        <VisualElement as="td" visualId="routes--app-analytics-tsx-td-889-24"
                          className={cn(
                            'font-mono tabular-nums',
                            totalShort > 0 && 'bg-danger-subtle font-semibold text-destructive',
                          )}
                        >
                          {totalShort}
                        </VisualElement>
                      </VisualElement>
                    );
                  })}
                </VisualElement>
              </VisualElement>
            </VisualElement>
          </VisualElement>
        </TabsContent>
      </Tabs>
    </VisualElement>
  );
}
