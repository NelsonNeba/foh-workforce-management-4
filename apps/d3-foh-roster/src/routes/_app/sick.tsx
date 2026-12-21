import { VisualElement, VisualScope } from '../../components/visual-content';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { FileCheck2, Pencil, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@project/components/ui/sheet';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '../../components/responsive-dialog';
import { Label } from '@project/components/ui/label';
import { Textarea } from '@project/components/ui/textarea';
import { Switch } from '@project/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@project/components/ui/alert-dialog';
import {
  RouteError,
  PageHeader,
  PageSkeleton,
  Pill,
  OptionTiles,
  RouteMonthNav,
  SearchInput,
  Segmented,
  SortableHeader,
  Stat,
  Toolbar,
  type SortState,
} from '../../components/bits';
import { monthQuery, useMonthRota, useRosterMutation, visualLayoutQuery } from '../../lib/queries';
import {
  unclassifiedRuns,
  monthDays,
  monthEnd,
  monthLabel,
  monthStart,
  shortDate,
  sortStaff,
  todayIso,
  type Rota,
} from '../../lib/rota';
import { deleteSick, saveSick } from '../../lib/roster.functions';
import { EVIDENCE, SICK_STATUSES, type SickEp } from '../../lib/types';
import { sumDaysByStatus } from '../../lib/leave';
import { sickDaysUsed, sickSpells, sickTierForDay } from '../../lib/sick-tier';
import { AwayBlocks } from '../../components/away-blocks';

export const Route = createFileRoute('/_app/sick')({
  validateSearch: z.object({
    view: z.enum(['blocks', 'sickness']).optional(),
    month: z.string().optional(),
    status: z.string().optional(),
    evidence: z.string().optional(),
    q: z.string().optional(),
  }),
  loaderDeps: ({ search }) => ({ ym: search.month ?? todayIso().slice(0, 7) }),
  loader: ({ context, deps }) => context.queryClient.query(monthQuery(deps.ym)),
  head: () => ({ meta: [{ title: 'Absence Log · D3 FOH' }] }),
  pendingComponent: PageSkeleton,
  errorComponent: RouteError,
  component: SickPage,
});

type Draft = {
  id?: string;
  staffId: string;
  fromDate: string;
  toDate: string;
  status: (typeof SICK_STATUSES)[number];
  evidence: (typeof EVIDENCE)[number];
  note: string;
  markSchedule: boolean;
};
type SickSortKey = 'name' | 'fromDate' | 'toDate' | 'totalDays' | 'status' | 'evidence';

function SickPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const ym = search.month ?? todayIso().slice(0, 7);
  const view = search.view === 'blocks' ? 'blocks' : 'sickness';
  const statusFilter = search.status ?? 'All';
  const evidenceFilter = search.evidence ?? 'All';
  const q = search.q ?? '';
  const [sort, setSort] = useState<SortState<SickSortKey>>(null);

  const { rota, data } = useMonthRota(ym);
  const { data: visualLayout } = useQuery(visualLayoutQuery('absence-log'));
  const visualBlocks = visualLayout?.blocks ?? ['summary', 'year', 'alerts', 'filters', 'episodes'];
  const [draft, setDraft] = useState<Draft | null>(null);
  const eps = useMemo(
    () => data.sick.filter(e => e.fromDate <= monthEnd(ym) && e.toDate >= monthStart(ym)),
    [data.sick, ym],
  );
  const name = (id: string) => data.staff.find(s => s.id === id)?.name ?? 'Unknown';
  const runs = unclassifiedRuns(rota, monthDays(ym));
  const unclassifiedDays = runs.reduce((a, r) => a + monthDays(ym).filter(d => d >= r.from && d <= r.to).length, 0);
  const remove = useRosterMutation((id: string) => deleteSick({ data: { id } }), 'Episode removed');
  const count = (st: string) => sumDaysByStatus(eps, st);
  // Article 31 works on the leave YEAR, not the month: whoever has left the 15 full-pay days is heading into
  // half pay, which is a fact the person and their manager should see before the next absence.
  // Spells, not only days: three separate absences are a different pattern from one long one. Shown as
  // two plain facts, spells and days, alphabetical by name - no score and no ranking.
  const yearRows = useMemo(() => {
    const year = ym.slice(0, 4);
    const ids = new Set(data.sick.filter(e => e.toDate.startsWith(year) || e.fromDate.startsWith(year)).map(e => e.staffId));
    return [...ids]
      .map(id => {
        const days = sickDaysUsed(data.sick, id, year);
        const spells = sickSpells(data.sick, id, year);
        return { id, name: name(id), days, spells };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [data.sick, ym]);

  const bands = useMemo(() => {
    const seen = new Map<string, { used: number; tier: string }>();
    for (const e of eps) {
      if (seen.has(e.staffId)) continue;
      const used = sickDaysUsed(data.sick, e.staffId, e.toDate.slice(0, 4));
      seen.set(e.staffId, { used, tier: sickTierForDay(used) });
    }
    return [...seen.entries()].filter(([, x]) => x.used > 15).map(([id, x]) => ({ name: name(id), ...x }));
  }, [eps, data.sick]);
  const open = (e?: SickEp) =>
    setDraft(
      e
        ? {
            id: e.id,
            staffId: e.staffId,
            fromDate: e.fromDate,
            toDate: e.toDate,
            status: e.status as Draft['status'],
            evidence: (e.evidence || 'Awaiting evidence') as Draft['evidence'],
            note: e.note,
            markSchedule: false,
          }
        : {
            staffId: '',
            fromDate: monthStart(ym),
            toDate: monthStart(ym),
            status: 'Pending',
            evidence: 'Awaiting evidence',
            note: '',
            markSchedule: true,
          },
    );

  const setSearch = (patch: Partial<typeof search>) =>
    navigate({ to: '.', search: prev => ({ ...prev, ...patch }), replace: true });

  const visibleEps = useMemo(() => {
    const query = q.trim().toLowerCase();
    const filtered = eps.filter(e => {
      if (statusFilter !== 'All' && e.status !== statusFilter) return false;
      if (evidenceFilter !== 'All' && (e.evidence || 'Awaiting evidence') !== evidenceFilter) return false;
      if (query) {
        const sName = (data.staff.find(s => s.id === e.staffId)?.name ?? '').toLowerCase();
        if (!sName.includes(query) && !e.note.toLowerCase().includes(query)) return false;
      }
      return true;
    });
    if (!sort) return filtered;
    const mul = sort.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sort.key === 'name') {
        const an = data.staff.find(s => s.id === a.staffId)?.name ?? '';
        const bn = data.staff.find(s => s.id === b.staffId)?.name ?? '';
        return an.localeCompare(bn) * mul;
      }
      if (sort.key === 'totalDays') return (a.totalDays - b.totalDays) * mul;
      return (a[sort.key] ?? '').localeCompare(b[sort.key] ?? '') * mul;
    });
  }, [eps, statusFilter, evidenceFilter, q, sort, data.staff]);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilterCount = (statusFilter !== 'All' ? 1 : 0) + (evidenceFilter !== 'All' ? 1 : 0);
  const hasFilters = statusFilter !== 'All' || evidenceFilter !== 'All' || q.trim() !== '' || sort !== null;

  const setView = (v: 'blocks' | 'sickness') => navigate({ to: '/sick', search: prev => ({ ...prev, view: v }) });
  const viewSwitch = (
    <VisualScope visualId="routes--app-sick-tsx-Segmented-185-4"><Segmented
      options={[
        { value: 'blocks', label: 'Blocks' },
        { value: 'sickness', label: 'Sickness' },
      ]}
      value={view}
      onChange={setView}
    /></VisualScope>
  );

  // The two halves have different scope: a block ignores the month, so the month picker, the stats and the
  // status filters belong to the sickness view only.
  if (view === 'blocks') {
    return (
      <VisualElement as="div" visualId="routes--app-sick-tsx-div-199-6">
        <VisualScope visualId="routes--app-sick-tsx-PageHeader-200-8"><PageHeader
          title="Absence Log"
          subtitle="Maternity and parental blocks. Auto-schedule never drafts anyone inside one, and a block wins over the grid."
          nav={viewSwitch}
        /></VisualScope>
        <VisualScope visualId="routes--app-sick-tsx-AwayBlocks-205-8"><AwayBlocks staff={sortStaff(rota.allStaff.filter(s => s.active || s.absenceKind))} /></VisualScope>
      </VisualElement>
    );
  }

  return (
    <VisualElement as="div" visualId="routes--app-sick-tsx-div-211-4" className="flex flex-col">
      <VisualScope visualId="routes--app-sick-tsx-PageHeader-212-6"><PageHeader
        title="Absence Log"
        subtitle="One row per sickness episode per calendar month. Record status and evidence only - never the medical reason."
        nav={
          <VisualElement as="div" visualId="routes--app-sick-tsx-div-216-10" className="flex flex-wrap items-center gap-1.5">
            {viewSwitch}
            <VisualScope visualId="routes--app-sick-tsx-RouteMonthNav-218-12"><RouteMonthNav ym={ym} /></VisualScope>
          </VisualElement>
        }
        actions={
          <>
            <VisualElement as={Button} visualId="routes--app-sick-tsx-Button-223-12" className="h-11 rounded-full px-3.5 text-xs font-normal sm:h-9" onClick={() => open()}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Log episode
            </VisualElement>
          </>
        }
      /></VisualScope>
      <VisualElement as="div" visualId="routes--app-sick-tsx-div-230-6" className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4" data-foh-element="summary" style={{ order: visualBlocks.indexOf('summary') }}>
        <VisualScope visualId="routes--app-sick-tsx-Stat-231-8"><Stat label="Justified days" value={count('Justified')} tone="good" /></VisualScope>
        <VisualScope visualId="routes--app-sick-tsx-Stat-232-8"><Stat label="Unjustified days" value={count('Unjustified')} tone={count('Unjustified') ? 'bad' : undefined} /></VisualScope>
        <VisualScope visualId="routes--app-sick-tsx-Stat-233-8"><Stat label="Pending days" value={count('Pending')} tone={count('Pending') ? 'warn' : undefined} /></VisualScope>
        <VisualScope visualId="routes--app-sick-tsx-Stat-234-8"><Stat
          label="Unclassified sick days"
          value={unclassifiedDays}
          hint="Sick on schedule, not on the log"
          tone={unclassifiedDays ? 'bad' : 'good'}
        /></VisualScope>
      </VisualElement>
      {yearRows.length > 0 && (
        <VisualElement as="div" visualId="routes--app-sick-tsx-div-242-8" className="mb-4 overflow-x-auto rounded-lg border border-border bg-card" data-foh-element="year" style={{ order: visualBlocks.indexOf('year') }}>
          <VisualElement as="div" visualId="routes--app-sick-tsx-div-243-10" className="border-b border-border px-3.5 py-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {ym.slice(0, 4)} to date - spells and days
          </VisualElement>
          <VisualElement as="table" visualId="routes--app-sick-tsx-table-246-10" className="w-full text-xs">
            <VisualElement as="thead" visualId="routes--app-sick-tsx-thead-247-12" className="text-[10px] uppercase tracking-wide text-muted-foreground">
              <VisualElement as="tr" visualId="routes--app-sick-tsx-tr-248-14">
                <VisualElement as="th" visualId="routes--app-sick-tsx-th-249-16" className="px-3.5 py-1 text-left font-semibold">Name</VisualElement>
                <VisualElement as="th" visualId="routes--app-sick-tsx-th-250-16" className="px-2 py-1 text-right font-semibold" title="Separate absences">
                  Spells
                </VisualElement>
                <VisualElement as="th" visualId="routes--app-sick-tsx-th-253-16" className="px-3.5 py-1 text-right font-semibold">Days</VisualElement>
              </VisualElement>
            </VisualElement>
            <VisualElement as="tbody" visualId="routes--app-sick-tsx-tbody-262-12">
              {yearRows.map(r => (
                <VisualElement as="tr" visualId="routes--app-sick-tsx-tr-264-16" visualInstance={r.id} key={r.id} className="border-t border-border">
                  <VisualElement as="td" visualId="routes--app-sick-tsx-td-265-18" className="px-3.5 py-1 font-semibold">{r.name}</VisualElement>
                  <VisualElement as="td" visualId="routes--app-sick-tsx-td-266-18" className="px-2 py-1 text-right font-mono tabular-nums">{r.spells}</VisualElement>
                  <VisualElement as="td" visualId="routes--app-sick-tsx-td-267-18" className="px-3.5 py-1 text-right font-mono tabular-nums">{r.days}</VisualElement>
                </VisualElement>
              ))}
            </VisualElement>
          </VisualElement>
        </VisualElement>
      )}

      {bands.length > 0 && (
        <VisualElement as="div" visualId="routes--app-sick-tsx-div-284-8" data-foh-element="alerts" className="mb-4 rounded-lg border border-warning-border bg-warning-subtle p-3.5 dark:bg-warning/10" style={{ order: visualBlocks.indexOf('alerts') }}>
          <VisualElement as="div" visualId="routes--app-sick-tsx-div-285-10" className="mb-1 text-xs font-semibold text-warning">Past the 15 full-pay days this leave year (Art. 31)</VisualElement>
          <VisualElement as="div" visualId="routes--app-sick-tsx-div-286-10" className="flex flex-wrap gap-1.5 text-xs text-warning">
            {bands.map(b => (
              <VisualElement as="span" visualId="routes--app-sick-tsx-span-288-14" visualInstance={b.name} key={b.name} className="rounded-full border border-warning-border px-2 py-0.5">
                {b.name} · {b.used}/90 · {b.tier.toLowerCase()}
              </VisualElement>
            ))}
          </VisualElement>
        </VisualElement>
      )}
      {runs.length > 0 && (
        <VisualElement as="div" visualId="routes--app-sick-tsx-div-296-8" data-foh-element="alerts" className="mb-4 rounded-lg border border-destructive/30 bg-card p-3.5" style={{ order: visualBlocks.indexOf('alerts') }}>
          <VisualElement as="div" visualId="routes--app-sick-tsx-div-297-10" className="mb-2 text-xs font-semibold uppercase tracking-wider text-destructive">
            Sick days on the roster not yet classified
          </VisualElement>
          <VisualElement as="div" visualId="routes--app-sick-tsx-div-300-10" className="flex flex-wrap gap-1.5">
            {runs.map(r => (
              <VisualElement as="button" visualId="routes--app-sick-tsx-button-302-14" visualInstance={r.staffId + r.from}
                key={r.staffId + r.from}
                onClick={() =>
                  setDraft({
                    staffId: r.staffId,
                    fromDate: r.from,
                    toDate: r.to,
                    status: 'Pending',
                    evidence: 'Awaiting evidence',
                    note: 'Added from the Schedule.',
                    markSchedule: false,
                  })
                }
                className="rounded-full border border-border bg-background px-3 py-1 text-xs hover:border-primary active:opacity-70"
              >
                <VisualElement as="span" visualId="routes--app-sick-tsx-span-317-16" className="font-semibold">{name(r.staffId)}</VisualElement> · {shortDate(r.from)}
                {r.to !== r.from && ` → ${shortDate(r.to)}`} · <VisualElement as="span" visualId="routes--app-sick-tsx-span-318-63" className="font-semibold text-primary">Classify</VisualElement>
              </VisualElement>
            ))}
          </VisualElement>
        </VisualElement>
      )}

      {/* Filter & Search Toolbar */}
      <VisualScope visualId="routes--app-sick-tsx-Toolbar-326-6"><Toolbar data-foh-element="filters" style={{ order: visualBlocks.indexOf('filters') }}>
        <div className="hidden flex-wrap items-center gap-2 sm:flex">
          <VisualScope visualId="routes--app-sick-tsx-Segmented-status-327-8"><Segmented
            ariaLabel="Status"
            options={(['All', ...SICK_STATUSES] as const).map(st => ({ value: st, label: st }))}
            value={statusFilter}
            onChange={st => setSearch({ status: st === 'All' ? undefined : st })}
          /></VisualScope>
          <Select value={evidenceFilter} onValueChange={v => setSearch({ evidence: v === 'All' ? undefined : v })}>
            <SelectTrigger className="h-11 w-full rounded-full text-xs font-normal sm:h-9 sm:w-44" aria-label="All evidence">
              <SelectValue placeholder="All evidence" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All evidence</SelectItem>
              {EVIDENCE.map(ev => (
                <SelectItem key={ev} value={ev}>
                  {ev}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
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
        {statusFilter !== 'All' && (
          <button type="button" onClick={() => setSearch({ status: undefined })}
            className="inline-flex h-11 items-center gap-1 rounded-full border border-border bg-card px-2.5 text-xs text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8">
            Status: {statusFilter} <X className="h-3 w-3 text-muted-foreground" aria-hidden />
            <span className="sr-only">Remove status filter</span>
          </button>
        )}
        {evidenceFilter !== 'All' && (
          <button type="button" onClick={() => setSearch({ evidence: undefined })}
            className="inline-flex h-11 items-center gap-1 rounded-full border border-border bg-card px-2.5 text-xs text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8">
            Evidence: {evidenceFilter} <X className="h-3 w-3 text-muted-foreground" aria-hidden />
            <span className="sr-only">Remove evidence filter</span>
          </button>
        )}
        <VisualScope visualId="routes--app-sick-tsx-SearchInput-355-8"><SearchInput value={q} onChange={v => setSearch({ q: v || undefined })} placeholder="Search staff or note…" /></VisualScope>
        {hasFilters && (
          <VisualElement as={Button} visualId="routes--app-sick-tsx-Button-357-10"
            type="button"
            variant="ghost"
            onClick={() => {
              setSort(null);
              setSearch({ status: undefined, evidence: undefined, q: undefined });
            }}
            className="h-11 rounded-full px-3 text-xs font-normal text-primary hover:bg-primary/5 sm:h-9"
          >
            Reset ({visibleEps.length}/{eps.length})
          </VisualElement>
        )}
      </Toolbar></VisualScope>

      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl pb-safe">
          <SheetHeader className="text-left">
            <SheetTitle className="text-sm font-semibold">Filters</SheetTitle>
          </SheetHeader>
          <div className="space-y-4">
            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Status</h3>
              <OptionTiles ariaLabel="Status" options={(['All', ...SICK_STATUSES] as const).map(st => ({ value: st as string, label: st }))} value={statusFilter} onChange={st => setSearch({ status: st === 'All' ? undefined : (st as (typeof SICK_STATUSES)[number]) })} />
            </div>
            <div>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Evidence</h3>
              <OptionTiles ariaLabel="Evidence" options={['All', ...EVIDENCE].map(ev => ({ value: ev as string, label: ev }))} value={evidenceFilter} onChange={ev => setSearch({ evidence: ev === 'All' ? undefined : (ev as (typeof EVIDENCE)[number]) })} />
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <VisualElement as="div" visualId="routes--app-sick-tsx-div-371-6" data-foh-element="episodes" className="overflow-auto rounded-lg border border-border bg-card" style={{ order: visualBlocks.indexOf('episodes') }}>
        {/* Phones get cards: ten columns cannot be read at 360px, they can only be scrolled. */}
        <div className="divide-y divide-border sm:hidden">
          {visibleEps.map(e => {
            const used = sickDaysUsed(data.sick, e.staffId, e.toDate.slice(0, 4));
            return (
              <div key={e.id} className="px-3 py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">{name(e.staffId)}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {shortDate(e.fromDate)} – {shortDate(e.toDate)} · {e.totalDays} day{e.totalDays === 1 ? '' : 's'} · {e.month}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {used}/90 · {sickTierForDay(used).toLowerCase()}
                    </div>
                  </div>
                  <Pill tone={e.status === 'Justified' ? 'good' : e.status === 'Unjustified' ? 'bad' : 'warn'}>{e.status}</Pill>
                </div>
                {e.note && <div className="mt-1 text-xs text-muted-foreground">{e.note}</div>}
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-xs text-muted-foreground">
                    {e.evidence}
                    {e.certificates.map(c => (
                      <a key={c.url} href={c.url} target="_blank" rel="noreferrer" className="ml-1 inline-flex text-primary" title={c.filename}>
                        <FileCheck2 className="h-3.5 w-3.5" />
                      </a>
                    ))}
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <Button aria-label="Edit this sick episode" size="icon" variant="ghost" className="h-11 w-11 rounded-full sm:h-9 sm:w-9" onClick={() => open(e)}>
                      <Pencil className="h-3 w-3" />
                    </Button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button aria-label="Delete this sick episode" size="icon" variant="ghost" className="h-11 w-11 rounded-full sm:h-9 sm:w-9">
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent className="rounded-lg">
                        <AlertDialogHeader>
                          <AlertDialogTitle>Delete this sick episode?</AlertDialogTitle>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel className="h-11 rounded-full sm:h-9">Cancel</AlertDialogCancel>
                          <AlertDialogAction className="h-11 rounded-full sm:h-9" onClick={() => remove.mutate(e.id)}>Delete</AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </span>
                </div>
              </div>
            );
          })}
          {visibleEps.length === 0 && (
            <div className="p-6 text-center text-sm text-muted-foreground">
              {eps.length === 0 ? `No sick episodes in ${monthLabel(ym)}.` : 'No sick episodes match the current filters.'}
            </div>
          )}
        </div>
        <VisualElement as="table" visualId="routes--app-sick-tsx-table-372-8" className="hidden w-full text-xs sm:table">
          <VisualElement as="thead" visualId="routes--app-sick-tsx-thead-373-10" className="bg-muted text-left text-xs text-muted-foreground">
            <VisualElement as="tr" visualId="routes--app-sick-tsx-tr-374-12">
              <VisualScope visualId="routes--app-sick-tsx-SortableHeader-375-14"><SortableHeader
                label="Name"
                sortKey="name"
                sort={sort}
                onSort={setSort}
                defaultDir="asc"
                align="left"
                className="px-3"
              /></VisualScope>
              <VisualScope visualId="routes--app-sick-tsx-SortableHeader-384-14"><SortableHeader label="From" sortKey="fromDate" sort={sort} onSort={setSort} align="left" /></VisualScope>
              <VisualScope visualId="routes--app-sick-tsx-SortableHeader-385-14"><SortableHeader label="To" sortKey="toDate" sort={sort} onSort={setSort} align="left" /></VisualScope>
              <VisualElement as="th" visualId="routes--app-sick-tsx-th-386-14" className="px-2 py-2 font-semibold">Month</VisualElement>
              <VisualScope visualId="routes--app-sick-tsx-SortableHeader-387-14"><SortableHeader label="Days" sortKey="totalDays" sort={sort} onSort={setSort} align="left" /></VisualScope>
              <VisualElement as="th" visualId="routes--app-sick-tsx-th-388-14" className="px-2 py-2 font-semibold">Year</VisualElement>
              <VisualScope visualId="routes--app-sick-tsx-SortableHeader-389-14"><SortableHeader label="Status" sortKey="status" sort={sort} onSort={setSort} defaultDir="asc" align="left" /></VisualScope>
              <VisualScope visualId="routes--app-sick-tsx-SortableHeader-390-14"><SortableHeader
                label="Evidence"
                sortKey="evidence"
                sort={sort}
                onSort={setSort}
                defaultDir="asc"
                align="left"
              /></VisualScope>
              <VisualElement as="th" visualId="routes--app-sick-tsx-th-398-14" className="px-2 py-2 font-semibold">Note</VisualElement>
              <VisualElement as="th" visualId="routes--app-sick-tsx-th-399-14" />
            </VisualElement>
          </VisualElement>
          <VisualElement as="tbody" visualId="routes--app-sick-tsx-tbody-402-10">
            {visibleEps.map(e => (
              <VisualElement as="tr" visualId="routes--app-sick-tsx-tr-404-14" visualInstance={e.id} key={e.id} className="border-t border-border hover:bg-muted/20">
                <VisualElement as="td" visualId="routes--app-sick-tsx-td-405-16" className="px-3 py-1.5 font-semibold">{name(e.staffId)}</VisualElement>
                <VisualElement as="td" visualId="routes--app-sick-tsx-td-406-16">{shortDate(e.fromDate)}</VisualElement>
                <VisualElement as="td" visualId="routes--app-sick-tsx-td-407-16">{shortDate(e.toDate)}</VisualElement>
                <VisualElement as="td" visualId="routes--app-sick-tsx-td-408-16" className="text-muted-foreground">{e.month}</VisualElement>
                <VisualElement as="td" visualId="routes--app-sick-tsx-td-409-16" className="font-mono tabular-nums">{e.totalDays}</VisualElement>
                <VisualElement as="td" visualId="routes--app-sick-tsx-td-410-16" className="whitespace-nowrap text-muted-foreground">
                  {sickDaysUsed(data.sick, e.staffId, e.toDate.slice(0, 4))}/90 ·{' '}
                  {sickTierForDay(sickDaysUsed(data.sick, e.staffId, e.toDate.slice(0, 4))).toLowerCase()}
                </VisualElement>
                <VisualElement as="td" visualId="routes--app-sick-tsx-td-414-16">
                  <VisualScope visualId="routes--app-sick-tsx-Pill-415-18"><Pill tone={e.status === 'Justified' ? 'good' : e.status === 'Unjustified' ? 'bad' : 'warn'}>
                    {e.status}
                  </Pill></VisualScope>
                </VisualElement>
                <VisualElement as="td" visualId="routes--app-sick-tsx-td-419-16">
                  {e.evidence}
                  {e.certificates.map(c => (
                    <VisualElement as="a" visualId="routes--app-sick-tsx-a-422-20" visualInstance={c.url}
                      key={c.url}
                      href={c.url}
                      target="_blank"
                      rel="noreferrer"
                      className="ml-1 inline-flex text-primary"
                      title={c.filename}
                    >
                      <FileCheck2 className="h-3.5 w-3.5" />
                    </VisualElement>
                  ))}
                </VisualElement>
                <VisualElement as="td" visualId="routes--app-sick-tsx-td-434-16" className="max-w-[220px] truncate text-muted-foreground" title={e.note}>
                  {e.note}
                </VisualElement>
                <VisualElement as="td" visualId="routes--app-sick-tsx-td-437-16" className="whitespace-nowrap pr-2 text-right">
                  <VisualElement as={Button} visualId="routes--app-sick-tsx-Button-438-18"
                    aria-label="Edit this sick episode"
                    size="icon"
                    variant="ghost"
                    className="h-11 w-11 rounded-full sm:h-9 sm:w-9"
                    onClick={() => open(e)}
                  >
                    <Pencil className="h-3 w-3" />
                  </VisualElement>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <VisualElement as={Button} visualId="routes--app-sick-tsx-Button-449-22"
                        aria-label="Delete this sick episode"
                        size="icon"
                        variant="ghost"
                        className="h-11 w-11 rounded-full sm:h-9 sm:w-9"
                      >
                        <Trash2 className="h-3 w-3" />
                      </VisualElement>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="rounded-lg">
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete this sick episode?</AlertDialogTitle>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel className="h-11 rounded-full sm:h-9">Cancel</AlertDialogCancel>
                        <AlertDialogAction className="h-11 rounded-full sm:h-9" onClick={() => remove.mutate(e.id)}>
                          Delete
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </VisualElement>
              </VisualElement>
            ))}
            {visibleEps.length === 0 && (
              <VisualElement as="tr" visualId="routes--app-sick-tsx-tr-474-14">
                <VisualElement as="td" visualId="routes--app-sick-tsx-td-475-16" colSpan={10} className="p-6 text-center text-muted-foreground">
                  {eps.length === 0
                    ? `No sick episodes in ${monthLabel(ym)}.`
                    : 'No sick episodes match the current filters.'}
                </VisualElement>
              </VisualElement>
            )}
          </VisualElement>
        </VisualElement>
      </VisualElement>
      {draft && <VisualScope visualId="routes--app-sick-tsx-SickDialog-485-16"><SickDialog draft={draft} rota={rota} onClose={() => setDraft(null)} /></VisualScope>}
    </VisualElement>
  );
}

function SickDialog({ draft, rota, onClose }: { draft: Draft; rota: Rota; onClose: () => void }) {
  const [d, setD] = useState(draft);
  const save = useRosterMutation(
    () => saveSick({ data: { ...d, staffName: rota.data.staff.find(s => s.id === d.staffId)?.name ?? '' } }),
    'Sick episode saved',
  );
  const crosses = d.fromDate.slice(0, 7) !== d.toDate.slice(0, 7);
  const valid = d.staffId && d.fromDate && d.toDate && d.toDate >= d.fromDate;
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()}>
      <ResponsiveDialogContent className="rounded-lg">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>{d.id ? 'Edit' : 'Log'} sick episode</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <VisualElement as="div" visualId="routes--app-sick-tsx-div-504-8" className="grid gap-3">
          <VisualElement as="div" visualId="routes--app-sick-tsx-div-505-10" className="space-y-1">
            <VisualElement as={Label} visualId="routes--app-sick-tsx-Label-506-12" className="text-xs">Staff member</VisualElement>
            <Select value={d.staffId} onValueChange={v => setD({ ...d, staffId: v })}>
              <SelectTrigger className="h-9" aria-label="Choose…">
                <SelectValue placeholder="Choose…" />
              </SelectTrigger>
              <SelectContent>
                {sortStaff(rota.staff).map(s => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </VisualElement>
          <VisualElement as="div" visualId="routes--app-sick-tsx-div-520-10" className="grid grid-cols-2 gap-2.5">
            <VisualElement as="div" visualId="routes--app-sick-tsx-div-521-12" className="space-y-1">
              <VisualElement as={Label} visualId="routes--app-sick-tsx-Label-522-14" className="text-xs">From</VisualElement>
              <VisualElement as="input" visualId="routes--app-sick-tsx-input-523-14"
                type="date"
                className="h-11 w-full rounded-lg border border-border bg-background px-3 text-xs sm:h-9"
                value={d.fromDate}
                onChange={e => setD({ ...d, fromDate: e.target.value })}
              />
            </VisualElement>
            <VisualElement as="div" visualId="routes--app-sick-tsx-div-530-12" className="space-y-1">
              <VisualElement as={Label} visualId="routes--app-sick-tsx-Label-531-14" className="text-xs">To</VisualElement>
              <VisualElement as="input" visualId="routes--app-sick-tsx-input-532-14"
                type="date"
                className="h-11 w-full rounded-lg border border-border bg-background px-3 text-xs sm:h-9"
                value={d.toDate}
                onChange={e => setD({ ...d, toDate: e.target.value })}
              />
            </VisualElement>
          </VisualElement>
          {d.toDate < d.fromDate && (
            <VisualElement as="p" role="alert" visualId="routes--app-sick-tsx-p-541-12" className="text-xs text-destructive">The To date must be on or after the From date.</VisualElement>
          )}
          {crosses && (
            <VisualElement as="p" visualId="routes--app-sick-tsx-p-544-12" className="rounded-lg bg-warning-subtle p-2 text-xs text-warning">
              This episode crosses a month end - it will be saved as one row per calendar month.
            </VisualElement>
          )}
          <VisualElement as="div" visualId="routes--app-sick-tsx-div-548-10" className="grid grid-cols-2 gap-2.5">
            <VisualElement as="div" visualId="routes--app-sick-tsx-div-549-12" className="space-y-1">
              <VisualElement as={Label} visualId="routes--app-sick-tsx-Label-550-14" className="text-xs">Status</VisualElement>
              <Select value={d.status} onValueChange={v => setD({ ...d, status: v as Draft['status'] })}>
                <SelectTrigger aria-label="Status" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SICK_STATUSES.map(s => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </VisualElement>
            <VisualElement as="div" visualId="routes--app-sick-tsx-div-564-12" className="space-y-1">
              <VisualElement as={Label} visualId="routes--app-sick-tsx-Label-565-14" className="text-xs">Evidence</VisualElement>
              <Select value={d.evidence} onValueChange={v => setD({ ...d, evidence: v as Draft['evidence'] })}>
                <SelectTrigger aria-label="Evidence" className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EVIDENCE.map(s => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </VisualElement>
          </VisualElement>
          <VisualElement as="div" visualId="routes--app-sick-tsx-div-580-10" className="space-y-1">
            <VisualElement as={Label} visualId="routes--app-sick-tsx-Label-581-12" className="text-xs">Note (no medical details)</VisualElement>
            <VisualElement as={Textarea} aria-label="Note (no medical details)" visualId="routes--app-sick-tsx-Textarea-582-12" value={d.note} onChange={e => setD({ ...d, note: e.target.value })} rows={2} />
          </VisualElement>
          <VisualElement as="div" visualId="routes--app-sick-tsx-div-584-10" className="flex items-center gap-2">
            <Switch checked={d.markSchedule} onCheckedChange={v => setD({ ...d, markSchedule: v })} />
            <VisualElement as={Label} visualId="routes--app-sick-tsx-Label-586-12" className="text-xs font-normal">Also mark these days as Sick on the schedule</VisualElement>
          </VisualElement>
        </VisualElement>
        <ResponsiveDialogFooter>
          <VisualElement as={Button} visualId="routes--app-sick-tsx-Button-590-10" variant="outline" className="h-11 rounded-full text-xs sm:h-9" onClick={onClose}>
            Cancel
          </VisualElement>
          <VisualElement as={Button} visualId="routes--app-sick-tsx-Button-593-10"
            className="h-11 rounded-full text-xs sm:h-9"
            disabled={!valid || save.isPending}
            title={!valid ? 'Choose staff, dates and status first' : undefined}
            onClick={() => save.mutate(undefined, { onSuccess: onClose })}
          >
            {save.isPending ? 'Saving…' : 'Save'}
          </VisualElement>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
