import { VisualElement, VisualScope } from '../../components/visual-content';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogFooter, ResponsiveDialogHeader, ResponsiveDialogTitle } from '../../components/responsive-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { cn } from '@project/components/lib/utils';
import {
  RouteError,
  DeptGroupTabs,
  PageHeader,
  PageSkeleton,
  Pill,
  RouteMonthNav,
  SearchInput,
  ShiftChip,
  SortableHeader,
  Stat,
  type SortState,
  ConfirmButton,
} from '../../components/bits';
import { monthQuery, useMonthRota, useRosterMutation, visualLayoutQuery } from '../../lib/queries';
import { groupMatches, shortDate, sortStaff, todayIso, type Rota } from '../../lib/rota';
import {
  deleteHoliday,
  deleteLieu,
  importHolidays,
  importHolidaysFromCountry,
  saveHoliday,
  saveLieu,
} from '../../lib/roster.functions';
import { DEPT_GROUP_FILTERS, LIEU_TYPES } from '../../lib/types';

export const Route = createFileRoute('/_app/ph')({
  validateSearch: z.object({
    month: z.string().optional(),
    filter: z.enum(DEPT_GROUP_FILTERS).optional(),
    status: z.string().optional(),
    q: z.string().optional(),
    logType: z.string().optional(),
    logStaff: z.string().optional(),
  }),
  loaderDeps: ({ search }) => ({ ym: search.month ?? todayIso().slice(0, 7) }),
  loader: ({ context, deps }) => context.queryClient.query(monthQuery(deps.ym)),
  head: () => ({ meta: [{ title: 'PH Tracker · D3 FOH' }] }),
  pendingComponent: PageSkeleton,
  errorComponent: RouteError,
  component: PhPage,
});

type BalanceSortKey = 'name' | 'phWorked' | 'earned' | 'bf' | 'adjust' | 'taken' | 'balance';

function PhPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const ym = search.month ?? todayIso().slice(0, 7);
  const filter = search.filter ?? 'All';
  const statusFilter = search.status ?? 'All';
  const q = search.q ?? '';
  const logType = search.logType ?? 'All';
  const logStaff = search.logStaff ?? 'All';
  const [sort, setSort] = useState<SortState<BalanceSortKey>>(null);

  const { rota, data } = useMonthRota(ym);
  const { data: visualLayout } = useQuery(visualLayoutQuery('ph-ledger'));
  const visualBlocks = visualLayout?.blocks ?? ['summary', 'holidays', 'filters', 'balances', 'ledger'];
  const [lieuOpen, setLieuOpen] = useState(false);
  const staff = sortStaff(rota.staff);
  const rows = useMemo(() => staff.map(s => ({ s, l: rota.lieu(s.id) })), [staff, rota]);
  const hCode = new Map(data.holidayEntries.map(e => [`${e.staffId}|${e.date}`, e.code]));
  const alert = data.settings.phLieuAlert;
  const total = (k: 'phWorked' | 'earned' | 'taken' | 'balance') => rows.reduce((a, r) => a + r.l[k], 0);
  const removeLieu = useRosterMutation((id: string) => deleteLieu({ data: { id } }), 'Ledger row removed');

  const setSearch = (patch: Partial<typeof search>) =>
    navigate({ to: '.', search: prev => ({ ...prev, ...patch }), replace: true });

  const statusOf = (bal: number) => (bal > alert ? 'Schedule lieu' : bal < 0 ? 'Negative' : bal > 0 ? 'Lieu owed' : 'Clear');

  const visibleRows = useMemo(() => {
    const query = q.trim().toLowerCase();
    const filtered = rows.filter(({ s, l }) => {
      if (!groupMatches(s, filter)) return false;
      if (statusFilter !== 'All' && statusOf(l.balance) !== statusFilter) return false;
      if (query && !s.name.toLowerCase().includes(query) && !s.department.toLowerCase().includes(query)) return false;
      return true;
    });
    if (!sort) return filtered;
    const mul = sort.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sort.key === 'name') return a.s.name.localeCompare(b.s.name) * mul;
      return (a.l[sort.key] - b.l[sort.key]) * mul;
    });
  }, [rows, filter, statusFilter, q, sort, alert]);

  const visibleLog = useMemo(() => {
    return [...data.lieu]
      .filter(l => {
        if (logType !== 'All' && l.type !== logType) return false;
        if (logStaff !== 'All' && l.staffId !== logStaff) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [data.lieu, logType, logStaff]);

  const hasFilters = filter !== 'All' || statusFilter !== 'All' || q.trim() !== '' || sort !== null;

  return (
    <VisualElement as="div" visualId="routes--app-ph-tsx-div-113-4" className="flex flex-col">
      <VisualScope visualId="routes--app-ph-tsx-PageHeader-114-6"><PageHeader
        title="PH & Lieu Ledger"
        subtitle={`Working a public holiday earns ${data.settings.phLieuRate.toFixed(1)} day in lieu. Balance = b/f + earned + adjustments − taken.`}
        nav={<VisualScope visualId="routes--app-ph-tsx-RouteMonthNav-117-13"><RouteMonthNav ym={ym} /></VisualScope>}
        actions={
          <>
            <VisualElement as={Button} visualId="routes--app-ph-tsx-Button-120-12" className="h-11 rounded-full px-5 text-xs font-normal sm:h-9" onClick={() => setLieuOpen(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Ledger entry
            </VisualElement>
          </>
        }
      /></VisualScope>
      <VisualElement as="div" visualId="routes--app-ph-tsx-div-127-6" className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-foh-element="summary" style={{ order: visualBlocks.indexOf('summary') }}>
        <VisualScope visualId="routes--app-ph-tsx-Stat-128-8"><Stat label="PH days on calendar" value={data.holidays.length} /></VisualScope>
        <VisualScope visualId="routes--app-ph-tsx-Stat-129-8"><Stat label="PH worked (staff-days)" value={total('phWorked')} /></VisualScope>
        <VisualScope visualId="routes--app-ph-tsx-Stat-130-8"><Stat label="Lieu earned" value={total('earned').toFixed(1)} /></VisualScope>
        <VisualScope visualId="routes--app-ph-tsx-Stat-131-8"><Stat label="Lieu taken" value={total('taken').toFixed(1)} /></VisualScope>
        <VisualScope visualId="routes--app-ph-tsx-Stat-132-8"><Stat
          label={`Staff over ${alert.toFixed(1)} days`}
          value={rows.filter(r => r.l.balance > alert).length}
          tone={rows.some(r => r.l.balance > alert) ? 'bad' : 'good'}
        /></VisualScope>
      </VisualElement>
      <VisualElement as="div" visualId="routes--app-ph-tsx-div-138-6" data-foh-element="holidays" style={{ order: visualBlocks.indexOf('holidays') }}><VisualScope visualId="routes--app-ph-tsx-HolidayCalendar-138-91"><HolidayCalendar rota={rota} /></VisualScope></VisualElement>

      {/* Unified Department/Group & Search Toolbar */}
      <VisualElement as="div" visualId="routes--app-ph-tsx-div-141-6" className="mb-5 flex flex-wrap items-center gap-2.5 rounded-lg border border-border bg-card p-3" data-foh-element="filters" style={{ order: visualBlocks.indexOf('filters') }}>
        <VisualScope visualId="routes--app-ph-tsx-DeptGroupTabs-142-8"><DeptGroupTabs value={filter} onChange={v => setSearch({ filter: v === 'All' ? undefined : v })} /></VisualScope>
        <Select value={statusFilter} onValueChange={v => setSearch({ status: v === 'All' ? undefined : v })}>
          <SelectTrigger className="h-11 w-full rounded-full text-xs font-normal sm:h-9 sm:w-44" aria-label="Status filter">
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="All">All statuses</SelectItem>
            <SelectItem value="Schedule lieu">Schedule lieu</SelectItem>
            <SelectItem value="Negative">Negative</SelectItem>
            <SelectItem value="Lieu owed">Lieu owed</SelectItem>
            <SelectItem value="Clear">Clear</SelectItem>
          </SelectContent>
        </Select>
        <VisualScope visualId="routes--app-ph-tsx-SearchInput-155-8"><SearchInput value={q} onChange={v => setSearch({ q: v || undefined })} placeholder="Search staff…" /></VisualScope>
        {hasFilters && (
          <VisualElement as={Button} visualId="routes--app-ph-tsx-Button-157-10"
            type="button"
            variant="ghost"
            onClick={() => {
              setSort(null);
              setSearch({ filter: undefined, status: undefined, q: undefined });
            }}
            className="h-11 rounded-full px-4 text-xs font-normal text-primary hover:bg-primary/5 sm:h-9"
          >
            Reset ({visibleRows.length}/{rows.length})
          </VisualElement>
        )}
      </VisualElement>

      <VisualElement as="div" visualId="routes--app-ph-tsx-div-171-6" className="mb-8 overflow-auto rounded-lg border border-border bg-card" data-foh-element="balances" style={{ order: visualBlocks.indexOf('balances') }}>
      {/* Phones get cards: a column per public holiday plus eight figures cannot be read at 360px. */}
      <div className="divide-y divide-border sm:hidden">
        {visibleRows.length === 0 && (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">No staff match the current filters.</div>
        )}
        {visibleRows.map(({ s, l }) => (
          <div key={s.id} className="px-3 py-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold">{s.name}</div>
                <div className="text-xs text-muted-foreground">{s.department}</div>
              </div>
              {l.balance > alert ? (
                <Pill tone="bad">Schedule lieu</Pill>
              ) : l.balance < 0 ? (
                <Pill tone="bad">Negative</Pill>
              ) : l.balance > 0 ? (
                <Pill tone="warn">Lieu owed</Pill>
              ) : (
                <Pill tone="muted">Clear</Pill>
              )}
            </div>
            <div className="mt-1.5 grid grid-cols-3 gap-x-3 gap-y-1 text-xs tabular-nums">
              <span><span className="text-muted-foreground">PH worked </span>{l.phWorked}</span>
              <span><span className="text-muted-foreground">Earned </span>{l.earned.toFixed(1)}</span>
              <span><span className="text-muted-foreground">b/f </span>{l.bf.toFixed(1)}</span>
              <span><span className="text-muted-foreground">Adjust </span>{l.adjust.toFixed(1)}</span>
              <span><span className="text-muted-foreground">Taken </span>{l.taken.toFixed(1)}</span>
              <span className={cn('font-semibold', (l.balance > alert || l.balance < 0) && 'text-danger')}>
                <span className="font-normal text-muted-foreground">Balance </span>{l.balance.toFixed(1)}
              </span>
            </div>
            {data.holidays.length > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                {data.holidays.map(h => (
                  <span key={h.id} className="inline-flex items-center gap-1">
                    <span className="text-muted-foreground">{h.name}</span>
                    <ShiftChip code={hCode.get(`${s.id}|${h.date}`) ?? ''} rota={rota} />
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
        <VisualElement as="table" visualId="routes--app-ph-tsx-table-172-8" className="hidden w-full text-sm sm:table">
          <VisualElement as="thead" visualId="routes--app-ph-tsx-thead-173-10" className="bg-muted text-xs text-muted-foreground">
            <VisualElement as="tr" visualId="routes--app-ph-tsx-tr-174-12">
              <VisualScope visualId="routes--app-ph-tsx-SortableHeader-175-14"><SortableHeader
                label="Name"
                sortKey="name"
                sort={sort}
                onSort={setSort}
                defaultDir="asc"
                align="left"
                className="px-4"
              /></VisualScope>
              {data.holidays.map(h => (
                <VisualElement as="th" visualId="routes--app-ph-tsx-th-185-16" visualInstance={h.id} key={h.id} className="px-2 text-center font-semibold">
                  <VisualElement as="div" visualId="routes--app-ph-tsx-div-186-18" className="text-warning">{h.name}</VisualElement>
                  {shortDate(h.date)}
                </VisualElement>
              ))}
              <VisualScope visualId="routes--app-ph-tsx-SortableHeader-190-14"><SortableHeader label="PH worked" sortKey="phWorked" sort={sort} onSort={setSort} /></VisualScope>
              <VisualScope visualId="routes--app-ph-tsx-SortableHeader-191-14"><SortableHeader label="Earned" sortKey="earned" sort={sort} onSort={setSort} /></VisualScope>
              <VisualScope visualId="routes--app-ph-tsx-SortableHeader-192-14"><SortableHeader label="b/f" sortKey="bf" sort={sort} onSort={setSort} /></VisualScope>
              <VisualScope visualId="routes--app-ph-tsx-SortableHeader-193-14"><SortableHeader label="Adjust" sortKey="adjust" sort={sort} onSort={setSort} /></VisualScope>
              <VisualScope visualId="routes--app-ph-tsx-SortableHeader-194-14"><SortableHeader label="Taken" sortKey="taken" sort={sort} onSort={setSort} /></VisualScope>
              <VisualScope visualId="routes--app-ph-tsx-SortableHeader-195-14"><SortableHeader label="Balance" sortKey="balance" sort={sort} onSort={setSort} /></VisualScope>
              <VisualElement as="th" visualId="routes--app-ph-tsx-th-196-14" className="px-2 font-semibold">Status</VisualElement>
            </VisualElement>
          </VisualElement>
          <VisualElement as="tbody" visualId="routes--app-ph-tsx-tbody-199-10">
            {visibleRows.length === 0 ? (
              <VisualElement as="tr" visualId="routes--app-ph-tsx-tr-201-14">
                <VisualElement as="td" visualId="routes--app-ph-tsx-td-202-16" colSpan={data.holidays.length + 8} className="px-6 py-8 text-center text-sm text-muted-foreground">
                  No staff match the current filters.
                </VisualElement>
              </VisualElement>
            ) : (
              visibleRows.map(({ s, l }) => (
                <VisualElement as="tr" visualId="routes--app-ph-tsx-tr-208-16" visualInstance={s.id} key={s.id} className="border-t border-border hover:bg-muted/20">
                  <VisualElement as="td" visualId="routes--app-ph-tsx-td-209-18" className="px-4 py-2 font-semibold">
                    {s.name}
                    <VisualElement as="span" visualId="routes--app-ph-tsx-span-211-20" className="ml-2 text-xs font-normal text-muted-foreground">{s.department}</VisualElement>
                  </VisualElement>
                  {data.holidays.map(h => (
                    <VisualElement as="td" visualId="routes--app-ph-tsx-td-214-20" visualInstance={h.id} key={h.id} className="px-2 text-center">
                      <VisualScope visualId="routes--app-ph-tsx-ShiftChip-215-22"><ShiftChip code={hCode.get(`${s.id}|${h.date}`) ?? ''} rota={rota} /></VisualScope>
                    </VisualElement>
                  ))}
                  <VisualElement as="td" visualId="routes--app-ph-tsx-td-218-18" className="text-center font-mono tabular-nums">{l.phWorked}</VisualElement>
                  <VisualElement as="td" visualId="routes--app-ph-tsx-td-219-18" className="text-center font-mono tabular-nums">{l.earned.toFixed(1)}</VisualElement>
                  <VisualElement as="td" visualId="routes--app-ph-tsx-td-220-18" className="text-center font-mono tabular-nums">{l.bf.toFixed(1)}</VisualElement>
                  <VisualElement as="td" visualId="routes--app-ph-tsx-td-221-18" className="text-center font-mono tabular-nums">{l.adjust.toFixed(1)}</VisualElement>
                  <VisualElement as="td" visualId="routes--app-ph-tsx-td-222-18" className="text-center font-mono tabular-nums">{l.taken.toFixed(1)}</VisualElement>
                  <VisualElement as="td" visualId="routes--app-ph-tsx-td-223-18"
                    className={cn(
                      'text-center font-mono font-semibold tabular-nums',
                      l.balance > alert && 'text-destructive',
                      l.balance < 0 && 'text-destructive',
                    )}
                  >
                    {l.balance.toFixed(1)}
                  </VisualElement>
                  <VisualElement as="td" visualId="routes--app-ph-tsx-td-232-18" className="text-center">
                    {l.balance > alert ? (
                      <VisualScope visualId="routes--app-ph-tsx-Pill-234-22"><Pill tone="bad">Schedule lieu</Pill></VisualScope>
                    ) : l.balance < 0 ? (
                      <VisualScope visualId="routes--app-ph-tsx-Pill-236-22"><Pill tone="bad">Negative</Pill></VisualScope>
                    ) : l.balance > 0 ? (
                      <VisualScope visualId="routes--app-ph-tsx-Pill-238-22"><Pill tone="warn">Lieu owed</Pill></VisualScope>
                    ) : (
                      <VisualScope visualId="routes--app-ph-tsx-Pill-240-22"><Pill tone="muted">Clear</Pill></VisualScope>
                    )}
                  </VisualElement>
                </VisualElement>
              ))
            )}
          </VisualElement>
        </VisualElement>
      </VisualElement>
      <VisualElement as="section" visualId="routes--app-ph-tsx-section-249-6" className="overflow-x-auto rounded-lg border border-border bg-card" data-foh-element="ledger" style={{ order: visualBlocks.indexOf('ledger') }}>
        <VisualElement as="div" visualId="routes--app-ph-tsx-div-250-8" className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
          <VisualElement as="h2" visualId="routes--app-ph-tsx-h2-251-10" className="text-sm font-semibold">PH log (b/f, adjustments, lieu taken)</VisualElement>
          <VisualElement as="div" visualId="routes--app-ph-tsx-div-252-10" className="flex flex-wrap items-center gap-2">
            <Select value={logStaff} onValueChange={v => setSearch({ logStaff: v === 'All' ? undefined : v })}>
              <SelectTrigger aria-label="PH log (b/f, adjustments, lieu taken)" className="h-11 w-full rounded-full text-xs sm:h-9 sm:w-44">
                <SelectValue placeholder="All staff" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">All staff</SelectItem>
                {staff.map(s => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={logType} onValueChange={v => setSearch({ logType: v === 'All' ? undefined : v })}>
              <SelectTrigger aria-label="PH log (b/f, adjustments, lieu taken)" className="h-11 w-full rounded-full text-xs sm:h-9 sm:w-40">
                <SelectValue placeholder="All types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">All types</SelectItem>
                {LIEU_TYPES.map(t => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </VisualElement>
        </VisualElement>
        <div className="divide-y divide-border sm:hidden">
          {visibleLog.map(l => (
            <div key={l.id} className="flex items-start justify-between gap-2 px-3 py-2.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-semibold">{data.staff.find(s => s.id === l.staffId)?.name ?? 'Unknown'}</span>
                  <Pill tone={l.type === 'PH taken' ? 'warn' : 'muted'}>{l.type}</Pill>
                  <span className="text-muted-foreground">{l.date ? shortDate(l.date) : '—'}</span>
                </div>
                <div className="mt-0.5 text-xs text-muted-foreground">{l.description}</div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <span className="font-mono text-xs tabular-nums">{l.amount > 0 ? '+' : ''}{l.amount}</span>
                <ConfirmButton
                  variant="ghost"
                  ariaLabel="Delete ledger row"
                  className="h-11 w-11 rounded-full p-0 sm:h-9 sm:w-9"
                  title="Delete this ledger row?"
                  description={`${shortDate(l.date)} · ${l.type} · ${l.amount > 0 ? '+' : ''}${l.amount}. This cannot be undone.`}
                  confirmLabel="Delete row"
                  onConfirm={() => removeLieu.mutate(l.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </ConfirmButton>
              </div>
            </div>
          ))}
          {visibleLog.length === 0 && (
            <div className="p-6 text-center text-sm text-muted-foreground">
              {data.lieu.length === 0
                ? 'No ledger entries yet. Add a “PH taken” row when someone takes a lieu day.'
                : 'No ledger entries match the current filters.'}
            </div>
          )}
        </div>
        <VisualElement as="table" visualId="routes--app-ph-tsx-table-281-8" className="hidden w-full text-sm sm:table">
          <VisualElement as="tbody" visualId="routes--app-ph-tsx-tbody-282-10">
            {visibleLog.map(l => (
              <VisualElement as="tr" visualId="routes--app-ph-tsx-tr-284-14" visualInstance={l.id} key={l.id} className="border-t border-border first:border-t-0 hover:bg-muted/20">
                <VisualElement as="td" visualId="routes--app-ph-tsx-td-285-16" className="px-5 py-2.5">{l.date ? shortDate(l.date) : '—'}</VisualElement>
                <VisualElement as="td" visualId="routes--app-ph-tsx-td-286-16" className="font-semibold">{data.staff.find(s => s.id === l.staffId)?.name ?? 'Unknown'}</VisualElement>
                <VisualElement as="td" visualId="routes--app-ph-tsx-td-287-16">
                  <VisualScope visualId="routes--app-ph-tsx-Pill-288-18"><Pill tone={l.type === 'PH taken' ? 'warn' : 'muted'}>{l.type}</Pill></VisualScope>
                </VisualElement>
                <VisualElement as="td" visualId="routes--app-ph-tsx-td-290-16" className="font-mono tabular-nums">
                  {l.amount > 0 ? '+' : ''}
                  {l.amount}
                </VisualElement>
                <VisualElement as="td" visualId="routes--app-ph-tsx-td-294-16" className="text-xs text-muted-foreground">{l.description}</VisualElement>
                <VisualElement as="td" visualId="routes--app-ph-tsx-td-295-16" className="pr-3 text-right">
                  <VisualScope visualId="routes--app-ph-tsx-ConfirmButton-296-18"><ConfirmButton
                    variant="ghost"
                    ariaLabel="Delete ledger row"
                    className="h-11 w-11 rounded-full sm:h-9 sm:w-9"
                    title="Delete this ledger row?"
                    description={`${shortDate(l.date)} · ${l.type} · ${l.amount > 0 ? '+' : ''}${l.amount}. This cannot be undone.`}
                    confirmLabel="Delete row"
                    onConfirm={() => removeLieu.mutate(l.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </ConfirmButton></VisualScope>
                </VisualElement>
              </VisualElement>
            ))}
            {visibleLog.length === 0 && (
              <VisualElement as="tr" visualId="routes--app-ph-tsx-tr-311-14">
                <VisualElement as="td" visualId="routes--app-ph-tsx-td-312-16" className="p-6 text-center text-muted-foreground">
                  {data.lieu.length === 0
                    ? 'No ledger entries yet. Add a “PH taken” row when someone takes a lieu day.'
                    : 'No ledger entries match the current filters.'}
                </VisualElement>
              </VisualElement>
            )}
          </VisualElement>
        </VisualElement>
      </VisualElement>
      {lieuOpen && <VisualScope visualId="routes--app-ph-tsx-LieuDialog-322-19"><LieuDialog rota={rota} onClose={() => setLieuOpen(false)} /></VisualScope>}
    </VisualElement>
  );
}

function HolidayCalendar({ rota }: { rota: Rota }) {
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const add = useRosterMutation(() => saveHoliday({ data: { name, date } }), 'Public holiday added');
  const remove = useRosterMutation((id: string) => deleteHoliday({ data: { id } }), 'Holiday removed');
  const [bulk, setBulk] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  const parsed = useMemo(() => parseHolidayLines(bulk), [bulk]);
  const imp = useRosterMutation(() => importHolidays({ data: { rows: parsed } }), 'Holidays imported');
  const [country, setCountry] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear() + 1));
  const [feedNote, setFeedNote] = useState('');
  const feed = useRosterMutation(
    () => importHolidaysFromCountry({ data: { country, year: Number(year) } }),
    'Holiday feed checked',
    res =>
      setFeedNote(
        res.ok
          ? `Added ${res.created} holiday${res.created === 1 ? '' : 's'}; ${res.skipped} already there or regional only.`
          : res.reason,
      ),
  );
  return (
    <VisualElement as="section" visualId="routes--app-ph-tsx-section-350-4" className="mb-6 rounded-lg border border-border bg-card p-5">
      <VisualElement as="h2" visualId="routes--app-ph-tsx-h2-351-6" className="mb-3 text-sm font-semibold">Public holiday calendar</VisualElement>
      <VisualElement as="div" visualId="routes--app-ph-tsx-div-352-6" className="mb-3 flex flex-wrap gap-2">
        {rota.data.holidays.map(h => (
          <VisualElement as="span" visualId="routes--app-ph-tsx-span-354-10" visualInstance={h.id}
            key={h.id}
            className="flex items-center gap-2 rounded-full border border-warning-border bg-warning-subtle px-3 py-1 text-xs"
          >
            <VisualElement as="span" visualId="routes--app-ph-tsx-span-358-12" className="font-semibold">{h.name}</VisualElement>
            {shortDate(h.date)}
            <VisualScope visualId="routes--app-ph-tsx-ConfirmButton-360-12"><ConfirmButton
              variant="ghost"
              ariaLabel={`Delete ${h.name}`}
              className="h-11 w-11 rounded-full p-0 text-muted-foreground hover:text-destructive sm:h-9 sm:w-9"
              title={`Remove ${h.name}?`}
              description={`${shortDate(h.date)} · this holiday comes off the ledger for everyone.`}
              confirmLabel="Remove"
              onConfirm={() => remove.mutate(h.id)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </ConfirmButton></VisualScope>
          </VisualElement>
        ))}
      </VisualElement>
      <VisualElement as="div" visualId="routes--app-ph-tsx-div-374-6" className="flex flex-wrap gap-2.5">
        <VisualElement as={Input} type="text" autoComplete="off" aria-label="Holiday name" visualId="routes--app-ph-tsx-Input-375-8"
          placeholder="Holiday name"
          value={name}
          onChange={e => setName(e.target.value)}
          className="h-11 w-full rounded-full px-4 sm:h-9 sm:w-56"
        />
        <VisualElement as="input" visualId="routes--app-ph-tsx-input-381-8"
          type="date"
          value={date}
          onChange={e => setDate(e.target.value)}
          className="h-11 rounded-full border border-border bg-background px-4 text-sm sm:h-9"
        />
        <VisualElement as={Button} visualId="routes--app-ph-tsx-Button-387-8"
          variant="outline"
          className="h-11 rounded-full border-primary px-5 text-sm font-normal text-primary hover:bg-primary/5 sm:h-9"
          disabled={!name || !date || add.isPending}
          title={!name || !date ? 'Enter a name and a date' : undefined}
          onClick={() =>
            add.mutate(undefined, {
              onSuccess: () => {
                setName('');
                setDate('');
              },
            })
          }
        >
          Add holiday
        </VisualElement>
      </VisualElement>
      <VisualElement as="div" visualId="routes--app-ph-tsx-div-404-6" className="mt-3">
        <VisualElement as="button" visualId="routes--app-ph-tsx-button-405-8"
          type="button"
          onClick={() => setBulkOpen(o => !o)}
          className="inline-flex h-11 items-center text-xs text-muted-foreground underline-offset-2 hover:underline sm:h-9"
        >
          {bulkOpen ? 'Hide bulk import' : 'Paste a list instead'}
        </VisualElement>
        {bulkOpen && (
          <VisualElement as="div" visualId="routes--app-ph-tsx-div-413-10" className="mt-2 space-y-2">
            <VisualElement as="textarea" visualId="routes--app-ph-tsx-textarea-414-12"
              value={bulk}
              onChange={e => setBulk(e.target.value)}
              rows={5}
              placeholder={'2026-12-25, Christmas Day\n2027-01-01, New Year’s Day'}
              aria-label="One holiday per line: the date, then the name"
              className="w-full rounded-lg border border-border bg-background p-3 font-mono text-xs"
            />
            <VisualElement as="div" visualId="routes--app-ph-tsx-div-422-12" className="flex flex-wrap items-center gap-2">
              <VisualElement as={Button} visualId="routes--app-ph-tsx-Button-423-14"
                className="h-11 rounded-full px-5 text-sm font-normal sm:h-9"
                disabled={parsed.length === 0 || imp.isPending}
                title={parsed.length === 0 ? 'Paste at least one line with a date in it' : undefined}
                onClick={() => imp.mutate(undefined, { onSuccess: () => setBulk('') })}
              >
                Import {parsed.length} holiday{parsed.length === 1 ? '' : 's'}
              </VisualElement>
              <VisualElement as="span" visualId="routes--app-ph-tsx-span-431-14" className="text-xs text-muted-foreground">
                A date already on the calendar is renamed, not duplicated.
              </VisualElement>
            </VisualElement>
          </VisualElement>
        )}
      </VisualElement>
      <VisualElement as="div" visualId="routes--app-ph-tsx-div-438-6" className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <VisualElement as="span" visualId="routes--app-ph-tsx-span-439-8" className="text-xs text-muted-foreground">Or fetch a country’s calendar:</VisualElement>
        <VisualElement as={Input} type="text" autoComplete="off" visualId="routes--app-ph-tsx-Input-440-8"
          value={country}
          onChange={e =>
            setCountry(
              e.target.value
                .toUpperCase()
                .replace(/[^A-Z]/g, '')
                .slice(0, 2),
            )
          }
          placeholder="GB"
          aria-label="Country code, two letters"
          className="h-11 sm:h-9 w-16 rounded-full px-3 text-center font-mono text-xs uppercase"
        />
        <VisualElement as={Input} type="number" inputMode="numeric" autoComplete="off" visualId="routes--app-ph-tsx-Input-454-8"
          value={year}
          onChange={e => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
          aria-label="Year"
          className="h-11 sm:h-9 w-20 rounded-full px-3 text-center font-mono text-xs"
        />
        <VisualElement as={Button} visualId="routes--app-ph-tsx-Button-460-8"
          variant="outline"
          className="h-11 sm:h-9 rounded-full px-4 text-xs font-normal"
          disabled={!/^[A-Z]{2}$/.test(country) || year.length !== 4 || feed.isPending}
          title={
            !/^[A-Z]{2}$/.test(country)
              ? 'Enter a two-letter country code'
              : year.length !== 4
                ? 'Enter a four-digit year'
                : undefined
          }
          onClick={() => {
            setFeedNote('');
            feed.mutate(undefined);
          }}
        >
          Fetch
        </VisualElement>
        {feedNote && <VisualElement as="span" visualId="routes--app-ph-tsx-span-478-21" className="text-xs text-muted-foreground">{feedNote}</VisualElement>}
      </VisualElement>
    </VisualElement>
  );
}

/** Reads "2026-12-25, Christmas Day" or "2026-12-25 Christmas Day"; lines with no date are dropped. */
function parseHolidayLines(text: string): { date: string; name: string }[] {
  const out: { date: string; name: string }[] = [];
  for (const line of text.split('\n')) {
    const m = line.match(/(\d{4}-\d{2}-\d{2})/);
    if (!m) continue;
    const name = line
      .replace(m[1], '')
      .replace(/^[\s,;:-]+/, '')
      .trim()
      .slice(0, 80);
    if (name) out.push({ date: m[1], name });
  }
  return out;
}

function LieuDialog({ rota, onClose }: { rota: Rota; onClose: () => void }) {
  const [v, setV] = useState({
    staffId: '',
    date: todayIso(),
    type: 'PH taken' as (typeof LIEU_TYPES)[number],
    amount: '1',
    note: '',
  });
  const amount = Number(v.amount);
  const save = useRosterMutation(
    () => saveLieu({ data: { ...v, amount, staffName: rota.data.staff.find(s => s.id === v.staffId)?.name ?? '' } }),
    'Ledger entry added',
  );
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()}>
      <ResponsiveDialogContent className="rounded-lg">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Add PH ledger entry</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <VisualElement as="div" visualId="routes--app-ph-tsx-div-519-8" className="grid gap-4">
          <VisualElement as="div" visualId="routes--app-ph-tsx-div-520-10" className="space-y-1.5">
            <VisualElement as={Label} visualId="routes--app-ph-tsx-Label-521-12">Staff member</VisualElement>
            <Select value={v.staffId} onValueChange={x => setV({ ...v, staffId: x })}>
              <SelectTrigger aria-label="Staff member">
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
          <VisualElement as="div" visualId="routes--app-ph-tsx-div-535-10" className="grid gap-3 sm:grid-cols-3">
            <VisualElement as="div" visualId="routes--app-ph-tsx-div-536-12" className="space-y-1.5">
              <VisualElement as={Label} visualId="routes--app-ph-tsx-Label-537-14">Type</VisualElement>
              <Select value={v.type} onValueChange={x => setV({ ...v, type: x as typeof v.type })}>
                <SelectTrigger aria-label="Type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LIEU_TYPES.map(t => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </VisualElement>
            <VisualElement as="div" visualId="routes--app-ph-tsx-div-551-12" className="space-y-1.5">
              <VisualElement as={Label} visualId="routes--app-ph-tsx-Label-552-14">Date</VisualElement>
              <VisualElement as="input" visualId="routes--app-ph-tsx-input-553-14"
                type="date"
                value={v.date}
                onChange={e => setV({ ...v, date: e.target.value })}
                className="h-11 w-full rounded-lg border border-border bg-background px-2 text-sm sm:h-9"
              />
            </VisualElement>
            <VisualElement as="div" visualId="routes--app-ph-tsx-div-560-12" className="space-y-1.5">
              <VisualElement as={Label} visualId="routes--app-ph-tsx-Label-561-14">Days</VisualElement>
              <VisualElement as={Input} autoComplete="off" className="h-11 sm:h-9" aria-label="Days" visualId="routes--app-ph-tsx-Input-562-14" type="number" step="0.5" value={v.amount} onChange={e => setV({ ...v, amount: e.target.value })} />
            </VisualElement>
          </VisualElement>
          {v.type !== 'PH adjustment' && amount < 0 && (
            <VisualElement as="p" role="alert" visualId="routes--app-ph-tsx-p-566-12" className="text-xs text-destructive">Use a positive number of days.</VisualElement>
          )}
          <VisualElement as="div" visualId="routes--app-ph-tsx-div-568-10" className="space-y-1.5">
            <VisualElement as={Label} visualId="routes--app-ph-tsx-Label-569-12">Note</VisualElement>
            <VisualElement as={Input} type="text" autoComplete="off" className="h-11 sm:h-9" aria-label="Note" visualId="routes--app-ph-tsx-Input-570-12" value={v.note} onChange={e => setV({ ...v, note: e.target.value })} />
          </VisualElement>
        </VisualElement>
        <ResponsiveDialogFooter>
          <VisualElement as={Button} visualId="routes--app-ph-tsx-Button-574-10" variant="outline" className="h-11 rounded-full sm:h-9" onClick={onClose}>
            Cancel
          </VisualElement>
          <VisualElement as={Button} visualId="routes--app-ph-tsx-Button-577-10"
            className="h-11 rounded-full sm:h-9"
            disabled={!v.staffId || !v.date || !Number.isFinite(amount) || amount === 0 || save.isPending}
            title={!v.staffId ? 'Choose a staff member' : undefined}
            onClick={() => save.mutate(undefined, { onSuccess: onClose })}
          >
            Save
          </VisualElement>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
