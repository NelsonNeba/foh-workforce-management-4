import { VisualElement, VisualScope } from '../../components/visual-content';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { z } from 'zod';
import { SlidersHorizontal, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import { Calendar } from '@project/components/ui/calendar';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@project/components/ui/sheet';
import { Popover, PopoverContent, PopoverTrigger } from '@project/components/ui/popover';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@project/components/ui/alert-dialog';
import { DayNav, GroupTabs, OptionTiles, PageHeader, PageSkeleton, RouteError, SectionFilter, Segmented, Stat } from '../../components/bits';
import { dailyVisualLayoutQuery, dayBoardQuery, useDayBoardRota, useRosterMutation } from '../../lib/queries';
import {
  HOURS,
  awayOn,
  monthDays,
  groupMatches,
  rosterSegments,
  sectionedDepartments,
  shortDate,
  sortBySection,
  sortStaff,
  todayIso,
  venueHour,
} from '../../lib/rota';
import { saveEntries } from '../../lib/roster.functions';
import { UnifiedApprovals } from '../../components/approvals';
import { ShiftChoices } from '../../components/shift-choices';
import { StationBoard } from '../../components/station-board';
import { PettyCashPanel } from '../../components/petty-cash-panel';
import { meQuery } from '../../lib/queries';
import { useQuery } from '@tanstack/react-query';
import { DEPARTMENTS, GROUP_FILTERS, type GroupFilter, type Staff } from '../../lib/types';
import { cn } from '@project/components/lib/utils';

export const Route = createFileRoute('/_app/daily')({
  validateSearch: z.object({
    approvals: z.boolean().optional(),
    date: z.string().optional(),
    group: z.enum(GROUP_FILTERS).optional(),
    section: z.enum(['Opening', 'Closing']).optional(),
  }),
  loaderDeps: ({ search }) => ({ ym: (search.date ?? todayIso()).slice(0, 7) }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(dayBoardQuery(deps.ym)),
  head: () => ({ meta: [{ title: 'Day Board · D3 FOH' }] }),
  pendingComponent: PageSkeleton,
  errorComponent: RouteError,
  component: DailyPage,
});

/** Minutes since midnight -> 24h clock. An overnight shift's end past 1440 rolls to 00:xx. */
const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Name the manager on duty, but never turn the tile into a paragraph. */
function modHint(mod: string[]) {
  if (mod.length === 0) return 'none on';
  if (mod.length <= 2) return mod.join(', ');
  return `${mod.slice(0, 2).join(', ')} +${mod.length - 2}`;
}

const AWAY_LABEL: Record<string, string> = {
  Sick: 'Sick leave',
  Vacation: 'Annual leave',
  Maternity: 'Maternity leave',
  Parental: 'Parental leave',
  Bereavement: 'Bereavement leave',
};

/**
 * One day, one column, built for a phone: who is on, when they start and finish, who is away and
 * why, and where the day has a hole in it. The month grid is the wrong shape on a 390px screen, so
 * this is the view the mobile "Today" tab opens.
 */
function DailyPage() {
  const search = Route.useSearch();
  const showApprovals = search.approvals === true;
  const navigate = useNavigate();
  const date = search.date ?? todayIso();
  const group = search.group ?? 'All';
  const section = search.section;
  const { rota } = useDayBoardRota(date.slice(0, 7));
  const { data: visualLayout } = useQuery(dailyVisualLayoutQuery);
  const blockOrder = visualLayout?.blocks ?? ['approvals', 'stats', 'coverage', 'filters', 'staff', 'legend'];
  // Approving a day-off from the inbox writes the same entry the grid would.
  const decideOff = useRosterMutation(
    (v: { staffId: string; date: string; code: string }) =>
      saveEntries({ data: { entries: [{ staffId: v.staffId, date: v.date, code: v.code }] } }),
    'Day off updated',
  ).mutate;

  const setSearch = (patch: Partial<typeof search>) =>
    navigate({ to: '.', search: prev => ({ ...prev, ...patch }), replace: true });

  const staff = useMemo(
    () =>
      sortBySection(
        sortStaff(rota.staff.filter(s => groupMatches(s, group) && (!section || rota.section(s.id, [date]) === section))),
        rota,
        [date],
      ),
    [rota, group, section, date],
  );
  const day = useMemo(() => rota.day(date, group), [rota, date, group]);
  // Summary and coverage are scoped to the team filter; the section filter only narrows the staff list.
  const groupStaff = useMemo(() => rota.staff.filter(s => groupMatches(s, group)), [rota, group]);
  const sectioned = useMemo(() => sectionedDepartments(rota.staff, rota, [date], DEPARTMENTS), [rota, date]);

  const notes = useMemo(() => new Map(rota.data.entries.map(e => [`${e.staffId}|${e.date}`, e.note])), [rota]);
  const byDept = useMemo(
    () =>
      rosterSegments(staff, rota, [date], DEPARTMENTS, section, sectioned).map(seg => ({
        key: seg.key,
        dep: seg.label,
        rows: seg.staff,
        on: seg.staff.filter(s => rota.works(s.id, date)).length,
      })),
    [staff, rota, date, section, sectioned],
  );

  // Hours the day actually costs, so the board answers "what am I paying for this?" as well as "who".
  const totalHours = useMemo(
    () =>
      groupStaff.reduce((n, s) => {
        const c = rota.get(s.id, date);
        return n + (rota.works(s.id, date) ? rota.paid(c) : 0);
      }, 0),
    [groupStaff, rota, date],
  );

  const [tab, setTab] = useState<'board' | 'stations' | 'cash'>('board');
  const [dateOpen, setDateOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Money is managers' business: the tab only exists for them, and every petty cash function checks again
  // server-side, because a hidden tab is not a permission.
  const { data: me } = useQuery(meQuery);
  const maySeeCash = !!me?.isAdmin;
  const isToday = date === todayIso();
  const activeFilters = (group !== 'All' ? 1 : 0) + (section ? 1 : 0);
  const nowHour = venueHour();
  const onNow = isToday ? groupStaff.filter(s => rota.covers(s.id, date, nowHour)).length : null;

  // A zero hour *between* the first and last worked hour is a hole somebody can be moved to fill.
  // Zeros outside that span are just the quiet ends of the day and are not a problem.
  const holes = useMemo(() => {
    const first = day.hourly.findIndex(n => n > 0);
    if (first < 0) return [] as number[];
    let last = day.hourly.length - 1;
    while (last > first && day.hourly[last] === 0) last--;
    const out: number[] = [];
    for (let i = first; i <= last; i++) if (day.hourly[i] === 0) out.push(HOURS[i]);
    return out;
  }, [day.hourly]);

  const holidayName = rota.holidayName(date);

  return (
    <VisualElement as="div" visualId="routes--app-daily-tsx-div-154-4" className="day-board mx-auto">
      <VisualScope visualId="routes--app-daily-tsx-PageHeader-155-6"><PageHeader
        title="Day Board"
        subtitle={`${shortDate(date)} · ${day.onDuty} of ${day.target} on duty · ${Math.round(totalHours)}h`}
        nav={<VisualScope visualId="routes--app-daily-tsx-DayNav-158-13"><DayNav date={date} onChange={d => setSearch({ date: d })} onPick={() => setDateOpen(true)} /></VisualScope>}
        actions={!isToday ? (
          <Button
            variant="outline"
            className="h-11 rounded-full px-3.5 text-xs font-normal sm:h-9"
            onClick={() => setSearch({ date: todayIso() })}
          >
            Today
          </Button>
        ) : undefined}
      /></VisualScope>

      {/* The date label in DayNav is the picker; this sheet is controlled from it. */}
      <Sheet open={dateOpen} onOpenChange={setDateOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl pb-safe">
          <SheetHeader className="text-left">
            <SheetTitle className="text-sm font-semibold">Jump to a date</SheetTitle>
          </SheetHeader>
          <div className="flex justify-center">
            <Calendar
              mode="single"
              selected={new Date(`${date}T12:00:00`)}
              defaultMonth={new Date(`${date}T12:00:00`)}
              onSelect={d => {
                if (!d) return;
                setSearch({ date: format(d, 'yyyy-MM-dd') });
                setDateOpen(false);
              }}
            />
          </div>
          {!isToday && (
            <Button
              variant="ghost"
              className="h-11 w-full rounded-full text-xs font-normal text-primary"
              onClick={() => {
                setSearch({ date: todayIso() });
                setDateOpen(false);
              }}
            >
              Jump to today
            </Button>
          )}
        </SheetContent>
      </Sheet>

      <VisualElement as="div" visualId="routes--app-daily-tsx-div-182-6" className="mb-[var(--global-section-gap,16px)] max-w-full">
        <VisualScope visualId="routes--app-daily-tsx-Segmented-183-8"><Segmented<'board' | 'stations' | 'cash'>
          options={[
            { value: 'board', label: 'Board' },
            { value: 'stations', label: 'Stations' },
            ...(maySeeCash ? [{ value: 'cash' as const, label: 'Petty cash' }] : []),
          ]}
          value={tab}
          onChange={setTab}
        /></VisualScope>
      </VisualElement>

      <VisualElement as="div" visualId="routes--app-daily-tsx-div-194-6" className={tab === 'board' ? 'flex flex-col' : 'hidden'}>
      {holidayName && (
        <VisualElement as="div" visualId="routes--app-daily-tsx-div-196-8" className="mb-[var(--global-section-gap,16px)] rounded-lg border border-warning-border/70 bg-warning-subtle px-3 py-2 text-[0.857em] leading-[1.33] text-warning">
          Public holiday · {holidayName}
        </VisualElement>
      )}

      <VisualElement as="div" visualId="routes--app-daily-tsx-div-201-6" id="approvals" data-foh-element="approvals" className="scroll-mt-16" style={{ order: blockOrder.indexOf('approvals') }}>
      
        <VisualScope visualId="routes--app-daily-tsx-UnifiedApprovals-203-8"><UnifiedApprovals
          rota={rota}
          days={monthDays(date.slice(0, 7))}
          onDecideOff={(s2, d, c) => decideOff({ staffId: s2, date: d, code: c })}
          defaultOpen={showApprovals}
          showEmpty
        /></VisualScope>
      </VisualElement>

      <VisualElement as="div" visualId="routes--app-daily-tsx-div-212-6" className="mb-[var(--global-section-gap,16px)] grid grid-cols-2 gap-2 sm:grid-cols-4" data-foh-element="stats" style={{ order: blockOrder.indexOf('stats') }}>
        <VisualScope visualId="routes--app-daily-tsx-Stat-213-8"><Stat label="On duty" value={day.onDuty} hint={`target ${day.target}`} /></VisualScope>
        <VisualScope visualId="routes--app-daily-tsx-Stat-214-8"><Stat
          label="Gap"
          value={day.gap}
          hint={day.gap < 0 ? 'short' : day.gap === 0 ? 'on target' : 'over'}
          tone={day.gap < 0 ? 'bad' : day.gap === 0 ? 'good' : undefined}
        /></VisualScope>
        <VisualScope visualId="routes--app-daily-tsx-Stat-220-8"><Stat
          label="Managers + PIC"
          value={day.managersAndPics}
          hint={`MOD: ${modHint(day.mod)}`}
          tone={day.tooFewManagers ? 'bad' : undefined}
        /></VisualScope>
        <VisualScope visualId="routes--app-daily-tsx-Stat-226-8"><Stat label="Hours" value={Math.round(totalHours)} hint="scheduled" /></VisualScope>
      </VisualElement>

      <VisualElement as="div" visualId="routes--app-daily-tsx-div-229-6" data-foh-element="coverage" style={{ order: blockOrder.indexOf('coverage') }}>
        <VisualScope visualId="routes--app-daily-tsx-Coverage-230-8"><Coverage hourly={day.hourly} holes={holes} nowHour={isToday ? nowHour : null} onNow={onNow} /></VisualScope>
      </VisualElement>


      <VisualElement as="div" visualId="routes--app-daily-tsx-div-234-6" className="mb-[var(--global-section-gap,16px)] space-y-2" data-foh-element="filters" style={{ order: blockOrder.indexOf('filters') }}>
        {/* Desktop keeps the two capsules (each named for a reader, not by a 10px label). */}
        <div className="hidden flex-wrap items-center gap-2 sm:flex">
          <VisualScope visualId="routes--app-daily-tsx-GroupTabs-237-10"><GroupTabs value={group} onChange={(g: GroupFilter) => setSearch({ group: g })} /></VisualScope>
          <VisualScope visualId="routes--app-daily-tsx-SectionFilter-241-10"><SectionFilter value={section ?? 'All'} onChange={v => setSearch({ section: v === 'All' ? undefined : v })} /></VisualScope>
        </div>
        {/* Phone: one Filters button with a count, plus removable chips for whatever is active. */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="outline"
            className="h-11 rounded-full px-3.5 text-xs font-normal sm:hidden"
            onClick={() => setFiltersOpen(true)}
          >
            <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Filters
            {activeFilters > 0 && (
              <span className="ml-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 font-mono text-[10px] font-semibold leading-none text-primary-foreground">{activeFilters}</span>
            )}
          </Button>
          {group !== 'All' && (
            <button type="button" onClick={() => setSearch({ group: undefined })}
              className="inline-flex h-9 items-center gap-1 rounded-full border border-border bg-card px-2.5 text-xs text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8">
              Team: {group} <X className="h-3 w-3 text-muted-foreground" aria-hidden />
              <span className="sr-only">Remove team filter</span>
            </button>
          )}
          {section && (
            <button type="button" onClick={() => setSearch({ section: undefined })}
              className="inline-flex h-9 items-center gap-1 rounded-full border border-border bg-card px-2.5 text-xs text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8">
              Rows: {section} <X className="h-3 w-3 text-muted-foreground" aria-hidden />
              <span className="sr-only">Remove staff rows filter</span>
            </button>
          )}
          {activeFilters > 0 && (
            <button type="button" onClick={() => setSearch({ group: undefined, section: undefined })}
              className="inline-flex h-9 items-center px-2 text-xs font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:underline sm:h-8">
              Reset filters
            </button>
          )}
        </div>
      </VisualElement>

      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl pb-safe">
          <SheetHeader className="text-left">
            <SheetTitle className="text-sm font-semibold">Filters</SheetTitle>
          </SheetHeader>
          <div className="space-y-4">
            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Team</h3>
              <OptionTiles ariaLabel="Team" options={GROUP_FILTERS.map(g => ({ value: g, label: g }))} value={group} onChange={(g: GroupFilter) => setSearch({ group: g })} />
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

      <VisualElement as="div" visualId="routes--app-daily-tsx-div-245-6" className="space-y-[var(--global-section-gap,16px)]" data-foh-element="staff" style={{ order: blockOrder.indexOf('staff') }}>
        {byDept.map(({ key, dep, rows, on }) => (
          <VisualElement as="section" visualId="routes--app-daily-tsx-section-247-10" visualInstance={key} key={key} className="overflow-hidden rounded-lg border border-border bg-card">
            <VisualElement as="header" visualId="routes--app-daily-tsx-header-248-12" className="flex items-center justify-between border-b border-border px-[calc(0.75rem*var(--global-space-factor,1))] py-[calc(0.5rem*var(--global-space-factor,1))]">
              <VisualElement as="h2" visualId="routes--app-daily-tsx-h2-249-14" className="text-[0.857em] font-semibold uppercase tracking-widest text-muted-foreground">{dep}</VisualElement>
              <VisualElement as="span" visualId="routes--app-daily-tsx-span-250-14" className="font-mono text-[0.857em] text-muted-foreground">
                {on}/{rows.length}
              </VisualElement>
            </VisualElement>
            <VisualElement as="ul" visualId="routes--app-daily-tsx-ul-254-12" className="divide-y divide-border">
              {rows.map(s => (
                <VisualScope visualId="routes--app-daily-tsx-DayRow-256-16" key={s.id} visualInstance={s.id}><DayRow key={s.id} staff={s} date={date} rota={rota} note={notes.get(`${s.id}|${date}`)} /></VisualScope>
              ))}
            </VisualElement>
          </VisualElement>
        ))}
        {byDept.length === 0 && (
          <VisualElement as="div" visualId="routes--app-daily-tsx-p-262-10" className="rounded-lg border border-border bg-card py-8 text-center text-[0.857em] text-muted-foreground">
            <p>Nobody matches these filters on {shortDate(date)}.</p>
            {(group !== 'All' || section) && (
              <Button
                variant="ghost"
                className="mt-2 h-11 rounded-full px-3 text-[0.857em] text-primary sm:h-9"
                onClick={() => setSearch({ group: undefined, section: undefined })}
              >
                Reset filters
              </Button>
            )}
          </VisualElement>
        )}
      </VisualElement>

      <VisualElement as="p" visualId="routes--app-daily-tsx-p-268-6" className="mt-[var(--global-section-gap,16px)] flex flex-wrap gap-x-3 gap-y-1 text-[0.857em] leading-relaxed text-muted-foreground" data-foh-element="legend" style={{ order: blockOrder.indexOf('legend') }}>
        <VisualElement as="span" visualId="routes--app-daily-tsx-span-269-8">
          <VisualElement as="strong" visualId="routes--app-daily-tsx-strong-270-10" className="text-danger">!</VisualElement> rest under {rota.settings.minRestHours}h
        </VisualElement>
        <VisualElement as="span" visualId="routes--app-daily-tsx-span-272-8">
          <VisualElement as="strong" visualId="routes--app-daily-tsx-strong-273-10" className="text-danger">▲</VisualElement> over the weekly cap
        </VisualElement>
        <VisualElement as="span" visualId="routes--app-daily-tsx-span-275-8">
          <VisualElement as="strong" visualId="routes--app-daily-tsx-strong-276-10" className="text-run">→</VisualElement> {rota.settings.maxConsecutiveDays + 1}th day in a row
        </VisualElement>
      </VisualElement>
      </VisualElement>

      {tab === 'stations' && <VisualScope visualId="routes--app-daily-tsx-StationBoard-281-29"><StationBoard rota={rota} date={date} /></VisualScope>}
      {tab === 'cash' && maySeeCash && <VisualScope visualId="routes--app-daily-tsx-PettyCashPanel-282-39"><PettyCashPanel date={date} /></VisualScope>}
    </VisualElement>
  );
}

/** The shape of the day: heads per hour, with any internal zero called out in words. */
function Coverage({
  hourly,
  holes,
  nowHour,
  onNow,
}: {
  hourly: number[];
  holes: number[];
  nowHour: number | null;
  onNow: number | null;
}) {
  const max = Math.max(1, ...hourly);
  const first = HOURS[0];
  const last = HOURS[HOURS.length - 1];
  const holeSet = new Set(holes);
  const peak = hourly.indexOf(max);
  const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;
  const summary = [
    `Hourly cover ${hh(first)} to ${hh(last)}`,
    `peak ${max} on at ${hh(HOURS[peak])}`,
    holes.length > 0 ? `nobody on at ${holes.map(hh).join(', ')}` : 'no gaps',
    onNow !== null ? `${onNow} on now` : '',
  ].filter(Boolean).join('; ');
  // Labels sit on the hours they name: every fourth bar, plus the last one.
  const axis = HOURS.filter((_, i) => i % 4 === 0);
  return (
    <VisualElement as="div" visualId="routes--app-daily-tsx-div-301-4" className="mb-[var(--global-section-gap,16px)] rounded-lg border border-border bg-card px-3 py-2.5">
      <VisualElement as="div" visualId="routes--app-daily-tsx-div-302-6" className="mb-1.5 flex items-baseline justify-between">
        <VisualElement as="span" visualId="routes--app-daily-tsx-span-303-8" className="text-[0.857em] font-semibold uppercase tracking-widest text-muted-foreground">Coverage</VisualElement>
        <VisualElement as="span" visualId="routes--app-daily-tsx-span-304-8" className="text-[0.857em] text-muted-foreground">{onNow !== null ? `${onNow} on now · ` : ''}{hh(first)} - {hh(last)}</VisualElement>
      </VisualElement>
      <VisualElement as="div" visualId="routes--app-daily-tsx-div-306-6" role="img" aria-label={summary} className="flex h-10 items-end gap-[2px]">
        {hourly.map((n, i) => {
          const h = HOURS[i];
          const isNow = nowHour === h;
          return (
            <VisualElement as="div" visualId="routes--app-daily-tsx-div-311-12" visualInstance={h}
              key={h}
              title={`${hh(h)} - ${n} on`}
              className={cn(
                'flex-1 rounded-t-[2px]',
                n === 0 ? (holeSet.has(h) ? 'bg-destructive/45' : 'bg-muted') : 'bg-primary/55',
                isNow && 'bg-primary',
              )}
              style={{ height: `${Math.max(6, (n / max) * 100)}%` }}
            />
          );
        })}
      </VisualElement>
      <VisualElement as="div" visualId="routes--app-daily-tsx-div-324-6" className="mt-1 grid text-[0.714em] tabular-nums text-muted-foreground" style={{ gridTemplateColumns: `repeat(${hourly.length}, minmax(0, 1fr))` }}>
        {axis.map(h => (
          <VisualElement as="span" visualId="routes--app-daily-tsx-span-326-10" visualInstance={h} key={h} style={{ gridColumnStart: h - first + 1 }}>{String(h).padStart(2, '0')}</VisualElement>
        ))}
        <VisualElement as="span" visualId="routes--app-daily-tsx-span-326-10" visualInstance={last} style={{ gridColumnStart: hourly.length, justifySelf: 'end' }}>{String(last).padStart(2, '0')}</VisualElement>
      </VisualElement>
      {holes.length > 0 && (
        <VisualElement as="p" role="alert" visualId="routes--app-daily-tsx-p-330-8" className="mt-1.5 text-[0.857em] text-destructive">
          Nobody on at {holes.map(hh).join(', ')} - the day has a gap.
        </VisualElement>
      )}
    </VisualElement>
  );
}

function DayRow({
  staff,
  date,
  rota,
  note,
}: {
  staff: Staff;
  date: string;
  rota: ReturnType<typeof useDayBoardRota>['rota'];
  note?: string;
}) {
  const [open, setOpen] = useState(false);
  // Phones get the picker as a bottom sheet (the house pattern); desktop keeps the anchored popover.
  const [wide, setWide] = useState(() => typeof window === 'undefined' || window.matchMedia('(min-width: 640px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)');
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const [ruleConfirm, setRuleConfirm] = useState<{ code: string; issues: string[] } | null>(null);
  const save = useRosterMutation(
    (v: { code: string; prev?: string; undo?: boolean }) =>
      saveEntries({ data: { entries: [{ staffId: staff.id, date, code: v.code }] } }),
    undefined,
    (_result, v) => {
      if (v.undo) {
        toast.success('Shift restored');
        return;
      }
      toast.success('Shift updated', {
        action: { label: 'Undo', onClick: () => save.mutate({ code: v.prev ?? '', prev: v.code, undo: true }) },
      });
    },
  );
  const chooseShift = (nextCode: string) => {
    const issues = rota.previewIssues(staff, date, nextCode);
    setOpen(false);
    if (issues.length) setRuleConfirm({ code: nextCode, issues });
    else save.mutate({ code: nextCode, prev: code });
  };
  const code = rota.get(staff.id, date);
  const c = rota.codes.get(code);
  const working = rota.works(staff.id, date);
  const t = working ? rota.times(code) : null;
  const away = awayOn(rota, staff.id, date);
  const f = rota.flags(staff, date);
  const marks = [
    f.shortRest && {
      glyph: '!',
      tone: 'text-danger',
      title: `Only ${Math.round(f.rest ?? 0)}h of rest since the last shift`,
    },
    f.overCap && { glyph: '▲', tone: 'text-danger', title: 'Over the weekly cap' },
    f.longRun && { glyph: '→', tone: 'text-run', title: `${f.run} days in a row` },
  ].filter(Boolean) as { glyph: string; tone: string; title: string }[];

  // One line that answers "when are they in?" - the thing the old board left out entirely.
  const detail = working
    ? t
      ? `${hhmm(t.start)} - ${hhmm(t.end)} · ${rota.paid(code)}h${c?.breakMinutes ? ` · ${c.breakMinutes}m break` : ''}`
      : `${rota.paid(code)}h`
    : away
      ? (AWAY_LABEL[away] ?? away)
      : code
        ? rota.label(code) || code
        : f.missing
          ? 'Unassigned'
          : 'Not rostered';

  return (
    <VisualElement as="li" visualId="routes--app-daily-tsx-li-391-4" className="px-[calc(0.75rem*var(--global-space-factor,1))] py-[calc(0.5rem*var(--global-space-factor,1))]">
      <VisualElement as="div" visualId="routes--app-daily-tsx-div-392-6" className="flex items-start gap-2">
        <VisualElement as="div" visualId="routes--app-daily-tsx-div-393-8" className="min-w-0 flex-1">
          <VisualElement as="div" visualId="routes--app-daily-tsx-div-394-10" className="flex items-center gap-1.5 text-[1em] leading-[1.4] font-semibold text-foreground">
            <VisualElement as="span" visualId="routes--app-daily-tsx-span-395-12" className="truncate">{staff.name}</VisualElement>
            {staff.isManager && <VisualElement as="span" visualId="routes--app-daily-tsx-span-396-32" className="text-[0.857em] font-semibold text-primary">MGR</VisualElement>}
            {!staff.isManager && staff.isPic && <VisualElement as="span" visualId="routes--app-daily-tsx-span-397-48" className="text-[0.857em] font-semibold text-primary">PIC</VisualElement>}
            {marks.map(m => (
              <VisualElement as="span" visualId="routes--app-daily-tsx-span-399-14" visualInstance={m.glyph} key={m.glyph} title={m.title} className={cn('text-[0.857em] font-bold', m.tone)}>
                {m.glyph}
              </VisualElement>
            ))}
          </VisualElement>
          <VisualElement as="div" visualId="routes--app-daily-tsx-div-404-10"
            className={cn(
              'text-[0.857em] leading-[1.33] tracking-[-0.014em]',
              working ? 'text-muted-foreground' : away ? 'text-destructive' : 'text-muted-foreground',
              f.missing && !code && 'text-warning',
            )}
          >
            {detail}
          </VisualElement>
          {note && <VisualElement as="div" visualId="routes--app-daily-tsx-div-413-19" className="mt-0.5 truncate text-[0.857em] italic text-muted-foreground">{note}</VisualElement>}
        </VisualElement>

        <Popover open={wide && open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <VisualElement as="button" visualId="routes--app-daily-tsx-button-418-12"
              type="button"
              aria-label={`${staff.name} on ${shortDate(date)}: ${code || 'unassigned'}. Change shift`}
              disabled={save.isPending}
              className={cn(
                'day-chip flex shrink-0 items-center justify-center rounded-md px-2.5 font-mono text-[0.857em] font-semibold text-neutral-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                // An empty cell used to look like plain text; the dashed plate says "tap to set".
                !code && !away && 'border border-dashed border-border bg-muted/40 text-foreground hover:bg-muted',
              )}
              style={{ backgroundColor: code ? (c?.colorHex ?? 'hsl(var(--unassigned))') : undefined }}
            >
              {code || (away ? '—' : 'Set')}
            </VisualElement>
          </PopoverTrigger>
          {wide && (
            <PopoverContent className="w-[min(17rem,calc(100vw-1rem))] rounded-lg border-border p-2" align="end" sideOffset={4} collisionPadding={8}>
              <ShiftChoices rota={rota} staff={staff} date={date} onSet={next => chooseShift(next)} />
            </PopoverContent>
          )}
        </Popover>
        {/* Phone: the same picker as a bottom sheet - the anchored popover re-anchors to whichever row
            was tapped and covers its neighbours on a 390px screen. */}
        {!wide && (
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetContent side="bottom" className="rounded-t-2xl pb-safe">
              <SheetHeader className="text-left">
                <SheetTitle className="text-sm font-semibold">Change shift</SheetTitle>
              </SheetHeader>
              <ShiftChoices rota={rota} staff={staff} date={date} onSet={next => chooseShift(next)} />
            </SheetContent>
          </Sheet>
        )}
      </VisualElement>
      <AlertDialog open={!!ruleConfirm} onOpenChange={open => !open && setRuleConfirm(null)}>
        <AlertDialogContent className="rounded-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Roster rule warning</AlertDialogTitle>
            <AlertDialogDescription>
              Check these warnings before changing {staff.name}'s shift on {shortDate(date)}.
            </AlertDialogDescription>
            <VisualElement as="ul" visualId="routes--app-daily-tsx-ul-463-12" className="list-disc space-y-1 pl-5 text-[1em] leading-[1.4] text-warning">
              {ruleConfirm?.issues.map(issue => <VisualElement as="li" visualId="routes--app-daily-tsx-li-464-48" visualInstance={issue} key={issue}>{issue}</VisualElement>)}
            </VisualElement>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11 rounded-full sm:h-9">Go back</AlertDialogCancel>
            <AlertDialogAction
              className="h-11 rounded-full sm:h-9"
              onClick={() => {
                if (ruleConfirm) save.mutate({ code: ruleConfirm.code, prev: code });
                setRuleConfirm(null);
              }}
            >
              Save anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </VisualElement>
  );
}
