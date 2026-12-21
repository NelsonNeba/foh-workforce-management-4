import { VisualElement, VisualScope } from '../../components/visual-content';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { Fragment, useCallback, useMemo, useState } from 'react';
import { z } from 'zod';
import { AlertTriangle, CalendarCheck2, SlidersHorizontal, X } from 'lucide-react';
import { format } from 'date-fns';
import { Button } from '@project/components/ui/button';
import { Calendar } from '@project/components/ui/calendar';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@project/components/ui/sheet';
import { cn } from '@project/components/lib/utils';
import {
  RouteError,
  DeptGroupTabs,
  PageHeader,
  PageSkeleton,
  ExportMenu,
  OptionTiles,
  SearchInput,
  SectionFilter,
  WeekNav,
} from '../../components/bits';
import { exportWeeklyRosterExcel } from '../../lib/export-excel';
import { rosterQuery, visualLayoutQuery } from '../../lib/queries';
import {
  addDays,
  DOW,
  dow,
  groupMatches,
  mondayOf,
  Rota,
  shortDate,
  sortStaff,
  todayIso,
  sortBySection,
  rosterSegments,
  sectionedDepartments,
} from '../../lib/rota';
import { DEPARTMENTS, DEPT_GROUP_FILTERS, VENUE_NAME, type Staff } from '../../lib/types';

const weekQuery = (w: string) => rosterQuery(addDays(w, -14), addDays(w, 7));

export const Route = createFileRoute('/_app/weekly')({
  validateSearch: z.object({
    week: z.string().optional(),
    filter: z.enum(DEPT_GROUP_FILTERS).optional(),
    section: z.enum(['Opening', 'Closing']).optional(),
    q: z.string().optional(),
    issuesOnly: z.boolean().optional(),
  }),
  loaderDeps: ({ search }) => ({ week: mondayOf(search.week ?? todayIso()) }),
  loader: ({ context, deps }) => context.queryClient.query(weekQuery(deps.week)),
  head: () => ({ meta: [{ title: 'Weekly Roster · D3 FOH' }] }),
  pendingComponent: PageSkeleton,
  errorComponent: RouteError,
  component: WeeklyPage,
});

function WeeklyPage() {
  const search = Route.useSearch();
  const today = todayIso();
  const thisWeek = mondayOf(today);
  const week = mondayOf(search.week ?? today);
  const filter = search.filter ?? 'All';
  const section = search.section;
  const q = search.q ?? '';
  const issuesOnly = search.issuesOnly ?? false;

  const navigate = useNavigate();
  const [weekOpen, setWeekOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { data } = useSuspenseQuery(weekQuery(week));
  const { data: visualLayout } = useQuery(visualLayoutQuery('weekly-roster'));
  const visualBlocks = visualLayout?.blocks ?? ['toolbar', 'roster'];
  const rota = useMemo(() => new Rota(data), [data]);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));

  const setSearch = (patch: Partial<typeof search>) =>
    navigate({ to: '.', search: prev => ({ ...prev, ...patch }), replace: true });

  const go = (n: number) => navigate({ to: '.', search: prev => ({ ...prev, week: addDays(week, n * 7) }) });

  const hasWeeklyIssue = useCallback(
    (s: Staff) =>
      days.some(d => {
        const f = rota.flags(s, d);
        return f.longRun || f.shortRest || f.overCap || f.missing;
      }),
    [days, rota],
  );

  const allStaff = sortBySection(sortStaff(rota.staff), rota, days);
  const flaggedCount = useMemo(() => allStaff.filter(hasWeeklyIssue).length, [allStaff, hasWeeklyIssue]);

  const visibleStaff = useMemo(() => {
    const query = q.trim().toLowerCase();
    return allStaff.filter(s => {
      if (!groupMatches(s, filter)) return false;
      if (section && rota.section(s.id, days) !== section) return false;
      if (query && !s.name.toLowerCase().includes(query) && !s.role.toLowerCase().includes(query)) return false;
      if (issuesOnly && !hasWeeklyIssue(s)) return false;
      return true;
    });
  }, [allStaff, filter, q, issuesOnly, hasWeeklyIssue]);

  const sectioned = useMemo(() => sectionedDepartments(rota.staff, rota, days, DEPARTMENTS), [rota, days]);
  const segments = useMemo(
    () => rosterSegments(visibleStaff, rota, days, DEPARTMENTS, section, sectioned),
    [visibleStaff, rota, days, section],
  );
  const hasFilters = filter !== 'All' || q.trim() !== '' || issuesOnly;
  const activeFilterCount = (filter !== 'All' ? 1 : 0) + (section ? 1 : 0);

  return (
    <VisualElement as="div" visualId="routes--app-weekly-tsx-div-106-4" className="flex flex-col">
      <VisualScope visualId="routes--app-weekly-tsx-PageHeader-107-6"><PageHeader
        title="Weekly Roster"
        subtitle={`${VENUE_NAME} · Week of ${shortDate(week)} – ${shortDate(days[6])}`}
        nav={<VisualScope visualId="routes--app-weekly-tsx-WeekNav-111-10"><WeekNav week={week} onChange={w2 => navigate({ to: '.', search: prev => ({ ...prev, week: w2 }) })} onPick={() => setWeekOpen(true)} /></VisualScope>}
        actions={
          <>
            {week !== thisWeek && (
              <VisualElement as={Button} visualId="routes--app-weekly-tsx-Button-138-14"
                variant="outline"
                onClick={() => navigate({ to: '.', search: prev => ({ ...prev, week: thisWeek }) })}
                className="h-11 rounded-full border-primary bg-card px-3.5 text-xs font-normal text-primary hover:bg-primary/5 sm:h-9"
              >
                <CalendarCheck2 className="mr-1.5 h-3.5 w-3.5" /> This week
              </VisualElement>
            )}
            <VisualScope visualId="routes--app-weekly-tsx-ExportMenu-146-12"><ExportMenu
              items={[{ label: 'Excel - this week (.xlsx)', onSelect: () => exportWeeklyRosterExcel(rota, week) }]}
            /></VisualScope>
          </>
        }
      /></VisualScope>

      {/* The week label in WeekNav is the picker; this sheet is controlled from it. */}
      <Sheet open={weekOpen} onOpenChange={setWeekOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl pb-safe">
          <SheetHeader className="text-left">
            <SheetTitle className="text-sm font-semibold">Pick a week</SheetTitle>
          </SheetHeader>
          <div className="flex justify-center">
            <Calendar
              mode="single"
              selected={new Date(`${week}T12:00:00`)}
              defaultMonth={new Date(`${week}T12:00:00`)}
              onSelect={d => {
                if (!d) return;
                navigate({ to: '.', search: prev => ({ ...prev, week: mondayOf(format(d, 'yyyy-MM-dd')) }) });
                setWeekOpen(false);
              }}
            />
          </div>
          {week !== thisWeek && (
            <Button
              variant="ghost"
              className="h-11 w-full rounded-full text-xs font-normal text-primary"
              onClick={() => {
                navigate({ to: '.', search: prev => ({ ...prev, week: thisWeek }) });
                setWeekOpen(false);
              }}
            >
              This week
            </Button>
          )}
        </SheetContent>
      </Sheet>

      {/* Unified Department/Group & Search Toolbar */}
      <VisualElement as="div" visualId="routes--app-weekly-tsx-div-154-6" className="mb-2.5 flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-card p-1.5 print:hidden" data-foh-element="toolbar" style={{ order: visualBlocks.indexOf('toolbar') }}>
        <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
          <VisualScope visualId="routes--app-weekly-tsx-DeptGroupTabs-155-8"><DeptGroupTabs value={filter} onChange={v => setSearch({ filter: v === 'All' ? undefined : v })} /></VisualScope>
          <VisualScope visualId="routes--app-weekly-tsx-SectionFilter-156-8"><SectionFilter value={section ?? 'All'} onChange={v => setSearch({ section: v === 'All' ? undefined : v })} /></VisualScope>
        </div>
        <Button
          variant="outline"
          className="h-11 rounded-full px-3.5 text-xs font-normal sm:hidden"
          onClick={() => setFiltersOpen(true)}
        >
          <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          Filters
          {activeFilterCount > 0 && (
            <span className="ml-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 font-mono text-[10px] font-semibold leading-none text-primary-foreground">{activeFilterCount}</span>
          )}
        </Button>
        {filter !== 'All' && (
          <button type="button" onClick={() => setSearch({ filter: undefined })}
            className="inline-flex h-11 items-center gap-1 rounded-full border border-border bg-card px-2.5 text-xs text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8">
            Team: {filter} <X className="h-3 w-3 text-muted-foreground" aria-hidden />
            <span className="sr-only">Remove team filter</span>
          </button>
        )}
        {section && (
          <button type="button" onClick={() => setSearch({ section: undefined })}
            className="inline-flex h-11 items-center gap-1 rounded-full border border-border bg-card px-2.5 text-xs text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8">
            Rows: {section} <X className="h-3 w-3 text-muted-foreground" aria-hidden />
            <span className="sr-only">Remove staff rows filter</span>
          </button>
        )}
        <VisualScope visualId="routes--app-weekly-tsx-SearchInput-157-8"><SearchInput value={q} onChange={v => setSearch({ q: v || undefined })} placeholder="Search name or role…" /></VisualScope>
        <VisualElement as={Button} visualId="routes--app-weekly-tsx-Button-158-8"
          type="button"
          variant="outline"
          aria-pressed={issuesOnly}
          onClick={() => setSearch({ issuesOnly: !issuesOnly ? true : undefined })}
          className={cn(
            'h-11 rounded-full px-3.5 text-xs font-normal sm:h-9',
            flaggedCount > 0
              ? 'border-destructive text-destructive hover:bg-destructive/5'
              : 'border-primary text-primary hover:bg-primary/5',
            issuesOnly && 'bg-destructive/10 font-semibold',
          )}
        >
          <AlertTriangle className="mr-1.5 h-3.5 w-3.5" />
          Issues only ({flaggedCount})
        </VisualElement>
        {hasFilters && (
          <VisualElement as={Button} visualId="routes--app-weekly-tsx-Button-175-10"
            type="button"
            variant="ghost"
            onClick={() => setSearch({ filter: undefined, q: undefined, issuesOnly: undefined, section: undefined })}
            className="h-11 rounded-full px-3 text-xs font-normal text-primary hover:bg-primary/5 sm:h-9"
          >
            Reset ({visibleStaff.length}/{allStaff.length})
          </VisualElement>
        )}
      </VisualElement>

      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl pb-safe">
          <SheetHeader className="text-left">
            <SheetTitle className="text-sm font-semibold">Filters</SheetTitle>
          </SheetHeader>
          <div className="space-y-4">
            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Team</h3>
              <OptionTiles ariaLabel="Team" options={DEPT_GROUP_FILTERS.map(g => ({ value: g, label: g }))} value={filter} onChange={g => setSearch({ filter: g === 'All' ? undefined : g })} />
            </div>
            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Staff rows</h3>
              <OptionTiles ariaLabel="Staff rows" columns={3}
                options={[{ value: 'All', label: 'Any' }, { value: 'Opening', label: 'Opening' }, { value: 'Closing', label: 'Closing' }]}
                value={section ?? 'All'}
                onChange={v => setSearch({ section: v === 'All' ? undefined : v })} />
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <VisualElement as="div" visualId="routes--app-weekly-tsx-div-186-6" className="overflow-auto rounded-lg border border-border bg-card print:overflow-visible print:border-0" data-foh-element="roster" style={{ order: visualBlocks.indexOf('roster') }}>
        <VisualElement as="table" visualId="routes--app-weekly-tsx-table-187-8" className="w-full border-collapse text-xs">
          <VisualElement as="thead" visualId="routes--app-weekly-tsx-thead-188-10">
            <VisualElement as="tr" visualId="routes--app-weekly-tsx-tr-189-12" className="bg-[hsl(var(--ink))] text-white">
              <VisualElement as="th" visualId="routes--app-weekly-tsx-th-190-14"
                rowSpan={2}
                className="sticky left-0 z-20 bg-[hsl(var(--ink))] px-2 py-1 text-left font-semibold leading-4"
              >
                Name
              </VisualElement>
              {days.map(d => {
                const isToday = d === today;
                return (
                  <VisualElement as="th" visualId="routes--app-weekly-tsx-th-199-18" visualInstance={d}
                    key={d}
                    colSpan={2}
                    className={cn(
                      'border-l border-white/15 px-1 py-1 text-center text-xs font-semibold leading-4',
                      rota.isHoliday(d) && 'bg-warning',
                      isToday && 'bg-primary text-white',
                    )}
                  >
                    {DOW[dow(d)].toUpperCase()} {Number(d.slice(8))}
                    {isToday && (
                      <VisualElement as="span" visualId="routes--app-weekly-tsx-span-210-22" className="ml-1 rounded-full bg-white/20 px-1 text-[10px] leading-4 tracking-wider">TODAY</VisualElement>
                    )}
                  </VisualElement>
                );
              })}
              <VisualElement as="th" visualId="routes--app-weekly-tsx-th-215-14" rowSpan={2} className="border-l border-white/15 px-1.5 text-center font-semibold">
                PH Lieu
              </VisualElement>
              <VisualElement as="th" visualId="routes--app-weekly-tsx-th-218-14" rowSpan={2} className="border-l border-white/15 px-1.5 text-left font-semibold">
                Contact
              </VisualElement>
            </VisualElement>
            <VisualElement as="tr" visualId="routes--app-weekly-tsx-tr-222-12" className="hidden bg-[hsl(var(--ink-muted))] text-[10px] leading-3 text-white/90 sm:table-row">
              {days.map(d => {
                const isToday = d === today;
                return (
                  <Fragment key={d}>
                    <VisualElement as="th" visualId="routes--app-weekly-tsx-th-227-20" className={cn('border-l border-white/15 px-1 py-0.5', isToday && 'bg-primary/80 text-white')}>
                      START
                    </VisualElement>
                    <VisualElement as="th" visualId="routes--app-weekly-tsx-th-230-20" className={cn('px-1 py-0.5', isToday && 'bg-primary/80 text-white')}>END</VisualElement>
                  </Fragment>
                );
              })}
            </VisualElement>
          </VisualElement>
          <VisualElement as="tbody" visualId="routes--app-weekly-tsx-tbody-236-10">
            {segments.length === 0 ? (
              <VisualElement as="tr" visualId="routes--app-weekly-tsx-tr-238-14">
                <VisualElement as="td" visualId="routes--app-weekly-tsx-td-239-16" colSpan={17} className="px-6 py-6 text-center text-xs text-muted-foreground">
                  No staff match the current filters.
                </VisualElement>
              </VisualElement>
            ) : (
              segments.map(seg => {
                const deptStaff = seg.staff;
                return (
                  <Fragment key={seg.key}>
                    <VisualElement as="tr" visualId="routes--app-weekly-tsx-tr-248-20" className="sticky top-[40px] z-10">
                      <VisualElement as="td" visualId="routes--app-weekly-tsx-td-249-22"
                        colSpan={17}
                        className="bg-muted/95 px-2 py-0.5 text-[10px] font-semibold uppercase leading-4 tracking-widest text-muted-foreground backdrop-blur-sm"
                      >
                        <VisualElement as="span" visualId="routes--app-weekly-tsx-span-253-24" className="sticky left-2 inline-block">
                          {seg.label} ({deptStaff.length})
                        </VisualElement>
                      </VisualElement>
                    </VisualElement>
                    {deptStaff.map(s => {
                      const lieu = rota.lieu(s.id);
                      return (
                        <VisualElement as="tr" visualId="routes--app-weekly-tsx-tr-261-24" visualInstance={s.id} key={s.id} className="border-b border-border align-middle hover:bg-muted/20">
                          <VisualElement as="td" visualId="routes--app-weekly-tsx-td-262-26" className="sticky left-0 z-10 whitespace-nowrap border-r border-border bg-card px-2 py-0.5 font-semibold leading-4">
                            {s.name}
                            <VisualElement as="div" visualId="routes--app-weekly-tsx-div-264-28" className="text-xs font-normal leading-3 text-muted-foreground">{s.role}</VisualElement>
                          </VisualElement>
                          {days.map(d => {
                            const isToday = d === today;
                            const code = rota.get(s.id, d);
                            const c = rota.codes.get(code);
                            const bg = c?.colorHex ? { backgroundColor: c.colorHex } : undefined;
                            if (c?.isWorkingShift)
                              return (
                                <Fragment key={d}>
                                  <VisualElement as="td" visualId="routes--app-weekly-tsx-td-274-34"
                                    className={cn(
                                      'hidden border-l border-border px-0.5 text-center font-mono leading-4 tabular-nums text-neutral-800 sm:table-cell',
                                      isToday && !bg && 'bg-primary/5',
                                    )}
                                    style={bg}
                                  >
                                    {c.startTime}
                                  </VisualElement>
                                  <VisualElement as="td" visualId="routes--app-weekly-tsx-td-283-34"
                                    className={cn(
                                      'hidden px-0.5 text-center font-mono leading-4 tabular-nums text-neutral-800 sm:table-cell',
                                      isToday && !bg && 'bg-primary/5',
                                    )}
                                    style={bg}
                                  >
                                    {c.endTime}
                                  </VisualElement>
                                  {/* Phone: one column per day showing the whole shift, so the table is 10
                                      columns wide instead of 17. */}
                                  <VisualElement as="td" visualId="routes--app-weekly-tsx-td-283-34" visualInstance={`${d}-range`}
                                    colSpan={2}
                                    className={cn(
                                      'border-l border-border px-0.5 text-center font-mono leading-4 tabular-nums text-neutral-800 sm:hidden',
                                      isToday && !bg && 'bg-primary/5',
                                    )}
                                    style={bg}
                                  >
                                    {c.startTime}–{c.endTime}
                                  </VisualElement>
                                </Fragment>
                              );
                            return (
                              <VisualElement as="td" visualId="routes--app-weekly-tsx-td-295-30" visualInstance={d}
                                key={d}
                                colSpan={2}
                                className={cn(
                                  'border-l border-border px-0.5 text-center text-xs font-semibold uppercase leading-4 text-neutral-700',
                                  isToday && !bg && 'bg-primary/5',
                                )}
                                style={bg}
                              >
                                {code || '—'}
                              </VisualElement>
                            );
                          })}
                          <VisualElement as="td" visualId="routes--app-weekly-tsx-td-308-26"
                            className={cn(
                              'border-l border-border px-1.5 text-center font-mono font-semibold leading-4 tabular-nums',
                              lieu.balance > data.settings.phLieuAlert && 'text-destructive',
                            )}
                          >
                            {lieu.balance.toFixed(1)}
                          </VisualElement>
                          <VisualElement as="td" visualId="routes--app-weekly-tsx-td-316-26" className="whitespace-nowrap border-l border-border px-1.5 text-xs text-muted-foreground">
                            {s.phoneNotes.replace(/^Tel:\s*/, '') || '—'}
                          </VisualElement>
                        </VisualElement>
                      );
                    })}
                  </Fragment>
                );
              })
            )}
          </VisualElement>
        </VisualElement>
      </VisualElement>
    </VisualElement>
  );
}
