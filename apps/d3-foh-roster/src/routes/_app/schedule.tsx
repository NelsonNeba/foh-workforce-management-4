import { VisualElement, VisualScope } from '../../components/visual-content';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { z } from 'zod';
import { toast } from 'sonner';
import {
  AlertTriangle,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  CalendarCheck2,
  CalendarDays,
  Copy,
  MoreHorizontal,
  Lock,
  LockOpen,
  Search,
  Redo2,
  Undo2,
  X,
  Maximize2,
  Minimize2,
  RefreshCw,
  ChevronDown,
} from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@project/components/ui/popover';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@project/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@project/components/ui/dropdown-menu';
import { Switch } from '@project/components/ui/switch';
import { Label } from '@project/components/ui/label';
import { Button } from '@project/components/ui/button';
import { cn } from '@project/components/lib/utils';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@project/components/ui/sheet';
import { Calendar } from '@project/components/ui/calendar';
import {
  DeptGroupTabs,
  OptionTiles,
  PageHeader,
  PageSkeleton,
  RouteError,
  SearchInput,
  SectionFilter,
  Segmented,
} from '../../components/bits';
import type { DeptGroupFilter } from '../../lib/types';
import { monthRange, scheduleQuery, useRosterMutation, useScheduleData, visualLayoutQuery, type SchedulePayload } from '../../lib/queries';
import {
  absenceOn,
  addDays,
  DOW,
  dow,
  groupMatches,
  mergeEntries,
  isPendingOff,
  mondayOf,
  monthDays,
  monthLabel,
  Rota,
  shiftYm,
  shortDate,
  sortStaff,
  todayIso,
  weeksTouching,
  sortBySection,
  rosterSegments,
  sectionedDepartments,
} from '../../lib/rota';
import { collectWarnings, type RotaWarning } from '../../lib/warnings';
import { scheduleChecks, type CheckKind, type ScheduleCheck } from '../../lib/schedule-checks';
import { SaveQueue } from '../../lib/save-queue';
import { swipeDirection } from '../../lib/swipe';
import { flagGlyph } from '../../lib/flags';
import { ScheduleHealth, IssueNavigator, CoveragePanel, PersonPanel } from '../../components/schedule-health';
import { SchedulePublish } from '../../components/schedule-publish';
import { ShiftChoices } from '../../components/shift-choices';
import { saveEntries, publishRoster } from '../../lib/roster.functions';
import { horizon, planGap } from '../../lib/plan-gaps';
import { DEPARTMENTS, DEPT_GROUP_FILTERS, type Entry, type RosterData, type Staff } from '../../lib/types';

export const Route = createFileRoute('/_app/schedule')({
  validateSearch: z.object({
    month: z.string().optional(),
    filter: z.enum(DEPT_GROUP_FILTERS).optional(),
    section: z.enum(['Opening', 'Closing']).optional(),
    q: z.string().optional(),
    issuesOnly: z.boolean().optional(),
    view: z.enum(['month', 'week']).optional(),
    review: z.boolean().optional(),
    week: z.string().optional(),
  }),
  head: () => ({ meta: [{ title: 'Schedule · D3 FOH' }] }),
  pendingComponent: PageSkeleton,
  errorComponent: RouteError,
  component: SchedulePage,
});

type CodeFormat = 'short' | 'full';

/** Roving-tabindex navigation for the schedule grid, shared with each cell. */
type GridNav = {
  active: string | null;
  setActive: (key: string) => void;
  register: (key: string, el: HTMLButtonElement | null) => void;
  move: (key: string, dRow: number, dCol: number) => void;
  inSelection: (key: string) => boolean;
  onDown: (key: string, shift: boolean) => void;
  onEnter: (key: string) => void;
  suppressClick: () => boolean;
  startFill: () => void;
  fillHandle: (key: string) => boolean;
};

const cellKey = (staffId: string, date: string) => `${staffId}|${date}`;

/** Sat/Sun, using the same UTC day maths as the rest of the roster. */
const isWeekend = (iso: string) => {
  const d = dow(iso);
  return d === 0 || d === 6;
};

/**
 * Short: 05:00-16:00 → 05-16 for narrow columns. Full: the code exactly as the picker shows it.
 * Both render in the same 24px row; only the column width and the text change.
 */
/** Date ⇄ local ISO. Midnight-safe: toISOString would shift a local evening back a day. */
function isoOfDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function dateOfIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

function formatShiftText(code: string, format: CodeFormat) {
  if (!code) return '';
  if (format === 'full') return code;
  return isPendingOff(code) ? 'Pend.' : code.replace(/:00/g, '');
}

/** The header row needs ~1024px for title + actions; the grid itself is usable from 768px. */
function useIsDesktop() {
  const [desktop, setDesktop] = useState(() =>
    typeof window === 'undefined' ? true : window.matchMedia('(min-width: 1024px)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setDesktop(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return desktop;
}

/**
 * Below lg, 31 day columns plus a sticky name column leave four days visible and clip the rest,
 * so the grid is not offered at all - the day board does the same job at a size that fits.
 */

function SchedulePage() {
  const search = Route.useSearch();
  const ym = search.month ?? todayIso().slice(0, 7);
  const { data, isUpdating, updatedAt } = useScheduleData(ym);
  // Only the first visit of a month gets here with nothing saved; a reload paints the saved copy instead.
  if (!data) return <VisualScope visualId="routes--app-schedule-tsx-PageSkeleton-181-20"><PageSkeleton /></VisualScope>;
  return <VisualScope visualId="routes--app-schedule-tsx-ScheduleBody-182-9"><ScheduleBody search={search} ym={ym} data={data} isUpdating={isUpdating} updatedAt={updatedAt} /></VisualScope>;
}

type ScheduleSearch = ReturnType<typeof Route.useSearch>;

function ScheduleBody({
  search,
  ym,
  data,
  isUpdating,
  updatedAt,
}: {
  search: ScheduleSearch;
  ym: string;
  data: RosterData;
  isUpdating: boolean;
  updatedAt?: number;
}) {
  const navigate = useNavigate();
  const today = todayIso();
  // Freshness. A phone can paint a month from the cache and sit there for hours, so the grid says how old it is.
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setClock(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const age = typeof updatedAt === 'number' ? Math.max(0, clock - updatedAt) : null;
  const freshLabel =
    age === null
      ? ''
      : age < 60_000
        ? 'updated just now'
        : age < 3_600_000
          ? `updated ${Math.floor(age / 60_000)} min ago`
          : `updated ${Math.floor(age / 3_600_000)} h ago`;
  const stale = age !== null && age > 5 * 60_000;
  const filter = search.filter ?? 'All';
  const section = search.section;
  const q = search.q ?? '';
  const issuesOnly = search.issuesOnly ?? false;

  const qc = useQueryClient();
  const { data: visualLayout } = useQuery(visualLayoutQuery('schedule'));
  const blockOrder = visualLayout?.blocks ?? ['controls', 'health', 'grid'];
  const [overrides, setOverrides] = useState<Entry[]>([]);
  const rota = useMemo(() => new Rota(data, overrides), [data, overrides]);
  // Callbacks read the current grid through this ref, so their identity stays stable and the memoised cells
  // do not all re-render just because a new Rota was built for one edited cell.
  const rotaRef = useRef(rota);
  rotaRef.current = rota;
  const [showFlags, setShowFlags] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [warnings, setWarnings] = useState<RotaWarning[]>([]);
  const [copyWeekOpen, setCopyWeekOpen] = useState(false);

  const isDesktop = useIsDesktop();
  // Two views, one grid. The week runs Monday to Sunday and always belongs to the month in the URL, so the
  // payload, the selection, the picker and the undo stack are identical in both. A phone opens on the week —
  // 31 columns of sideways scrolling is not a first screen.
  const view = search.view ?? (isDesktop ? 'month' : 'week');
  const weekStart = mondayOf(search.week ?? (ym === today.slice(0, 7) ? today : `${ym}-01`));
  const days = useMemo(
    () => (view === 'week' ? Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)) : monthDays(ym)),
    [view, weekStart, ym],
  );
  const clearOverride = useCallback((entries: Entry[]) => {
    setOverrides(prev => prev.filter(x => !entries.some(e => e.staffId === x.staffId && e.date === x.date)));
  }, []);

  /**
   * Writes land in the query cache instead of invalidating it. One cell edit used to refetch the whole
   * month plus four other pages' queries; now the month is patched in place and the other pages are
   * marked stale so they refresh when someone opens them.
   */
  type MonthPatch = { key: ReturnType<typeof scheduleQuery>['queryKey']; entries: Entry[] };
  type SaveVars = { entries: Entry[]; patches: MonthPatch[] };

  const saveBatch = useMutation({
    mutationFn: (vars: SaveVars) => saveEntries({ data: { entries: vars.entries } }),
    onSuccess: (res, vars) => {
      for (const patch of vars.patches) {
        qc.setQueryData(patch.key, (prev: SchedulePayload | undefined) =>
          prev
            ? {
                ...prev,
                grid: { ...prev.grid, entries: mergeEntries(prev.grid.entries, patch.entries) },
                side: { ...prev.side, unpublished: res.unpublished },
              }
            : prev,
        );
      }
      for (const key of ['portal', 'swaps', 'leave-plan', 'team-overview']) {
        qc.invalidateQueries({ queryKey: [key], refetchType: 'none' });
      }
      // The same pure warning pass the server used to run, against the month this page already holds.
      setWarnings(collectWarnings(data, vars.entries));
      setSaveFailed(false);
      clearOverride(vars.entries);
    },
    onError: (e: Error, vars) => {
      toast.error(e.message);
      setSaveFailed(true);
      // The write never reached the database, so put the cells back.
      clearOverride(vars.entries);
    },
  });

  const saveBatchRef = useRef(saveBatch);
  saveBatchRef.current = saveBatch;
  const pendingRef = useRef(new Map<string, Entry>());
  // Every burst becomes one job; a publish waits for the queue to empty instead of racing it.
  const queueRef = useRef(new SaveQueue());
  const flushTimerRef = useRef<number>(0);
  /** One request per burst: painting ten cells in a second is one write, not ten. */
  const flushSaves = useCallback(() => {
    if (flushTimerRef.current) {
      clearTimeout(flushTimerRef.current);
      flushTimerRef.current = 0;
    }
    const pending = [...pendingRef.current.values()];
    pendingRef.current.clear();
    if (!pending.length) return;
    // Patch the month each entry belongs to. Reading the viewed month here instead would write into
    // the wrong cache if someone turned the page during the 400 ms wait.
    const byMonth = new Map<string, MonthPatch>();
    for (const e of pending) {
      const r = monthRange(e.date.slice(0, 7));
      const key = scheduleQuery(r.from, r.to).queryKey;
      const id = String(key[1]) + '|' + String(key[2]);
      const bucket = byMonth.get(id) ?? { key, entries: [] };
      bucket.entries.push(e);
      byMonth.set(id, bucket);
    }
    const vars = { entries: pending, patches: [...byMonth.values()] };
    queueRef.current.push(() => saveBatchRef.current.mutateAsync(vars));
  }, []);

  /** Resolves true only when every queued write has been acknowledged by the server. */
  const drainSaves = useCallback(async () => {
    flushSaves();
    const queue = queueRef.current;
    const ok = queue.failed ? await queue.retry() : await queue.drain();
    setSaveFailed(!ok);
    return ok;
  }, [flushSaves]);
  // Leaving the page must not drop a queued edit.
  useEffect(() => () => void drainSaves(), [drainSaves]);

  // Two formats, one 24px row height. Short by default; the choice sticks per device.
  const [codeFormat, setCodeFormat] = useState<CodeFormat>(() => {
    if (typeof window === 'undefined') return 'short';
    return window.localStorage.getItem('d3-schedule-format') === 'full' ? 'full' : 'short';
  });
  const applyFormat = (next: CodeFormat) => {
    setCodeFormat(next);
    try {
      window.localStorage.setItem('d3-schedule-format', next);
    } catch {
      /* private mode: the change still applies to this page */
    }
  };
  // Weekly working-day counts beside each name. Off by default: the phone's name column is 80px.
  const [showWeekCount, setShowWeekCount] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('d3-schedule-weekcount') === 'on';
  });
  const applyWeekCount = (next: boolean) => {
    setShowWeekCount(next);
    try {
      window.localStorage.setItem('d3-schedule-weekcount', next ? 'on' : 'off');
    } catch {
      /* private mode: the change still applies to this page */
    }
  };
  // Spreadsheet selection: anchor is where a selection started, focus is where it ended.
  const [selAnchor, setSelAnchor] = useState<{ r: number; c: number } | null>(null);
  const [selFocus, setSelFocus] = useState<{ r: number; c: number } | null>(null);
  const lastDragEnd = useRef(0);
  const dragRef = useRef<{
    kind: 'select' | 'fill';
    ar: number;
    ac: number;
    focus: { r: number; c: number } | null;
  } | null>(null);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const rafRef = useRef(0);
  const visualRef = useRef<{ keys: Set<string>; mode: 'select' | 'fill' }>({ keys: new Set(), mode: 'select' });
  const clipboardRef = useRef<string[][] | null>(null);
  const redoRef = useRef<Entry[][]>([]);
  const undoRef = useRef<Entry[][]>([]);
  const [undoDepth, setUndoDepth] = useState(0);
  // The depth value itself is not rendered; the setter is what the undo stack needs.
  const [redoDepth, setRedoDepth] = useState(0);
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());
  const [activeCell, setActiveCell] = useState<string | null>(null);
  // The issues toggle rides in the app's black header on a phone, so it needs the slot element
  // once the shell has mounted.
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setHeaderSlot(document.getElementById('foh-header-slot'));
  }, []);
  // Dismissal is keyed to the date the plan currently stops at: extend the roster and the notice
  // comes back on its own, because the thing it was warning about has changed.
  const [bannerDismissedFor, setBannerDismissedFor] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem('d3-schedule-banner-dismissed');
    } catch {
      return null;
    }
  });
  const [phoneSearch, setPhoneSearch] = useState(false);
  // Health strip state: which check is filtering the grid, and where the navigator is standing.
  const [checkFilter, setCheckFilter] = useState<CheckKind | null>(null);
  const [issueIndex, setIssueIndex] = useState(0);
  // One panel at a time: 'date:YYYY-MM-DD' for coverage, 'person:<id>' for an employee.
  const [panel, setPanel] = useState('');
  const [collapsedDepts, setCollapsedDepts] = useState<Set<string>>(new Set());
  const [full, setFull] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [showAllWarnings, setShowAllWarnings] = useState(false);

  const tableScrollRef = useRef<HTMLDivElement>(null);
  // The pinned header is a separate table; its horizontal position is copied from the body.
  const headScrollRef = useRef<HTMLDivElement>(null);
  const syncRaf = useRef(0);
  const syncHeadScroll = useCallback(() => {
    if (syncRaf.current) return;
    syncRaf.current = window.requestAnimationFrame(() => {
      syncRaf.current = 0;
      const body = tableScrollRef.current;
      const head = headScrollRef.current;
      if (body && head && head.scrollLeft !== body.scrollLeft) head.scrollLeft = body.scrollLeft;
    });
  }, []);
  useEffect(
    () => () => {
      if (syncRaf.current) window.cancelAnimationFrame(syncRaf.current);
    },
    [],
  );
  const todayThRef = useRef<HTMLTableCellElement>(null);

  const setSearch = (patch: Partial<typeof search>) =>
    navigate({ to: '.', search: prev => ({ ...prev, ...patch }), replace: true });

  // The header is a second table; it has to catch up whenever the body moves for any reason other
  // than a user scroll (a remount, a week change, scrollToToday).
  useEffect(() => {
    syncHeadScroll();
  }, [syncHeadScroll, days.length, codeFormat]);

  const scrollToToday = useCallback(() => {
    const container = tableScrollRef.current;
    const th = todayThRef.current;
    if (!container || !th) return;
    const stickyOffset = 128;
    container.scrollTo({ left: Math.max(0, th.offsetLeft - stickyOffset), behavior: 'smooth' });
  }, []);

  const handleJumpDate = (d: Date) => {
    const iso = isoOfDate(d);
    setSearch({ month: iso.slice(0, 7), week: view === 'week' ? mondayOf(iso) : undefined });
  };

  const handleJumpToday = () => {
    const currentYm = today.slice(0, 7);
    if (view === 'week') {
      setSearch({ view: 'week', week: mondayOf(today), month: currentYm });
      return;
    }
    if (ym !== currentYm) {
      navigate({ to: '.', search: prev => ({ ...prev, month: currentYm, week: undefined }) });
    } else {
      scrollToToday();
    }
  };

  // Always write the view into the URL. Clearing it looked tidy but the default for a missing param
  // is the week on a phone, so choosing Month fell straight back to the week.
  const setView = (next: 'month' | 'week') => setSearch({ view: next, week: next === 'week' ? weekStart : undefined });

  // A week step that leaves the month carries the month with it: the month is what the data is keyed on.
  const stepRange = (n: number) => {
    if (view !== 'week') {
      setSearch({ month: shiftYm(ym, n), week: undefined });
      return;
    }
    const next = addDays(weekStart, 7 * n);
    setSearch({ week: next, month: next.slice(0, 7), view: 'week' });
  };

  // "7 – 13 Dec" inside one month, "28 Dec – 3 Jan" across two. The old label mixed formats - a bare day on
  // the left, a weekday on the right - which read as a typo and spent 162px of the widest row on a phone.
  const rangeLabel = (() => {
    if (view !== 'week') return monthLabel(ym);
    const first = days[0];
    const last = days[days.length - 1];
    const noWeekday = (d: string) => shortDate(d).split(' ').slice(1).join(' ');
    return first.slice(0, 7) === last.slice(0, 7)
      ? `${Number(first.slice(8, 10))} – ${noWeekday(last)}`
      : `${noWeekday(first)} – ${noWeekday(last)}`;
  })();

  useEffect(() => {
    if (ym === today.slice(0, 7)) {
      const id = requestAnimationFrame(() => scrollToToday());
      return () => cancelAnimationFrame(id);
    }
  }, [ym, today, scrollToToday]);

  const applyBatch = useCallback(
    (entries: Entry[], opts?: { undoable?: boolean; undoTo?: Entry[] }) => {
      if (!entries.length) return;
      if (opts?.undoable !== false) {
        // Remember what these cells held before, so Ctrl+Z can put them back. A fill passes the
        // values it captured before painting, since by now the override already shows the new code.
        undoRef.current = [
          ...undoRef.current.slice(-19),
          opts?.undoTo ??
            entries.map(e => ({
              staffId: e.staffId,
              date: e.date,
              code: rotaRef.current.get(e.staffId, e.date),
              note: '',
            })),
        ];
        setUndoDepth(undoRef.current.length);
        redoRef.current = [];
        setRedoDepth(0);
      }
      setOverrides(prev => {
        const keys = new Set(entries.map(e => cellKey(e.staffId, e.date)));
        return [...prev.filter(x => !keys.has(cellKey(x.staffId, x.date))), ...entries];
      });
      for (const e of entries) pendingRef.current.set(cellKey(e.staffId, e.date), e);
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
      flushTimerRef.current = window.setTimeout(flushSaves, 400);
    },
    [flushSaves],
  );

  const undoBatch = useCallback(() => {
    if (lockedRef.current) return;
    flushSaves();
    const previous = undoRef.current.pop();
    if (!previous) return;
    setUndoDepth(undoRef.current.length);
    // Capture what the cells hold now, so redo can put it back.
    redoRef.current = [
      ...redoRef.current.slice(-19),
      previous.map(e => ({ staffId: e.staffId, date: e.date, code: rotaRef.current.get(e.staffId, e.date), note: '' })),
    ];
    setRedoDepth(redoRef.current.length);
    applyBatch(previous, { undoable: false });
  }, [applyBatch]);

  const setCode = useCallback(
    (staffId: string, date: string, code: string) => {
      if (lockedRef.current) return;
      const before = rotaRef.current.get(staffId, date);
      applyBatch([{ staffId, date, code, note: '' }]);
      // Replacing a shift is the one edit that is easy to do by accident, so the way back is offered where it
      // happened instead of only in the keyboard shortcut nobody was told about.
      if (before && before !== code) {
        const name = rotaRef.current.allStaff.find(s => s.id === staffId)?.name ?? '';
        toast(`Replaced ${before} with ${code || 'nothing'}`, {
          description: `${name} · ${shortDate(date)}`,
          action: { label: 'Undo', onClick: () => undoBatch() },
        });
      }
    },
    [applyBatch, undoBatch],
  );

  const hasMonthlyIssue = useCallback(
    (s: Staff) =>
      days.some(d => {
        const f = rota.flags(s, d);
        return f.longRun || f.shortRest || f.overCap || f.missing;
      }),
    [days, rota],
  );

  const allStaff = sortBySection(sortStaff(rota.staff), rota, days);
  const flaggedCount = useMemo(() => allStaff.filter(hasMonthlyIssue).length, [allStaff, hasMonthlyIssue]);

  const visibleStaff = useMemo(() => {
    const query = q.trim().toLowerCase();
    return allStaff.filter(s => {
      if (!groupMatches(s, filter)) return false;
      if (section && rota.section(s.id, days) !== section) return false;
      if (
        query &&
        !s.name.toLowerCase().includes(query) &&
        !s.role.toLowerCase().includes(query) &&
        !s.skills.some(sk => sk.toLowerCase().includes(query))
      ) {
        return false;
      }
      if (issuesOnly && !hasMonthlyIssue(s)) return false;
      return true;
    });
  }, [allStaff, filter, q, issuesOnly, hasMonthlyIssue]);

  const visibleDepartments = DEPARTMENTS.filter(d => visibleStaff.some(s => s.department === d));
  // Department bands, split by part of day where the team works both halves.
  const sectioned = useMemo(() => sectionedDepartments(rota.staff, rota, days, DEPARTMENTS), [rota, days]);
  // The badge has to answer a tap, not a round trip. The server total is roster-wide; adjust it by what has
  // been edited since the payload arrived, using this month's own starting pending count as the baseline.
  // The server counts it, every save returns it, and the cache patch carries it. No client-side
  // arithmetic means no delta to cancel itself out.
  const unpublished = data.unpublished?.pending ?? 0;

  const publish = useRosterMutation(() => publishRoster(), 'Published - My Shifts is up to date');

  // One number per person, read once per roster change rather than once per cell. The week is the one
  // on screen when today is in view (so the badge matches the cap checks), otherwise the first visible day's.
  const weekMonday = useMemo(() => mondayOf(days.includes(today) ? today : days[0]), [days, today]);
  // The strip reports on that same week, not the whole month: a problem three weeks out is not today's work,
  // and a month-wide count only teaches the manager to ignore the strip.
  const weekDays = useMemo(() => days.filter(d => d >= weekMonday && d < addDays(weekMonday, 7)), [days, weekMonday]);
  const checks = useMemo(() => scheduleChecks(rota, weekDays), [rota, weekDays]);
  const weekCounts = useMemo(
    () => new Map(rota.staff.map(s => [s.id, rota.weekTotal(s.id, weekMonday)])),
    [rota, weekMonday],
  );
  // Tapping a strip count filters the grid to the people that count names.
  const checkStaffIds = useMemo(
    () =>
      checkFilter ? new Set(checks.filter(c => c.kind === checkFilter && c.staffId).map(c => c.staffId as string)) : null,
    [checks, checkFilter],
  );
  const shownStaff = useMemo(
    () => (checkStaffIds ? visibleStaff.filter(s => checkStaffIds.has(s.id)) : visibleStaff),
    [visibleStaff, checkStaffIds],
  );
  const visibleChecks = useMemo(
    () => (checkFilter ? checks.filter(c => c.kind === checkFilter) : []),
    [checks, checkFilter],
  );
  const segments = useMemo(
    () => rosterSegments(shownStaff, rota, days, DEPARTMENTS, section, sectioned),
    [shownStaff, rota, days, section],
  );
  const activeFilterCount = [filter !== 'All', q.trim() !== '', issuesOnly, !!section, !!checkFilter].filter(Boolean).length;
  const hasFilters = activeFilterCount > 0;
  const resetFilters = () => {
    setSearch({ filter: undefined, q: undefined, issuesOnly: undefined, section: undefined });
    setCheckFilter(null);
  };

  // Visual row order: department bands, then staff inside each band.
  const orderedStaff = useMemo(() => segments.flatMap(seg => seg.staff), [visibleDepartments, visibleStaff]);
  const rowKeys = useMemo(() => orderedStaff.map(s => days.map(d => cellKey(s.id, d))), [orderedStaff, days]);

  /** An issue about a whole day opens its coverage panel; an issue about a person focuses their cell. */
  const jumpToCheck = useCallback(
    (c: ScheduleCheck) => {
      if (!c.staffId) {
        setPanel(`date:${c.date}`);
        return;
      }
      const key = cellKey(c.staffId, c.date);
      setCollapsedDepts(new Set());
      setActiveCell(key);
      requestAnimationFrame(() => {
        const el = cellRefs.current.get(key);
        el?.scrollIntoView({ block: 'center', inline: 'center' });
        el?.focus();
      });
    },
    [cellRefs],
  );

  const panelStaff = useMemo(
    () => (panel.startsWith('person:') ? rota.staff.find(s => s.id === panel.slice(7)) : undefined),
    [panel, rota],
  );

  // Keep exactly one cell tabbable. If the active cell is filtered away or the month changes,
  // the grid would otherwise drop out of the tab order entirely and arrow keys would go dead.
  useEffect(() => {
    const first = rowKeys[0]?.[0];
    if (!first) return;
    const live = new Set(rowKeys.flat());
    if (!activeCell || !live.has(activeCell)) setActiveCell(first);
  }, [rowKeys, activeCell]);

  // Undo history belongs to the month on screen; carrying it across a month change would
  // re-apply edits to dates the manager is no longer looking at.
  useEffect(() => {
    undoRef.current = [];
    redoRef.current = [];
    setUndoDepth(0);
    setRedoDepth(0);
    setSelAnchor(null);
    setSelFocus(null);
  }, [ym]);

  // ---- Spreadsheet selection, copy/paste, redo ----
  const posOf = useMemo(() => {
    const m = new Map<string, { r: number; c: number }>();
    rowKeys.forEach((row, r) => row.forEach((key, c) => m.set(key, { r, c })));
    return m;
  }, [rowKeys]);

  const selRect = useMemo(() => {
    if (!selAnchor || !selFocus) return null;
    return {
      r0: Math.min(selAnchor.r, selFocus.r),
      r1: Math.max(selAnchor.r, selFocus.r),
      c0: Math.min(selAnchor.c, selFocus.c),
      c1: Math.max(selAnchor.c, selFocus.c),
    };
  }, [selAnchor, selFocus]);

  /**
   * Long-press on a name selects that person's week - the same Mon–Sun the day-count badge reports, so
   * "assign 3/5" and the selection agree. Clamped to the columns on screen.
   */
  const selectWeekFor = useCallback(
    (staffId: string) => {
      const cols = days.map((d, i) => ({ d, i })).filter(({ d }) => d >= weekMonday && d < addDays(weekMonday, 7));
      if (!cols.length) return;
      const r = posOf.get(cellKey(staffId, cols[0].d))?.r;
      if (r === undefined) return;
      setSelAnchor({ r, c: cols[0].i });
      setSelFocus({ r, c: cols[cols.length - 1].i });
      navigator.vibrate?.(10);
    },
    [days, weekMonday, posOf],
  );

  /** One code over the whole selection. A staff-record block is never overwritten by a bulk edit. */
  const assignSelection = useCallback(
    (code: string) => {
      if (!selRect) return;
      const entries: Entry[] = [];
      for (let r = selRect.r0; r <= selRect.r1; r++) {
        for (let c = selRect.c0; c <= selRect.c1; c++) {
          const key = rowKeys[r]?.[c];
          if (!key) continue;
          const [staffId, date] = key.split('|');
          const person = rota.staff.find(x => x.id === staffId);
          if (!person || absenceOn(person, date)) continue;
          entries.push({ staffId, date, code, note: '' });
        }
      }
      if (entries.length) {
        applyBatch(entries);
        toast.success(`${entries.length} cell${entries.length === 1 ? '' : 's'} updated`);
      } else {
        toast('Nothing changed', { description: 'Every cell in the selection is protected by leave or a staff block.' });
      }
    },
    [selRect, rowKeys, rota, applyBatch],
  );

  const codeAt = (key: string) => {
    const [staffId, date] = key.split('|');
    return rota.get(staffId, date);
  };

  const copySelection = useCallback(() => {
    if (!selRect) return;
    const grid = rowKeys.slice(selRect.r0, selRect.r1 + 1).map(row => row.slice(selRect.c0, selRect.c1 + 1).map(codeAt));
    clipboardRef.current = grid;
    // Also offer it to the OS clipboard as TSV, so a selection can leave the app.
    try {
      void navigator.clipboard?.writeText(grid.map(r => r.join('\t')).join('\n'));
    } catch {
      /* clipboard blocked */
    }
    toast.success(`Copied ${grid.length * (grid[0]?.length ?? 0)} cells`);
  }, [selRect, rowKeys, rota]);

  const pasteSelection = useCallback(() => {
    if (lockedRef.current) return;
    flushSaves();
    const clip = clipboardRef.current;
    if (!clip?.length || !selRect) return;
    const entries: Entry[] = [];
    clip.forEach((row, r) =>
      row.forEach((code, c) => {
        const key = rowKeys[selRect.r0 + r]?.[selRect.c0 + c];
        if (!key) return;
        const [staffId, date] = key.split('|');
        entries.push({ staffId, date, code, note: '' });
      }),
    );
    if (!entries.length) return;
    applyBatch(entries);
    toast.success(`Pasted ${entries.length} cells`);
  }, [selRect, rowKeys, applyBatch]);

  const clearSelection = useCallback(() => {
    if (lockedRef.current) return;
    flushSaves();
    if (!selRect) return;
    const entries: Entry[] = [];
    for (let r = selRect.r0; r <= selRect.r1; r++) {
      for (let c = selRect.c0; c <= selRect.c1; c++) {
        const [staffId, date] = rowKeys[r][c].split('|');
        entries.push({ staffId, date, code: '', note: '' });
      }
    }
    if (entries.length) applyBatch(entries);
  }, [selRect, rowKeys, applyBatch]);

  const redoBatch = useCallback(() => {
    if (lockedRef.current) return;
    flushSaves();
    const next = redoRef.current.pop();
    if (!next) return;
    setRedoDepth(redoRef.current.length);
    undoRef.current = [...undoRef.current.slice(-19), next.map(e => ({ ...e, code: codeAt(`${e.staffId}|${e.date}`) }))];
    setUndoDepth(undoRef.current.length);
    applyBatch(next, { undoable: false });
  }, [applyBatch, rota]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redoBatch();
        else undoBatch();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        redoBatch();
        return;
      }
      if (mod && key === 'c') {
        if (selRect) {
          e.preventDefault();
          copySelection();
        }
        return;
      }
      if (mod && key === 'v') {
        if (clipboardRef.current) {
          e.preventDefault();
          pasteSelection();
        }
        return;
      }
      if (!mod && (e.key === 'Delete' || e.key === 'Backspace') && selRect) {
        e.preventDefault();
        clearSelection();
        return;
      }
      if (e.key === 'Escape') {
        setSelAnchor(null);
        setSelFocus(null);
        setFull(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undoBatch, redoBatch, copySelection, pasteSelection, clearSelection, selRect]);

  /** Repeats the selected block across the dragged area - one batch, one undo step. */
  const applyFillTo = useCallback(
    (target: { r: number; c: number }) => {
      flushSaves();
      if (!selRect) return;
      const srcH = selRect.r1 - selRect.r0 + 1;
      const srcW = selRect.c1 - selRect.c0 + 1;
      const src = rowKeys.slice(selRect.r0, selRect.r1 + 1).map(row => row.slice(selRect.c0, selRect.c1 + 1).map(codeAt));
      const r0 = Math.min(selRect.r0, target.r);
      const r1 = Math.max(selRect.r1, target.r);
      const c0 = Math.min(selRect.c0, target.c);
      const c1 = Math.max(selRect.c1, target.c);
      const entries: Entry[] = [];
      for (let r = r0; r <= r1; r++) {
        const row = rowKeys[r];
        if (!row) continue;
        for (let c = c0; c <= c1; c++) {
          if (r >= selRect.r0 && r <= selRect.r1 && c >= selRect.c0 && c <= selRect.c1) continue;
          const key = row[c];
          if (!key) continue;
          const code = src[(((r - selRect.r0) % srcH) + srcH) % srcH][(((c - selRect.c0) % srcW) + srcW) % srcW];
          const [staffId, date] = key.split('|');
          entries.push({ staffId, date, code, note: '' });
        }
      }
      setSelFocus(target);
      if (entries.length) applyBatch(entries);
    },
    [selRect, rowKeys, applyBatch],
  );

  /**
   * Drag highlighting is deliberately imperative. Re-rendering 700 popover-wrapped cells on
   * every pointer sample is what made dragging feel sticky; state is committed once, on release.
   */
  const applyVisual = useCallback(
    (r0: number, r1: number, c0: number, c1: number, mode: 'select' | 'fill') => {
      const next = new Set<string>();
      for (let r = Math.max(0, r0); r <= Math.min(rowKeys.length - 1, r1); r++) {
        const row = rowKeys[r];
        for (let c = Math.max(0, c0); c <= Math.min(row.length - 1, c1); c++) next.add(row[c]);
      }
      const prev = visualRef.current;
      const cls = mode === 'fill' ? 'cell-fill' : 'cell-sel';
      if (prev.mode !== mode) {
        prev.keys.forEach(k => cellRefs.current.get(k)?.classList.remove('cell-sel', 'cell-fill'));
        prev.keys = new Set();
        prev.mode = mode;
      }
      prev.keys.forEach(k => {
        if (!next.has(k)) cellRefs.current.get(k)?.classList.remove(cls);
      });
      next.forEach(k => {
        if (!prev.keys.has(k)) cellRefs.current.get(k)?.classList.add(cls);
      });
      prev.keys = next;
    },
    [rowKeys],
  );

  useEffect(() => {
    const clearVisual = () => {
      visualRef.current.keys.forEach(k => cellRefs.current.get(k)?.classList.remove('cell-sel', 'cell-fill'));
      visualRef.current.keys = new Set();
    };

    const sample = () => {
      rafRef.current = 0;
      const drag = dragRef.current;
      const pt = pointerRef.current;
      if (!drag || !pt) return;
      const hit = document.elementFromPoint(pt.x, pt.y) as HTMLElement | null;
      const key = (hit?.closest('[data-cell-key]') as HTMLElement | null)?.dataset.cellKey;
      const pos = key ? posOf.get(key) : undefined;
      if (!pos) return;
      if (drag.focus && drag.focus.r === pos.r && drag.focus.c === pos.c) return;
      drag.focus = pos;
      const base = drag.kind === 'fill' && selRect ? selRect : { r0: drag.ar, r1: drag.ar, c0: drag.ac, c1: drag.ac };
      applyVisual(
        Math.min(base.r0, pos.r),
        Math.max(base.r1, pos.r),
        Math.min(base.c0, pos.c),
        Math.max(base.c1, pos.c),
        drag.kind,
      );
    };

    const onMove = (e: PointerEvent) => {
      if (!dragRef.current) return;
      pointerRef.current = { x: e.clientX, y: e.clientY };
      if (!rafRef.current) rafRef.current = requestAnimationFrame(sample);
    };

    const finish = () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) return;
      lastDragEnd.current = Date.now();
      clearVisual();
      if (!drag.focus) return;
      if (drag.kind === 'fill') {
        applyFillTo(drag.focus);
        return;
      }
      setSelAnchor({ r: drag.ar, c: drag.ac });
      setSelFocus(drag.focus);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
  }, [posOf, applyVisual, applyFillTo, selRect]);

  const nav = useMemo<GridNav>(
    () => ({
      active: activeCell,
      setActive: setActiveCell,
      register: (key, el) => {
        if (el) cellRefs.current.set(key, el);
        else cellRefs.current.delete(key);
      },
      move: (key, dRow, dCol) => {
        for (let r = 0; r < rowKeys.length; r++) {
          const c = rowKeys[r].indexOf(key);
          if (c < 0) continue;
          const nr = Math.min(Math.max(r + dRow, 0), rowKeys.length - 1);
          const nc = Math.min(Math.max(c + dCol, 0), rowKeys[nr].length - 1);
          const next = rowKeys[nr][nc];
          setActiveCell(next);
          requestAnimationFrame(() => cellRefs.current.get(next)?.focus());
          return;
        }
      },
      inSelection: key => {
        if (!selRect) return false;
        const pos = posOf.get(key);
        return !!pos && pos.r >= selRect.r0 && pos.r <= selRect.r1 && pos.c >= selRect.c0 && pos.c <= selRect.c1;
      },
      onDown: (key, shift) => {
        const pos = posOf.get(key);
        if (!pos) return;
        if (shift && selAnchor) {
          setSelFocus(pos);
          return;
        }
        dragRef.current = { kind: 'select', ar: pos.r, ac: pos.c, focus: pos };
        // No state here on purpose: the highlight is drawn imperatively so the press itself
        // doesn't re-render the grid. Selection state is committed once, on release.
        applyVisual(pos.r, pos.r, pos.c, pos.c, 'select');
      },
      onEnter: () => {
        /* hover is handled by the window pointermove sampler, not per cell */
      },
      suppressClick: () =>
        Date.now() - lastDragEnd.current < 250 && !!selRect && (selRect.r0 !== selRect.r1 || selRect.c0 !== selRect.c1),
      startFill: () => {
        if (!selRect) return;
        dragRef.current = { kind: 'fill', ar: selRect.r1, ac: selRect.c1, focus: null };
      },
      fillHandle: key => {
        if (!selRect) return false;
        const pos = posOf.get(key);
        return !!pos && pos.r === selRect.r1 && pos.c === selRect.c1;
      },
    }),
    [activeCell, rowKeys, selRect, posOf, selAnchor, applyVisual],
  );

  // Cells hold these callbacks for the life of the grid, so they read `nav` through a ref and keep one identity.
  // Without this, clicking a cell rebuilt `nav`, which invalidated every cell's memo and re-rendered all 713
  // before the picker could open - the click felt like it took a moment to respond.
  const navRef = useRef(nav);
  navRef.current = nav;
  const onCellDown = useCallback((key: string, shift: boolean) => navRef.current.onDown(key, shift), []);
  const onCellFocus = useCallback((key: string) => navRef.current.setActive(key), []);
  const onCellMove = useCallback((key: string, dRow: number, dCol: number) => navRef.current.move(key, dRow, dCol), []);
  const registerCell = useCallback((key: string, el: HTMLButtonElement | null) => navRef.current.register(key, el), []);
  const suppressCellClick = useCallback(() => navRef.current.suppressClick(), []);
  const startFillFromSelection = useCallback(() => navRef.current.startFill(), []);

  // How far the roster is actually built: a month that stops on the 6th should say so, rather
  // than leaving 25 empty columns to be discovered by scrolling.
  // The notice is about the fortnight ahead, not the days on screen: a manager may be looking at last month and
  // still needs to know that Monday has nobody on it. The old version read the visible range, so the same state
  // spoke differently in week and month view, and went silent when NOTHING was built - the case it exists for.
  const ahead = useMemo(
    () => horizon(todayIso(), 14, addDays).map(d => ({ date: d, onDuty: rota.brief(d).onDuty })),
    [rota],
  );
  const gap = useMemo(() => planGap(ahead), [ahead]);
  const gapKey = gap.first ? gap.first + '|' + gap.blank.length : null;

  // One threshold for both. Two of them meant a tablet in portrait got the narrow header above a
  // full-density grid - the worst of both layouts.
  const compact = !isDesktop;
  const compactHeader = !isDesktop;
  // Review mode: one switch that arms nothing. Every path that writes a cell checks it, so a tap while
  // reading the roster cannot change it. It is a guard rail, not a lock - the write is still permitted
  // by the server for anyone who has edit rights.
  const locked = search.review !== false;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  // Locked is the default: opening the roster to read it must not arm it. `?review=false` unlocks.
  const setLocked = (next: boolean) => setSearch({ review: next ? undefined : false });
  // The design's Today pill reads as pressed while the range on screen actually contains today.
  const rangeHasToday = days.length > 0 && days[0] <= todayIso() && todayIso() <= days[days.length - 1];

  // Every day column is the same fixed width, so every pill is the same size. Auto layout let the TODAY
  // header and the widest cell in a column stretch it, which is why some pills looked longer than others.
  // Grid dimensions come from the global design settings (visual builder -> Global settings).
  const dayW = codeFormat === 'short' ? (compact ? 'calc(var(--schedule-day-width, 56px) * 0.75)' : 'var(--schedule-day-width, 56px)') : compact ? 'calc(var(--schedule-day-width, 56px) * 1.14)' : 'calc(var(--schedule-day-width, 56px) * 1.68)';
  const nameW = compact ? 'calc(var(--schedule-name-width, 124px) * 0.65)' : 'var(--schedule-name-width, 124px)';
  const tableW = `calc(${nameW} + ${days.length} * ${dayW})`;
  const cellH = 'var(--schedule-cell-height, 22px)';
  const dayCol = compact ? 'px-0.5 py-0.5' : 'px-1 py-1';

  return (
    <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1067-4">
      {compactHeader &&
        headerSlot &&
        createPortal(
          <>
            <VisualScope visualId="routes--app-schedule-tsx-FilterSheetButton-1072-12"><FilterSheetButton
              dark
              filter={filter}
              onFilter={v => setSearch({ filter: v === 'All' ? undefined : v })}
              section={section ?? 'All'}
              onSection={v => setSearch({ section: v === 'All' ? undefined : v })}
              hasFilters={hasFilters}
              shown={visibleStaff.length}
              total={allStaff.length}
              onReset={resetFilters}
            /></VisualScope>
            <VisualScope visualId="routes--app-schedule-tsx-IssuesButton-1083-12"><IssuesButton
              dark
              issuesOnly={issuesOnly}
              onIssues={() => setSearch({ issuesOnly: !issuesOnly ? true : undefined })}
              flaggedCount={flaggedCount}
            /></VisualScope>
          </>,
          headerSlot,
        )}

      {compactHeader ? (
        <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1094-8" className="mb-2">
          {/* Phone/tablet chrome: the sticky phone header already names the page (< md), so the title
              is sr-only there; tablets (md-1023) have no sticky header and keep the visible title.
              The status line and the date bar keep their own rows. */}
          <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1097-10" className="flex items-center gap-2">
            <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1098-12" className="min-w-0 flex-1">
              <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1099-14" className="sr-only truncate text-[15px] font-semibold tracking-[-0.014em] text-foreground md:not-sr-only">Schedule</VisualElement>
              <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1100-14" className="truncate text-xs text-muted-foreground">
                {freshLabel ?? 'live'}
                {saveBatch.isPending ? ' · saving' : ''}
              </VisualElement>
            </VisualElement>
            <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1105-12" className="flex shrink-0 items-center gap-1.5">
              <Sheet open={pickerOpen} onOpenChange={setPickerOpen}>
                <SheetTrigger asChild>
                  <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1108-18"
                    variant="outline"
                    aria-label="Jump to a date"
                    title="Jump to a date"
                    className={cn(
                      'h-11 w-11 rounded-full px-0 transition-colors',
                      rangeHasToday
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border text-muted-foreground',
                    )}
                  >
                    <CalendarDays className="h-4 w-4" />
                  </VisualElement>
                </SheetTrigger>
                <SheetContent side="bottom" className="rounded-t-2xl pb-safe">
                  <SheetHeader className="text-left">
                    <SheetTitle className="text-sm font-semibold">Jump to a date</SheetTitle>
                  </SheetHeader>
                  <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1126-18" className="flex justify-center">
                    <Calendar
                      mode="single"
                      selected={dateOfIso(days[0])}
                      defaultMonth={dateOfIso(days[0])}
                      onSelect={d => {
                        if (!d) return;
                        handleJumpDate(d);
                        setPickerOpen(false);
                      }}
                    />
                  </VisualElement>
                  <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1138-18"
                    variant="ghost"
                    onClick={() => {
                      handleJumpToday();
                      setPickerOpen(false);
                    }}
                    className="h-11 w-full rounded-full text-xs font-normal text-primary"
                  >
                    Jump to today
                  </VisualElement>
                </SheetContent>
              </Sheet>
              <VisualScope visualId="routes--app-schedule-tsx-Segmented-1150-14"><Segmented
                options={[
                  { value: 'week', label: 'Week' },
                  { value: 'month', label: 'Month' },
                ]}
                value={view}
                onChange={setView}
                gap
              /></VisualScope>
              <VisualScope visualId="routes--app-schedule-tsx-ScheduleMenu-1159-14"><ScheduleMenu
                undoDepth={undoDepth}
                onUndo={undoBatch}
                redoDepth={redoDepth}
                onRedo={redoBatch}
                codeFormat={codeFormat}
                onFormat={() => applyFormat(codeFormat === 'short' ? 'full' : 'short')}
                onCopyWeek={() => setCopyWeekOpen(true)}
                showFlags={showFlags}
                onToggleFlags={setShowFlags}
                showWeekCount={showWeekCount}
                onToggleWeekCount={applyWeekCount}
                onToggleFull={() => setFull(v => !v)}
                full={full}
                onSearch={() => setPhoneSearch(v => !v)}
              /></VisualScope>
            </VisualElement>
          </VisualElement>
          <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1177-10" className="mt-2 flex items-center gap-1.5">
            <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1178-12" className="min-w-0 flex-1">
              <VisualScope visualId="routes--app-schedule-tsx-RangeNav-1179-14"><RangeNav label={rangeLabel} onPrev={() => stepRange(-1)} onNext={() => stepRange(1)} full /></VisualScope>
            </VisualElement>
            <VisualScope visualId="routes--app-schedule-tsx-SchedulePublish-1181-12"><SchedulePublish
              pending={unpublished}
              drain={drainSaves}
              onPublish={() => publish.mutateAsync(undefined)}
              publishing={publish.isPending}
              warningCount={warnings.length}
              view={{ from: days[0], to: days[days.length - 1] }}
              className="h-11 rounded-full px-3"
            /></VisualScope>
            <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1190-12"
              variant="outline"
              onClick={() => setLocked(!locked)}
              aria-pressed={!locked}
              aria-label={locked ? 'Roster locked - tap to start editing' : 'Editing is live - tap to lock'}
              title={locked ? 'Locked - tap to start editing' : 'Editing is live - tap to lock'}
              className={cn(
                'h-11 w-11 shrink-0 rounded-full px-0',
                locked
                  ? 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                  : 'border-warning bg-warning text-white hover:bg-warning/90 dark:text-neutral-950',
              )}
            >
              {locked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
            </VisualElement>
          </VisualElement>
        </VisualElement>
      ) : (
        <VisualScope visualId="routes--app-schedule-tsx-PageHeader-1208-8"><PageHeader
          title="Schedule"
          subtitle={
            [
              freshLabel ? `${freshLabel.charAt(0).toUpperCase()}${freshLabel.slice(1)}.` : '',
              stale ? 'Data may be stale - reload to confirm.' : '',
            ]
              .filter(Boolean)
              .join(' ') || undefined
          }
          nav={
            <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1219-12" className="flex items-center gap-1.5">
              <VisualScope visualId="routes--app-schedule-tsx-Segmented-1220-14"><Segmented
                options={[
                  { value: 'month', label: 'Month' },
                  { value: 'week', label: 'Week' },
                ]}
                value={view}
                onChange={setView}
                gap
              /></VisualScope>
              <VisualScope visualId="routes--app-schedule-tsx-RangeNav-1229-14"><RangeNav label={rangeLabel} onPrev={() => stepRange(-1)} onNext={() => stepRange(1)} /></VisualScope>
            </VisualElement>
          }
          actions={
            <>
              <VisualScope visualId="routes--app-schedule-tsx-SchedulePublish-1234-14"><SchedulePublish
                pending={unpublished}
                drain={drainSaves}
                onPublish={() => publish.mutateAsync(undefined)}
                publishing={publish.isPending}
                warningCount={warnings.length}
                view={{ from: days[0], to: days[days.length - 1] }}
                className="h-9"
              /></VisualScope>
              <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1243-14"
                variant="outline"
                onClick={() => setLocked(!locked)}
                aria-pressed={!locked}
                aria-label={locked ? 'Roster locked - tap to start editing' : 'Editing is live - tap to lock'}
                title={locked ? 'Locked - tap to start editing' : 'Editing is live - tap to lock'}
                className={cn(
                  'h-11 w-11 rounded-full px-0 sm:h-9 sm:w-9',
                  locked
                    ? 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                    : 'border-warning bg-warning text-white hover:bg-warning/90 dark:text-neutral-950',
                )}
              >
                {locked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
              </VisualElement>
              <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1258-14"
                variant="outline"
                onClick={handleJumpToday}
                className="h-11 sm:h-9 rounded-full border-primary bg-card px-3 text-xs font-normal text-primary hover:bg-primary/5 hover:text-primary"
              >
                <CalendarCheck2 className="mr-1.5 h-3.5 w-3.5" /> Today
              </VisualElement>
              {saveBatch.isPending && (
                <VisualElement as="span" visualId="routes--app-schedule-tsx-span-1266-16" className="flex h-11 sm:h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs text-muted-foreground">
                  <VisualElement as="span" visualId="routes--app-schedule-tsx-span-1267-18" className="h-1.5 w-1.5 animate-pulse rounded-full bg-warning" /> Saving
                </VisualElement>
              )}
              {!saveBatch.isPending && isUpdating && (
                <VisualElement as="span" visualId="routes--app-schedule-tsx-span-1271-16" className="flex h-11 sm:h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs text-muted-foreground">
                  <VisualElement as="span" visualId="routes--app-schedule-tsx-span-1272-18" className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" /> Refreshing
                </VisualElement>
              )}
              {saveFailed && (
                <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1276-16"
                  variant="outline"
                  onClick={() => void drainSaves()}
                  className="h-11 rounded-full border-destructive bg-card px-3 text-xs text-destructive sm:h-9"
                  title="Retry the edits that did not reach the database"
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Save failed - retry
                </VisualElement>
              )}
              <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1285-14" className="flex items-center rounded-full border border-border bg-card">
                <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1286-16"
                  variant="ghost"
                  size="icon"
                  onClick={undoBatch}
                  disabled={undoDepth === 0}
                  aria-label="Undo"
                  title={undoDepth ? `Undo (${undoDepth})` : 'Nothing to undo'}
                  className="rounded-full"
                >
                  <Undo2 className="h-4 w-4" />
                </VisualElement>
                <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1297-16"
                  variant="ghost"
                  size="icon"
                  onClick={redoBatch}
                  disabled={redoDepth === 0}
                  aria-label="Redo"
                  title={redoDepth ? `Redo (${redoDepth})` : 'Nothing to redo'}
                  className="rounded-full"
                >
                  <Redo2 className="h-4 w-4" />
                </VisualElement>
              </VisualElement>
              <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1309-14"
                variant="outline"
                size="icon"
                onClick={() => setFull(v => !v)}
                aria-pressed={full}
                aria-label={full ? 'Exit full screen' : 'Full screen'}
                title={full ? 'Exit full screen (Esc)' : 'Full screen'}
                className="hidden h-9 w-9 rounded-full lg:inline-flex"
              >
                {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </VisualElement>
              <VisualScope visualId="routes--app-schedule-tsx-ScheduleMenu-1320-14"><ScheduleMenu
                undoDepth={undoDepth}
                onUndo={undoBatch}
                redoDepth={redoDepth}
                onRedo={redoBatch}
                codeFormat={codeFormat}
                onFormat={() => applyFormat(codeFormat === 'short' ? 'full' : 'short')}
                onCopyWeek={() => setCopyWeekOpen(true)}
                showFlags={showFlags}
                onToggleFlags={setShowFlags}
                showWeekCount={showWeekCount}
                onToggleWeekCount={applyWeekCount}
                onToggleFull={() => setFull(v => !v)}
                full={full}
              /></VisualScope>
            </>
          }
        /></VisualScope>
      )}

      {compact && phoneSearch && (
        <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1341-8" className="mb-2">
          <VisualScope visualId="routes--app-schedule-tsx-SearchInput-1342-10"><SearchInput value={q} onChange={v => setSearch({ q: v || undefined })} placeholder="Search name, role, skill…" /></VisualScope>
        </VisualElement>
      )}

      <div className="flex flex-col">
      <div data-foh-element="controls" style={{ order: blockOrder.indexOf('controls') }}>
      <VisualScope visualId="routes--app-schedule-tsx-FilterRow-1346-6"><FilterRow
        compact={compact}
        filter={filter}
        onFilter={v => setSearch({ filter: v === 'All' ? undefined : v })}
        section={section ?? 'All'}
        onSection={v => setSearch({ section: v === 'All' ? undefined : v })}
        q={q}
        onQ={v => setSearch({ q: v || undefined })}
        issuesOnly={issuesOnly}
        onIssues={() => setSearch({ issuesOnly: !issuesOnly ? true : undefined })}
        flaggedCount={flaggedCount}
        shown={visibleStaff.length}
        total={allStaff.length}
        hasFilters={hasFilters}
        onReset={resetFilters}
      /></VisualScope>

      {gapKey && bannerDismissedFor !== gapKey && (
        <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1364-8" className="relative mb-3 rounded-lg border border-warning-border/70 bg-warning-subtle py-2 pl-3 pr-10 text-xs dark:border-warning-border/40 dark:bg-warning/10">
          <VisualElement as="span" visualId="routes--app-schedule-tsx-span-1365-10" className="block text-warning">
            {gap.allBlank ? (
              <>
                Nothing is built for the next {gap.blank.length} days, starting{' '}
                <VisualElement as="strong" visualId="routes--app-schedule-tsx-strong-1369-16">{shortDate(gap.first as string)}</VisualElement>.
              </>
            ) : (
              <>
                {gap.blank.length} {gap.blank.length === 1 ? 'day' : 'days'} in the next two weeks{' '}
                {gap.blank.length === 1 ? 'has' : 'have'} nobody assigned, starting{' '}
                <VisualElement as="strong" visualId="routes--app-schedule-tsx-strong-1375-16">{shortDate(gap.first as string)}</VisualElement>.
              </>
            )}
          </VisualElement>
          <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1379-10"
            asChild
            variant="outline"
            className="mt-2 rounded-full border-warning-border bg-transparent px-3 text-xs font-normal text-warning hover:bg-warning-subtle dark:text-warning dark:hover:bg-warning/20"
          >
            <Link to="/auto-schedule">Build the next week</Link>
          </VisualElement>
          <VisualElement as="button" visualId="routes--app-schedule-tsx-button-1386-10"
            type="button"
            onClick={() => {
              try {
                if (gapKey) window.localStorage.setItem('d3-schedule-banner-dismissed', gapKey);
              } catch {
                /* private mode: the notice simply returns next time */
              }
              setBannerDismissedFor(gapKey);
            }}
            aria-label="Dismiss this notice"
            title="Dismiss"
            className="absolute right-1 top-1 grid h-9 w-9 place-items-center rounded-full text-warning/70 transition-colors hover:bg-warning-border/30 hover:text-warning"
          >
            <X className="h-4 w-4" />
          </VisualElement>
        </VisualElement>
      )}

      {showFlags && !compact && <VisualScope visualId="routes--app-schedule-tsx-Legend-1405-32"><Legend /></VisualScope>}

      {warnings.length > 0 && (
        <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1408-8"
          className="mb-2.5 rounded-lg border border-warning-border bg-warning-subtle p-2.5 text-xs dark:bg-warning/30"
          role="status"
        >
          <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1412-10" className="flex items-start justify-between gap-2">
            <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1413-12" className="min-w-0">
              <VisualElement as="p" visualId="routes--app-schedule-tsx-p-1414-14" className="font-semibold text-warning">
                {warnings.length} rule warning{warnings.length === 1 ? '' : 's'} after that change
              </VisualElement>
              <VisualElement as="ul" visualId="routes--app-schedule-tsx-ul-1417-14" className="mt-1 space-y-0.5">
                {(showAllWarnings ? warnings : warnings.slice(0, 6)).map(w => (
                  <VisualElement as="li" visualId="routes--app-schedule-tsx-li-1419-18" visualInstance={`${w.kind}|${w.date}|${w.staffName}`} key={`${w.kind}|${w.date}|${w.staffName}`} className="text-warning/90 dark:text-warning/90">
                    <VisualElement as="span" visualId="routes--app-schedule-tsx-span-1420-20" className="font-mono">{shortDate(w.date)}</VisualElement> · {w.message}
                  </VisualElement>
                ))}
                {warnings.length > 6 && (
                  <VisualElement as="li" visualId="routes--app-schedule-tsx-li-1424-18">
                    <VisualElement as="button" visualId="routes--app-schedule-tsx-button-1425-20"
                      type="button"
                      onClick={() => setShowAllWarnings(v => !v)}
                      className="text-warning/80 underline underline-offset-2 dark:text-warning/80"
                    >
                      {showAllWarnings ? 'Show fewer' : `Show all ${warnings.length}`}
                    </VisualElement>
                  </VisualElement>
                )}
              </VisualElement>
              <VisualElement as="p" visualId="routes--app-schedule-tsx-p-1435-14" className="mt-1 text-xs text-warning/70 dark:text-warning/70">
                Saved anyway - this is a warning, not a block.
              </VisualElement>
            </VisualElement>
            <VisualElement as="button" visualId="routes--app-schedule-tsx-button-1439-12"
              type="button"
              onClick={() => setWarnings([])}
              aria-label="Dismiss rule warnings"
              className="rounded-full p-1 text-warning/70 hover:text-warning/70"
            >
              <X className="h-3.5 w-3.5" />
            </VisualElement>
          </VisualElement>
        </VisualElement>
      )}
      </div>

      <VisualElement as="div" data-foh-element="health" style={{ order: blockOrder.indexOf('health') }} visualId="routes--app-schedule-tsx-div-1451-6" className="mb-2 flex flex-col gap-1.5">
        <VisualScope visualId="routes--app-schedule-tsx-ScheduleHealth-1452-8"><ScheduleHealth
          checks={checks}
          active={checkFilter}
          onPick={kind => {
            setCheckFilter(kind);
            setIssueIndex(0);
          }}
        /></VisualScope>
        {checkFilter && visibleChecks.length > 0 && (
          <VisualScope visualId="routes--app-schedule-tsx-IssueNavigator-1461-10"><IssueNavigator
            checks={visibleChecks}
            index={Math.min(issueIndex, visibleChecks.length - 1)}
            onStep={delta => setIssueIndex(i => (i + delta + visibleChecks.length) % visibleChecks.length)}
            onJump={jumpToCheck}
            onClose={() => setCheckFilter(null)}
          /></VisualScope>
        )}
        {visibleChecks.length === 0 && checkFilter && (
          <VisualElement as="p" visualId="routes--app-schedule-tsx-p-1470-10" className="text-xs text-muted-foreground">No {checkFilter} issues this week.</VisualElement>
        )}
      </VisualElement>

      {/* The day header is a second table pinned to the page, mirroring the body's horizontal scroll.
          One table cannot do it: `sticky` inside a horizontal `overflow-auto` box can only stick to that
          box, and that box never scrolls vertically, so the header had nothing to hold on to. */}
      <VisualElement as="div" data-foh-element="grid" style={{ order: blockOrder.indexOf('grid') }} visualId="routes--app-schedule-tsx-div-1477-6"
        className={cn(
          'rounded-lg border border-border bg-card',
          full && 'fixed inset-0 z-[45] overflow-auto rounded-none bg-background p-2',
        )}
      >
        <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1483-8" className={cn('sticky z-30 will-change-transform', full ? 'top-0' : 'top-14 lg:top-0')} aria-hidden="true">
          <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1484-10" ref={headScrollRef} className="overflow-hidden rounded-t-lg border-b border-border bg-card">
            <VisualElement as="table" data-foh-grid visualId="routes--app-schedule-tsx-table-1485-12" className="table-fixed border-collapse text-xs" style={{ width: tableW }}>
              <VisualElement as="colgroup" visualId="routes--app-schedule-tsx-colgroup-1486-14">
                <VisualElement as="col" visualId="routes--app-schedule-tsx-col-1487-16" style={{ width: nameW }} />
                {days.map(d => (
                  <VisualElement as="col" visualId="routes--app-schedule-tsx-col-1489-18" visualInstance={d} key={d} style={{ width: dayW }} />
                ))}
              </VisualElement>
              <VisualElement as="thead" visualId="routes--app-schedule-tsx-thead-1492-14" className="bg-card">
                <VisualElement as="tr" visualId="routes--app-schedule-tsx-tr-1493-16">
                  <VisualElement as="th" visualId="routes--app-schedule-tsx-th-1494-18"
                    className={cn(
                      'sticky left-0 z-30 border-r border-border bg-card text-left font-semibold',
                      compact ? 'px-1.5 py-1.5' : 'px-2.5 py-2',
                    )}
                  >
                    Name
                  </VisualElement>
                  {days.map(d => {
                    const isToday = d === today;
                    return (
                      <VisualElement as="th" visualId="routes--app-schedule-tsx-th-1505-22" visualInstance={d}
                        key={d}
                        ref={isToday ? todayThRef : undefined}
                        className={cn(
                          'border-border bg-card text-center font-semibold',
                          dayCol,
                          isWeekend(d) && !isToday && !rota.isHoliday(d) && 'bg-danger-subtle dark:bg-danger/10',
                          rota.isHoliday(d) && 'bg-warning-subtle text-warning',
                          isToday && 'bg-primary text-primary-foreground',
                        )}
                      >
                        <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1516-24"
                          className={cn(
                            'whitespace-nowrap font-normal',
                            compact ? 'text-[10px] tracking-tight' : 'text-xs',
                            isToday
                              ? 'font-semibold text-primary-foreground/80'
                              : isWeekend(d)
                                ? 'text-neutral-600 dark:text-neutral-400'
                                : 'text-muted-foreground',
                          )}
                        >
                          {isToday ? 'TODAY' : DOW[dow(d)]}
                        </VisualElement>
                        <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1529-24"
                          className={cn(
                            'font-mono text-xs tabular-nums',
                            isWeekend(d) && !isToday && 'font-bold text-danger dark:text-danger',
                          )}
                        >
                          {Number(d.slice(8))}
                        </VisualElement>
                      </VisualElement>
                    );
                  })}
                </VisualElement>
              </VisualElement>
            </VisualElement>
          </VisualElement>
        </VisualElement>
        <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1545-8" ref={tableScrollRef} onScroll={syncHeadScroll} className="overflow-x-auto rounded-b-lg">
          <VisualElement as="table" data-foh-grid visualId="routes--app-schedule-tsx-table-1546-10" className="table-fixed border-collapse text-xs" style={{ width: tableW }}>
            <VisualElement as="colgroup" visualId="routes--app-schedule-tsx-colgroup-1547-12">
              <VisualElement as="col" visualId="routes--app-schedule-tsx-col-1548-14" style={{ width: nameW }} />
              {days.map(d => (
                <VisualElement as="col" visualId="routes--app-schedule-tsx-col-1550-16" visualInstance={d} key={d} style={{ width: dayW }} />
              ))}
            </VisualElement>
            <VisualElement as="thead" visualId="routes--app-schedule-tsx-thead-1553-12" className="sr-only">
              <VisualElement as="tr" visualId="routes--app-schedule-tsx-tr-1554-14">
                <VisualElement as="th" visualId="routes--app-schedule-tsx-th-1555-16" scope="col">Name</VisualElement>
                {days.map(d => (
                  <VisualElement as="th" visualId="routes--app-schedule-tsx-th-1557-18" visualInstance={d} key={d} scope="col">
                    {shortDate(d)}
                  </VisualElement>
                ))}
              </VisualElement>
            </VisualElement>
            <VisualElement as="tbody" visualId="routes--app-schedule-tsx-tbody-1563-12">
              <VisualElement as="tr" visualId="routes--app-schedule-tsx-tr-1564-14">
                <VisualElement as="td" visualId="routes--app-schedule-tsx-td-1565-16" className="sticky left-0 z-10 border-b border-r border-border bg-muted px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
                  Cover
                </VisualElement>
                {days.map(d => {
                  const b = rota.brief(d);
                  return (
                    <VisualElement as="td" visualId="routes--app-schedule-tsx-td-1571-20" visualInstance={d} key={d} className="border-b border-border p-0.5">
                      <VisualElement as="button" data-foh-cell visualId="routes--app-schedule-tsx-button-1572-22"
                        type="button"
                        style={{ height: cellH }}
                        onClick={() => setPanel(`date:${d}`)}
                        title={`${shortDate(d)} - ${b.onDuty} on duty, ${b.target} needed${b.tooFewManagers ? ', no manager' : ''}`}
                        className={cn(
                          'flex w-full items-center justify-center rounded-md font-mono text-[10px] tabular-nums leading-none active:opacity-70',
                          b.tooFewManagers
                            ? 'bg-destructive/10 font-semibold text-destructive'
                            : b.belowTarget
                              ? 'bg-warning-subtle text-warning'
                              : 'bg-success-subtle text-success',
                        )}
                      >
                        {b.onDuty}/{b.target}
                      </VisualElement>
                    </VisualElement>
                  );
                })}
              </VisualElement>
              {segments.length === 0 ? (
                <VisualElement as="tr" visualId="routes--app-schedule-tsx-tr-1592-16">
                  <VisualElement as="td" visualId="routes--app-schedule-tsx-td-1593-18" colSpan={days.length + 1} className="px-6 py-8 text-center text-xs text-muted-foreground">
                    No staff match the current filters.
                  </VisualElement>
                </VisualElement>
              ) : (
                segments.map(seg => (
                  <VisualScope visualId="routes--app-schedule-tsx-DeptRows-1599-18" key={seg.key} visualInstance={seg.key}><DeptRows
                    key={seg.key}
                    dept={seg.label}
                    staff={seg.staff}
                    days={days}
                    today={today}
                    rota={rota}
                    showFlags={showFlags}
                    weekCount={id => (showWeekCount ? weekCounts.get(id) : undefined)}
                    onSet={setCode}
                    nav={nav}
                    onDownCell={onCellDown}
                    onFocusCell={onCellFocus}
                    onMoveCell={onCellMove}
                    registerCell={registerCell}
                    suppressCellClick={suppressCellClick}
                    startFill={startFillFromSelection}
                    format={codeFormat}
                    narrow={compact}
                    locked={locked}
                    collapsed={collapsedDepts.has(seg.label)}
                    onToggle={() =>
                      setCollapsedDepts(prev => {
                        const next = new Set(prev);
                        if (next.has(seg.label)) next.delete(seg.label);
                        else next.add(seg.label);
                        return next;
                      })
                    }
                    onOpenPerson={id => setPanel(`person:${id}`)}
                    onSelectWeek={selectWeekFor}
                  /></VisualScope>
                ))
              )}
              <VisualScope visualId="routes--app-schedule-tsx-FooterRows-1633-14"><FooterRows rota={rota} days={days} today={today} /></VisualScope>
            </VisualElement>
          </VisualElement>
        </VisualElement>
      </VisualElement>

      {selRect && (selRect.r0 !== selRect.r1 || selRect.c0 !== selRect.c1) && (
        <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1640-8" className="sticky bottom-2 z-30 mx-auto mt-2 flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full border border-border bg-card px-2 py-1 text-xs">
          <VisualElement as="span" visualId="routes--app-schedule-tsx-span-1641-10" className="shrink-0 font-semibold tabular-nums">
            {(selRect.r1 - selRect.r0 + 1) * (selRect.c1 - selRect.c0 + 1)} cells
          </VisualElement>
          <Popover>
            <PopoverTrigger asChild>
              <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1646-14" variant="outline" size="sm" className="shrink-0" disabled={locked}>
                Assign
              </VisualElement>
            </PopoverTrigger>
            <PopoverContent className="w-56 rounded-lg border-border p-1.5" align="start">
              <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1651-14" className="grid grid-cols-2 gap-1">
                {rota.data.codes.map(sc => (
                  <VisualElement as="button" visualId="routes--app-schedule-tsx-button-1653-18" visualInstance={sc.id}
                    key={sc.id}
                    type="button"
                    onClick={() => assignSelection(sc.code)}
                    className="flex min-h-8 items-center gap-1 rounded-md px-1.5 font-mono text-[11px] text-neutral-800 hover:ring-2 hover:ring-primary"
                    style={{ backgroundColor: sc.colorHex }}
                  >
                    {sc.code}
                  </VisualElement>
                ))}
              </VisualElement>
            </PopoverContent>
          </Popover>
          <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1666-10" variant="ghost" size="sm" className="shrink-0" onClick={copySelection}>
            Copy
          </VisualElement>
          <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1669-10"
            variant="ghost"
            size="sm"
            className="shrink-0"
            onClick={pasteSelection}
            disabled={locked || !clipboardRef.current}
          >
            Paste
          </VisualElement>
          <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1678-10" variant="ghost" size="sm" className="shrink-0" onClick={clearSelection} disabled={locked}>
            Clear
          </VisualElement>
          <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1681-10"
            variant="ghost"
            size="icon"
            className="shrink-0"
            aria-label="Clear the selection"
            onClick={() => {
              setSelAnchor(null);
              setSelFocus(null);
            }}
          >
            <X className="h-4 w-4" />
          </VisualElement>
        </VisualElement>
      )}
      </div>

      <VisualScope visualId="routes--app-schedule-tsx-CoverGaps-1696-6"><CoverGaps rota={rota} days={days} onFill={setCode} /></VisualScope>

      {panel.startsWith('date:') && (
        <VisualScope visualId="routes--app-schedule-tsx-CoveragePanel-1699-8"><CoveragePanel rota={rota} date={panel.slice(5)} days={days} onClose={() => setPanel('')} /></VisualScope>
      )}
      {panelStaff && <VisualScope visualId="routes--app-schedule-tsx-PersonPanel-1701-21"><PersonPanel rota={rota} staff={panelStaff} ym={ym} onClose={() => setPanel('')} /></VisualScope>}

      <VisualScope visualId="routes--app-schedule-tsx-CopyWeekDialog-1703-6"><CopyWeekDialog
        open={copyWeekOpen}
        onClose={() => setCopyWeekOpen(false)}
        ym={ym}
        rota={rota}
        visibleStaff={visibleStaff}
        selectedIds={
          selRect
            ? [
                ...new Set(
                  rowKeys
                    .slice(selRect.r0, selRect.r1 + 1)
                    .flat()
                    .map(k => k.split('|')[0]),
                ),
              ]
            : []
        }
        onApply={applyBatch}
      /></VisualScope>
    </VisualElement>
  );
}

function Legend() {
  const items: { glyph?: string; tone?: string; swatch?: string; label: string }[] = [
    { glyph: '!', tone: 'text-danger', label: 'Rest under the minimum' },
    { glyph: '▲', tone: 'text-danger', label: 'Over the weekly cap' },
    { glyph: '→', tone: 'text-violet-700 dark:text-violet-400', label: 'Run too long' },
    { glyph: '?', tone: 'text-warning', label: 'Unassigned on an active day' },
    { swatch: 'bg-warning-subtle border border-warning-border', label: 'Public holiday' },
    { swatch: 'bg-primary/15 border border-primary/50', label: 'Today' },
  ];
  return (
    <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1737-4" className="mb-3 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
      {items.map(item => (
        <VisualElement as="span" visualId="routes--app-schedule-tsx-span-1739-8" visualInstance={item.label} key={item.label} className="flex items-center gap-1.5">
          {item.glyph ? (
            <VisualElement as="span" visualId="routes--app-schedule-tsx-span-1741-12" className={cn('rounded-[3px] bg-white px-1 text-xs font-bold leading-[14px] shadow-sm', item.tone)}>
              {item.glyph}
            </VisualElement>
          ) : (
            <VisualElement as="span" visualId="routes--app-schedule-tsx-span-1745-12" className={cn('inline-block h-3.5 w-5 rounded-md', item.swatch)} />
          )}
          {item.label}
        </VisualElement>
      ))}
    </VisualElement>
  );
}

/** Filters. On a phone this used to be one horizontal strip, and the department tabs were the first thing pushed
 *  out of it - with no scrollbar to hint they were there, Floor / Coffee / Bar simply looked missing. Two rows
 *  that wrap instead, so nothing can be scrolled out of sight. */
/** The phone's filter entry point: an icon in the black header, opening the same sheet. */
function FilterSheetButton({
  dark,
  filter,
  onFilter,
  section,
  onSection,
  hasFilters,
  shown,
  total,
  onReset,
}: {
  dark?: boolean;
  filter: string;
  onFilter: (v: never) => void;
  section: string;
  onSection: (v: never) => void;
  hasFilters: boolean;
  shown: number;
  total: number;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const active = [filter === 'All' ? null : filter, section === 'All' ? null : section].filter(Boolean) as string[];
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1784-8"
          type="button"
          variant="outline"
          aria-pressed={active.length > 0}
          aria-label={active.length ? `Filters: ${active.join(', ')}` : 'Filters'}
          className={cn(
            'relative h-11 w-11 shrink-0 rounded-full px-0',
            dark
              ? cn(
                  'border-transparent bg-transparent text-white shadow-none hover:bg-white/10 hover:text-white dark:border-transparent dark:bg-transparent',
                  active.length > 0 && 'bg-white/10',
                )
              : 'border-border',
          )}
        >
          <SlidersHorizontal className="h-4 w-4" />
          {active.length > 0 && (
            <VisualElement as="span" visualId="routes--app-schedule-tsx-span-1801-12"
              aria-hidden
              className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-primary ring-1 ring-black/30"
            />
          )}
        </VisualElement>
      </SheetTrigger>
      <SheetContent side="bottom" className="rounded-t-2xl pb-safe">
        <SheetHeader className="text-left">
          <SheetTitle className="text-sm font-semibold">Filters</SheetTitle>
        </SheetHeader>
        <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1812-8" className="space-y-4">
          <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1813-10">
            <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1814-12" className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Department
            </VisualElement>
            <VisualScope visualId="routes--app-schedule-tsx-OptionTiles-1817-12"><OptionTiles
              ariaLabel="Filter by department"
              value={filter}
              onChange={onFilter}
              options={DEPT_GROUP_FILTERS.map(d => ({ value: d, label: d === 'All' ? 'Everyone' : d }))}
            /></VisualScope>
          </VisualElement>
          <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1824-10">
            <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1825-12" className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Part of day
            </VisualElement>
            <VisualScope visualId="routes--app-schedule-tsx-OptionTiles-1828-12"><OptionTiles
              ariaLabel="Filter by part of day"
              columns={3}
              value={section as 'All' | 'Opening' | 'Closing'}
              onChange={onSection as (v: 'All' | 'Opening' | 'Closing') => void}
              options={[
                { value: 'All', label: 'Any' },
                { value: 'Opening', label: 'Opening' },
                { value: 'Closing', label: 'Closing' },
              ]}
            /></VisualScope>
          </VisualElement>
          {hasFilters && (
            <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1841-12"
              variant="ghost"
              onClick={() => {
                onReset();
                setOpen(false);
              }}
              className="h-11 w-full rounded-full text-xs font-normal text-primary"
            >
              Reset ({shown}/{total})
            </VisualElement>
          )}
        </VisualElement>
      </SheetContent>
    </Sheet>
  );
}

/** The issue toggle. On a phone it lives in the black header, so it has a dark variant. */
function IssuesButton({
  issuesOnly,
  onIssues,
  flaggedCount,
  dark,
}: {
  issuesOnly: boolean;
  onIssues: () => void;
  flaggedCount: number;
  dark?: boolean;
}) {
  return (
    <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1871-4"
      type="button"
      variant="outline"
      aria-pressed={issuesOnly}
      onClick={onIssues}
      aria-label={`Issues only - ${flaggedCount} flagged`}
      className={cn(
        'relative h-11 w-11 shrink-0 rounded-full px-0 text-xs font-normal sm:h-9 sm:w-auto sm:px-3.5',
        dark
          ? cn(
              'border-transparent bg-transparent shadow-none dark:border-transparent dark:bg-transparent',
              flaggedCount > 0
                ? 'text-warning hover:bg-warning/10 hover:text-warning'
                : 'text-white/70 hover:bg-white/10 hover:text-white',
              issuesOnly && 'bg-white/10',
            )
          : cn(
              flaggedCount > 0
                ? 'border-destructive text-destructive hover:bg-destructive/5 hover:text-destructive'
                : 'border-primary text-primary hover:bg-primary/5',
              issuesOnly && 'bg-destructive/10 font-semibold',
            ),
      )}
    >
      <AlertTriangle
        className={cn('h-4 w-4 shrink-0', dark ? (flaggedCount > 0 ? 'text-warning' : 'text-white/70') : 'sm:mr-1')}
      />
      <VisualElement as="span" visualId="routes--app-schedule-tsx-span-1898-6" className="hidden sm:inline">Issues only</VisualElement>
      <VisualElement as="span" visualId="routes--app-schedule-tsx-span-1899-6" className="hidden font-mono tabular-nums sm:inline">({flaggedCount})</VisualElement>
      {flaggedCount > 0 && (
        <VisualElement as="span" visualId="routes--app-schedule-tsx-span-1901-8"
          aria-hidden
          className="absolute -right-0.5 -top-0.5 rounded-[3px] bg-destructive px-1 text-[9px] font-semibold leading-[12px] text-destructive-foreground sm:hidden"
        >
          {flaggedCount}
        </VisualElement>
      )}
    </VisualElement>
  );
}

function FilterRow({
  compact,
  filter,
  onFilter,
  section,
  onSection,
  q,
  onQ,
  issuesOnly,
  onIssues,
  flaggedCount,
  shown,
  total,
  hasFilters,
  onReset,
}: {
  compact: boolean;
  filter: DeptGroupFilter;
  onFilter: (v: DeptGroupFilter) => void;
  section: 'All' | 'Opening' | 'Closing';
  onSection: (v: 'All' | 'Opening' | 'Closing') => void;
  q: string;
  onQ: (v: string) => void;
  issuesOnly: boolean;
  onIssues: () => void;
  flaggedCount: number;
  shown: number;
  total: number;
  hasFilters: boolean;
  onReset: () => void;
}) {
  const issues = <VisualScope visualId="routes--app-schedule-tsx-IssuesButton-1943-17"><IssuesButton issuesOnly={issuesOnly} onIssues={onIssues} flaggedCount={flaggedCount} /></VisualScope>;

  const selectors = (
    <>
      <VisualScope visualId="routes--app-schedule-tsx-DeptGroupTabs-1947-6"><DeptGroupTabs value={filter} onChange={onFilter} /></VisualScope>
      <VisualScope visualId="routes--app-schedule-tsx-SectionFilter-1948-6"><SectionFilter value={section} onChange={onSection} /></VisualScope>
    </>
  );

  const reset = hasFilters ? (
    <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-1953-4"
      type="button"
      variant="ghost"
      onClick={onReset}
      className="shrink-0 rounded-full px-3 text-xs font-normal text-primary hover:bg-primary/5 sm:h-9"
    >
      Reset ({shown}/{total})
    </VisualElement>
  ) : null;

  // Both controls live in the black header on a phone; nothing is left for this row.
  if (compact) return null;

  return (
    <VisualElement as="div" visualId="routes--app-schedule-tsx-div-1967-4" className="mb-3.5 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-2">
      {selectors}
      <VisualScope visualId="routes--app-schedule-tsx-SearchInput-1969-6"><SearchInput value={q} onChange={onQ} placeholder="Search name, role, skill…" /></VisualScope>
      {issues}
      {reset}
    </VisualElement>
  );
}

/** The overflow menu, shared by both header shapes so a phone gets the same options as a desktop. */
function ScheduleMenu({
  undoDepth,
  onUndo,
  redoDepth,
  onRedo,
  codeFormat,
  onFormat,
  onCopyWeek,
  showFlags,
  onToggleFlags,
  showWeekCount,
  onToggleWeekCount,
  onSearch,
  onToggleFull,
  full,
}: {
  undoDepth: number;
  onUndo: () => void;
  redoDepth: number;
  onRedo: () => void;
  codeFormat: CodeFormat;
  onFormat: () => void;
  onCopyWeek: () => void;
  showFlags: boolean;
  onToggleFlags: (v: boolean) => void;
  showWeekCount: boolean;
  onToggleWeekCount: (v: boolean) => void;
  onSearch?: () => void;
  onToggleFull?: () => void;
  full?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-2011-8"
          variant="outline"
          aria-label="Schedule options"
          title="Undo, copy week, shift-code format, warnings"
          className="h-11 sm:h-9 w-11 sm:w-9 rounded-full border-border px-0 text-muted-foreground"
        >
          <MoreHorizontal className="h-4 w-4" />
        </VisualElement>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {onSearch && (
          <>
            <DropdownMenuItem onSelect={onSearch}>
              <Search className="mr-2 h-3.5 w-3.5" /> Search staff
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem disabled={undoDepth === 0} onSelect={onUndo}>
          <Undo2 className="mr-2 h-3.5 w-3.5" /> Undo last change
        </DropdownMenuItem>
        <DropdownMenuItem disabled={redoDepth === 0} onSelect={onRedo}>
          <Redo2 className="mr-2 h-3.5 w-3.5" /> Redo
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onCopyWeek}>
          <Copy className="mr-2 h-3.5 w-3.5" /> Copy week into…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onFormat}>
          {codeFormat === 'short' ? 'Show full shift codes' : 'Show short shift codes'}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem checked={showFlags} onCheckedChange={v => onToggleFlags(v === true)}>
          Warnings
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem checked={showWeekCount} onCheckedChange={v => onToggleWeekCount(v === true)}>
          Week day counts
        </DropdownMenuCheckboxItem>
        {onToggleFull && (
          <DropdownMenuItem onSelect={onToggleFull}>{full ? 'Exit full screen' : 'Full screen'}</DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Previous / next around a label, for either a month or a week. */
function RangeNav({
  label,
  onPrev,
  onNext,
  full,
}: {
  label: string;
  onPrev: () => void;
  onNext: () => void;
  full?: boolean;
}) {
  const touchStart = useRef<{ x: number; y: number; t: number } | null>(null);
  return (
    <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2071-4"
      className={cn(
        'flex h-11 items-center rounded-full border border-border bg-card px-0.5 sm:h-9',
        full && 'w-full [touch-action:pan-y]',
      )}
      onTouchStart={
        full
          ? e => {
              const t = e.touches[0];
              touchStart.current = { x: t.clientX, y: t.clientY, t: Date.now() };
            }
          : undefined
      }
      onTouchEnd={
        full
          ? e => {
              const start = touchStart.current;
              touchStart.current = null;
              if (!start) return;
              const t = e.changedTouches[0];
              const dir = swipeDirection(t.clientX - start.x, t.clientY - start.y, Date.now() - start.t);
              if (dir === -1) onPrev();
              else if (dir === 1) onNext();
            }
          : undefined
      }
    >
      <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-2098-6"
        variant="ghost"
        size="icon"
        className="w-10 rounded-full sm:h-9 sm:w-9"
        onClick={onPrev}
        aria-label="Previous"
      >
        <ChevronLeft className="h-3.5 w-3.5" />
      </VisualElement>
      <VisualElement as="span" visualId="routes--app-schedule-tsx-span-2107-6"
        className={cn(
          'whitespace-nowrap px-1 text-center text-xs font-semibold tracking-[-0.014em]',
          full ? 'flex-1' : 'min-w-[104px] sm:min-w-[118px]',
        )}
      >
        {label}
      </VisualElement>
      <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-2115-6"
        variant="ghost"
        size="icon"
        className="w-10 rounded-full sm:h-9 sm:w-9"
        onClick={onNext}
        aria-label="Next"
      >
        <ChevronRight className="h-3.5 w-3.5" />
      </VisualElement>
    </VisualElement>
  );
}

/**
 * The employee name: a tap opens the month panel, a 350 ms hold selects the week so a touch user can
 * reach the bulk assign bar. Mouse users keep shift-click on the grid, so this is touch-only.
 */
function NameButton({ person, onOpen, onSelectWeek }: { person: Staff; onOpen: () => void; onSelectWeek: () => void }) {
  const timer = useRef<number | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const stop = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    origin.current = null;
  };
  return (
    <VisualElement as="button" visualId="routes--app-schedule-tsx-button-2144-4"
      type="button"
      title={`${person.name} - tap for the month, hold for the week`}
      className="max-w-full truncate text-left underline-offset-2 hover:text-primary hover:underline"
      onPointerDown={e => {
        if (e.pointerType !== 'touch') return;
        fired.current = false;
        origin.current = { x: e.clientX, y: e.clientY };
        timer.current = window.setTimeout(() => {
          timer.current = null;
          fired.current = true;
          onSelectWeek();
        }, 350);
      }}
      onPointerMove={e => {
        const start = origin.current;
        if (start && Math.abs(e.clientX - start.x) + Math.abs(e.clientY - start.y) > 8) stop();
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onClick={e => {
        // The click that ends a long press must not also open the month panel.
        if (fired.current) {
          fired.current = false;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        onOpen();
      }}
    >
      {person.name}
    </VisualElement>
  );
}

function DeptRows({
  dept,
  staff,
  days,
  today,
  rota,
  showFlags,
  weekCount,
  onSet,
  nav,
  onDownCell,
  onFocusCell,
  onMoveCell,
  registerCell,
  suppressCellClick,
  startFill,
  format,
  narrow,
  locked,
  collapsed,
  onToggle,
  onOpenPerson,
  onSelectWeek,
}: {
  dept: string;
  staff: Staff[];
  days: string[];
  today: string;
  rota: Rota;
  showFlags: boolean;
  /** Days booked this Mon–Sun, or undefined when the column is turned off. */
  weekCount: (id: string) => number | undefined;
  onSet: (s: string, d: string, c: string) => void;
  nav: GridNav;
  onDownCell: (key: string, shift: boolean) => void;
  onFocusCell: (key: string) => void;
  onMoveCell: (key: string, dRow: number, dCol: number) => void;
  registerCell: (key: string, el: HTMLButtonElement | null) => void;
  suppressCellClick: () => boolean;
  startFill: () => void;
  format: CodeFormat;
  narrow: boolean;
  locked: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onOpenPerson: (id: string) => void;
  /** Long-press on the name: select that person's week for a bulk assign. */
  onSelectWeek: (id: string) => void;
}) {
  return (
    <>
      <VisualElement as="tr" visualId="routes--app-schedule-tsx-tr-2232-6">
        <VisualElement as="td" visualId="routes--app-schedule-tsx-td-2233-8" colSpan={days.length + 1} className="bg-muted p-0">
          <VisualElement as="button" visualId="routes--app-schedule-tsx-button-2234-10"
            type="button"
            onClick={onToggle}
            aria-expanded={!collapsed}
            className="sticky left-0 flex w-full items-center gap-1 px-2.5 py-1 text-left text-xs font-semibold uppercase tracking-widest text-muted-foreground hover:text-foreground active:opacity-70"
          >
            <ChevronDown className={cn('h-3 w-3 shrink-0 transition-transform', collapsed && '-rotate-90')} />
            {dept} ({staff.length})
          </VisualElement>
        </VisualElement>
      </VisualElement>
      {!collapsed &&
        staff.map(s => (
          <VisualElement as="tr" visualId="routes--app-schedule-tsx-tr-2247-10" visualInstance={s.id} key={s.id} className="hover:bg-muted/30">
            <VisualElement as="td" visualId="routes--app-schedule-tsx-td-2248-12"
              className={cn(
                'sticky left-0 z-10 border-b border-r border-border bg-card py-1 font-semibold',
                narrow ? 'px-1.5' : 'px-2.5',
              )}
            >
              <VisualScope visualId="routes--app-schedule-tsx-NameButton-2254-14"><NameButton person={s} onOpen={() => onOpenPerson(s.id)} onSelectWeek={() => onSelectWeek(s.id)} /></VisualScope>
              {(s.isManager || s.isPic) && (
                <VisualElement as="span" visualId="routes--app-schedule-tsx-span-2256-16" className="ml-0.5 align-[2px] text-[7px] font-normal uppercase leading-none tracking-wide text-primary">
                  {s.isManager ? 'MGR' : 'PIC'}
                </VisualElement>
              )}
              {weekCount(s.id) !== undefined && (
                <VisualElement as="span" visualId="routes--app-schedule-tsx-span-2261-16"
                  className="ml-0.5 align-[2px] text-[7px] font-normal tabular-nums leading-none text-muted-foreground"
                  title={`${weekCount(s.id)} of ${s.weeklyCapDays} working days that week`}
                >
                  {weekCount(s.id)}/{s.weeklyCapDays}
                </VisualElement>
              )}
            </VisualElement>
            {days.map(d => (
              <Cell
                key={d}
                sig={cellSignature(rota, s, d)}
                staff={s}
                date={d}
                isToday={d === today}
                rota={rota}
                showFlags={showFlags}
                onSet={onSet}
                isActive={nav.active === cellKey(s.id, d)}
                isSelected={nav.inSelection(cellKey(s.id, d))}
                hasFillHandle={!locked && nav.fillHandle(cellKey(s.id, d))}
                onDown={onDownCell}
                onFocusCell={onFocusCell}
                onMove={onMoveCell}
                register={registerCell}
                suppressClick={suppressCellClick}
                startFill={startFill}
                format={format}
                narrow={narrow}
                locked={locked}
              />
            ))}
          </VisualElement>
        ))}
    </>
  );
}

/** What a cell actually shows, so an unchanged cell can be skipped. */
function cellSignature(rota: Rota, staff: Staff, date: string) {
  const code = rota.get(staff.id, date);
  const f = rota.flags(staff, date);
  return [
    code,
    rota.codes.get(code)?.colorHex ?? '',
    f.run,
    f.longRun ? 1 : 0,
    f.shortRest ? 1 : 0,
    f.overCap ? 1 : 0,
    f.missing ? 1 : 0,
    f.ph ? 1 : 0,
  ].join('|');
}

/** "05:00-16:00" as "05–16": every shift here is an 11-hour span, so the pair is the whole story. */
type CellProps = {
  sig: string;
  staff: Staff;
  date: string;
  isToday: boolean;
  rota: Rota;
  showFlags: boolean;
  onSet: (s: string, d: string, c: string) => void;
  isActive: boolean;
  isSelected: boolean;
  hasFillHandle: boolean;
  onDown: (key: string, shift: boolean) => void;
  onFocusCell: (key: string) => void;
  onMove: (key: string, dRow: number, dCol: number) => void;
  register: (key: string, el: HTMLButtonElement | null) => void;
  suppressClick: () => boolean;
  startFill: () => void;
  format: CodeFormat;
  narrow: boolean;
  locked: boolean;
};

function CellView(props: CellProps) {
  const {
    staff,
    date,
    isToday,
    rota,
    showFlags,
    onSet,
    format,
    narrow,
    locked,
    isActive,
    isSelected,
    hasFillHandle,
    onDown,
    onFocusCell,
    onMove,
    register,
    suppressClick,
    startFill,
  } = props;
  const [open, setOpen] = useState(false);
  const key = cellKey(staff.id, date);
  const code = rota.get(staff.id, date);
  const c = rota.codes.get(code);
  // Cached per cell: flags walk runs and rest gaps, and a month is ~700 of them.
  const f = useMemo(() => rota.flags(staff, date), [rota, staff, date]);
  const glyph = showFlags ? flagGlyph(f) : null;
  // Working shifts first, status codes under them: a manager picks a shift far more often than 'Sick', and the
  // two used to be one alphabetical grid where a mis-tap landed on the wrong kind of thing entirely.
  const tips = [
    f.longRun && `Day ${f.run} of a run (max ${rota.settings.maxConsecutiveDays})`,
    f.shortRest && `Only ${f.rest}h rest`,
    f.overCap && 'Over weekly cap',
    f.missing && 'Unassigned',
  ].filter(Boolean) as string[];

  // The phone chip stays 30px tall, but the button around it is 44px on touch pointers
  // ([@media(pointer:coarse)]:h-11) so a thumb gets a real target - a 42 x 30 cell was the primary
  // editing surface on a phone. .roster-cell::after in index.css widens the hit area to 44px across
  // the 42px column. With a mouse the button is exactly the chip.
  const chipClass = cn(
    // One shape for every cell: a 6px rounded chip, same radius as the picker's chips and the legend swatches.
    // A stadium radius made short codes ('Off', 'PH') read as circles next to long ones ('07-18').
    'relative flex w-full items-center justify-center overflow-hidden whitespace-nowrap rounded-md text-center font-mono leading-none text-neutral-800',
    narrow ? 'h-[30px] px-0.5 text-[11px]' : 'h-[24px] px-1 text-xs',
    showFlags && f.missing && 'border-2 border-dashed border-warning-border',
    showFlags && (f.shortRest || f.overCap) && 'ring-2 ring-inset ring-red-600',
    showFlags && f.longRun && 'outline outline-2 -outline-offset-2 outline-violet-600',
    !code && 'bg-transparent',
  );
  const cellClass = cn(
    'roster-cell relative flex w-full items-center justify-center',
    narrow && '[@media(pointer:coarse)]:h-11',
    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary',
    isSelected && 'outline outline-1 -outline-offset-1 outline-primary',
  );
  const chipStyle = { backgroundColor: code ? (c?.colorHex ?? 'hsl(var(--unassigned))') : undefined };
  const label = `${staff.name}, ${shortDate(date)}: ${code || 'unassigned'}${tips.length ? ` - ${tips.join(', ')}` : ''}`;
  const body = (
    <>
      {code ? formatShiftText(code, format) : null}
      {glyph && (
        <VisualElement as="span" visualId="routes--app-schedule-tsx-span-2393-8"
          aria-hidden
          className={cn(
            'absolute -right-0.5 -top-0.5 rounded-[3px] bg-white px-0.5 text-[10px] font-bold leading-[12px] shadow-sm',
            glyph.tone,
          )}
        >
          {glyph.char}
        </VisualElement>
      )}
    </>
  );
  const tdClass = cn(
    'relative border-b border-border',
    'p-0.5',
    isWeekend(date) && !f.ph && !isToday && 'bg-danger-subtle/50 dark:bg-danger/10',
    f.ph && 'bg-warning-subtle dark:bg-warning/15',
    isToday && 'bg-primary/5',
  );

  return (
    <VisualElement as="td" visualId="routes--app-schedule-tsx-td-2414-4" className={tdClass}>
      <Popover
        open={open}
        onOpenChange={v => {
          if (locked) {
            if (v) hintLocked();
            return;
          }
          setOpen(v);
        }}
      >
        <PopoverTrigger asChild>
          <VisualElement as="button" visualId="routes--app-schedule-tsx-button-2426-10"
            ref={el => register(key, el)}
            tabIndex={isActive ? 0 : -1}
            onFocus={() => onFocusCell(key)}
            data-cell-key={key}
            onPointerDown={e => {
              if (e.button === 0) onDown(key, e.shiftKey);
            }}
            onClickCapture={e => {
              if (e.shiftKey || suppressClick()) {
                e.preventDefault();
                e.stopPropagation();
              }
            }}
            onKeyDown={e => {
              const dirs: Record<string, [number, number]> = {
                ArrowRight: [0, 1],
                ArrowLeft: [0, -1],
                ArrowDown: [1, 0],
                ArrowUp: [-1, 0],
              };
              const d = dirs[e.key];
              if (d) {
                e.preventDefault();
                onMove(key, d[0], d[1]);
              }
              if (e.key === 'Escape') setOpen(false);
            }}
            aria-label={label}
            title={tips.join(' · ') || `${staff.name} · ${shortDate(date)}`}
            className={cellClass}
          >
            <span className={chipClass} style={chipStyle}>
              {body}
            </span>
          </VisualElement>
        </PopoverTrigger>
        <PopoverContent
          className="w-[min(17rem,calc(100vw-1rem))] rounded-lg border-border p-2"
          align="start"
          sideOffset={4}
          collisionPadding={8}
        >
          <VisualScope visualId="routes--app-schedule-tsx-ShiftChoices-2468-10"><ShiftChoices
            rota={rota}
            staff={staff}
            date={date}
            onSet={next => {
              onSet(staff.id, date, next);
              setOpen(false);
            }}
          /></VisualScope>
        </PopoverContent>
      </Popover>
      {hasFillHandle && (
        <VisualElement as="span" visualId="routes--app-schedule-tsx-span-2480-8"
          role="separator"
          aria-label="Drag to fill from the selection"
          onPointerDown={e => {
            e.preventDefault();
            e.stopPropagation();
            startFill();
          }}
          className="absolute -right-0.5 -bottom-0.5 z-10 flex h-3 w-3 cursor-crosshair items-center justify-center"
        >
          <VisualElement as="span" visualId="routes--app-schedule-tsx-span-2490-10" className="h-1.5 w-1.5 rounded-[1px] border border-background bg-primary shadow-sm" />
        </VisualElement>
      )}
    </VisualElement>
  );
}

/**
 * A month is ~700 cells. Without this, one edited shift re-rendered every one of them; with it, only the cells
 * whose code, colour or flags moved.
 */
const Cell = memo(
  CellView,
  (a, b) =>
    a.sig === b.sig &&
    a.isActive === b.isActive &&
    a.isSelected === b.isSelected &&
    a.hasFillHandle === b.hasFillHandle &&
    a.onDown === b.onDown &&
    a.register === b.register &&
    a.onSet === b.onSet &&
    a.staff === b.staff &&
    a.showFlags === b.showFlags &&
    a.format === b.format &&
    a.narrow === b.narrow &&
    a.isToday === b.isToday,
);

function CopyWeekDialog({
  open,
  onClose,
  ym,
  rota,
  visibleStaff,
  selectedIds,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  ym: string;
  rota: Rota;
  visibleStaff: Staff[];
  /** The people currently selected in the grid, so a block of rows can be filled on its own. */
  selectedIds: string[];
  onApply: (entries: Entry[]) => void;
}) {
  const mDays = monthDays(ym);
  const weekStarts = useMemo(() => {
    const firstMon = mondayOf(mDays[0]);
    const prevMon = addDays(firstMon, -7);
    return [prevMon, ...weeksTouching(mDays)];
  }, [mDays]);

  const defaultTarget = weekStarts.find(w => w >= mDays[0]) ?? weekStarts[1] ?? weekStarts[0];
  const defaultSource = addDays(defaultTarget, -7);

  const [sourceWeek, setSourceWeek] = useState(defaultSource);
  const [targetWeek, setTargetWeek] = useState(defaultTarget);
  const [scope, setScope] = useState<'filtered' | 'all' | 'selected'>('filtered');
  const [keepAbsences, setKeepAbsences] = useState(true);
  const [fillEmptyOnly, setFillEmptyOnly] = useState(true);
  const [skipConflicts, setSkipConflicts] = useState(false);

  const targetStaffList = useMemo(() => {
    if (scope === 'all') return sortStaff(rota.staff);
    if (scope === 'selected') {
      const ids = new Set(selectedIds);
      return sortStaff(rota.staff).filter(s => ids.has(s.id));
    }
    return visibleStaff;
  }, [scope, rota.staff, selectedIds, visibleStaff]);

  const simulation = useMemo(() => {
    const sim = new Rota(rota.data);
    for (const s of rota.staff) {
      for (const [d, code] of rota.grid.get(s.id)?.entries() ?? []) {
        sim.set(s.id, d, code);
      }
    }

    const planned: Entry[] = [];
    const conflicts: { staffName: string; date: string; code: string; issues: string[] }[] = [];
    let skippedAbsences = 0;
    let keptExisting = 0;

    for (let i = 0; i < 7; i++) {
      const srcDate = addDays(sourceWeek, i);
      const dstDate = addDays(targetWeek, i);
      for (const s of targetStaffList) {
        const srcCode = sim.get(s.id, srcDate);
        if (!srcCode) continue;
        const existing = sim.get(s.id, dstDate);
        // Any classified absence outranks a copy - not just the four codes that used to be listed
        // here, so a custom Maternity or Bereavement code is preserved too.
        const kind = sim.kind(existing);
        const absence = kind !== 'Working' && kind !== 'Off';
        if (keepAbsences && (absence || isPendingOff(existing))) {
          skippedAbsences++;
          continue;
        }
        if (fillEmptyOnly && existing) {
          keptExisting++;
          continue;
        }
        if (existing === srcCode) continue;
        const issues = sim.previewIssues(s, dstDate, srcCode);
        if (issues.length > 0) {
          conflicts.push({ staffName: s.name, date: dstDate, code: srcCode, issues });
          if (skipConflicts) continue;
        }
        sim.set(s.id, dstDate, srcCode);
        planned.push({ staffId: s.id, date: dstDate, code: srcCode, note: '' });
      }
    }

    return { planned, conflicts, skippedAbsences, keptExisting };
  }, [rota, sourceWeek, targetWeek, targetStaffList, keepAbsences, fillEmptyOnly, skipConflicts]);

  const handleConfirm = () => {
    onApply(simulation.planned);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg rounded-lg">
        <DialogHeader>
          <DialogTitle>Copy Previous Week</DialogTitle>
          <DialogDescription>
            Duplicate a Monday–Sunday schedule block onto another week with live compliance checks.
          </DialogDescription>
        </DialogHeader>

        <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2623-8" className="space-y-3 text-xs">
          <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2624-10" className="grid grid-cols-2 gap-3">
            <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2625-12" className="space-y-1">
              <VisualElement as={Label} visualId="routes--app-schedule-tsx-Label-2626-14" className="text-xs font-semibold">Copy from (Source week)</VisualElement>
              <Select value={sourceWeek} onValueChange={setSourceWeek}>
                <SelectTrigger aria-label="Copy from (Source week)" className="h-9 rounded-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {weekStarts.map(w => (
                    <SelectItem key={w} value={w}>
                      {shortDate(w)} – {shortDate(addDays(w, 6))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </VisualElement>

            <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2641-12" className="space-y-1">
              <VisualElement as={Label} visualId="routes--app-schedule-tsx-Label-2642-14" className="text-xs font-semibold">Paste into (Target week)</VisualElement>
              <Select value={targetWeek} onValueChange={setTargetWeek}>
                <SelectTrigger aria-label="Paste into (Target week)" className="h-9 rounded-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {weekStarts
                    .filter(w => w >= mDays[0])
                    .map(w => (
                      <SelectItem key={w} value={w}>
                        {shortDate(w)} – {shortDate(addDays(w, 6))}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </VisualElement>
          </VisualElement>

          <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2660-10" className="space-y-2 rounded-lg border border-border bg-background/60 p-3">
            <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2661-12" className="space-y-1">
              <VisualElement as={Label} visualId="routes--app-schedule-tsx-Label-2662-14" className="text-xs font-semibold">Staff</VisualElement>
              <VisualScope visualId="routes--app-schedule-tsx-Segmented-2663-14"><Segmented
                options={[
                  { value: 'filtered', label: `Filtered (${visibleStaff.length})` },
                  { value: 'all', label: `All (${rota.staff.length})` },
                  { value: 'selected', label: `Selected (${selectedIds.length})` },
                ]}
                value={scope}
                onChange={v => setScope(v as 'filtered' | 'all' | 'selected')}
                gap
              /></VisualScope>
            </VisualElement>
            <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2674-12" className="flex items-center justify-between gap-2">
              <VisualElement as={Label} visualId="routes--app-schedule-tsx-Label-2675-14" htmlFor="copy-empty" className="cursor-pointer text-xs font-normal">
                Fill empty cells only (recommended)
              </VisualElement>
              <Switch id="copy-empty" checked={fillEmptyOnly} onCheckedChange={setFillEmptyOnly} />
            </VisualElement>
            <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2680-12" className="flex items-center justify-between gap-2">
              <VisualElement as={Label} visualId="routes--app-schedule-tsx-Label-2681-14" htmlFor="copy-absences" className="cursor-pointer text-xs font-normal">
                Preserve leave, sickness and staff absence blocks
              </VisualElement>
              <Switch id="copy-absences" checked={keepAbsences} onCheckedChange={setKeepAbsences} />
            </VisualElement>
            <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2686-12" className="flex items-center justify-between gap-2">
              <VisualElement as={Label} visualId="routes--app-schedule-tsx-Label-2687-14" htmlFor="copy-skip-conflicts" className="cursor-pointer text-xs font-normal">
                Skip shifts that trigger rule conflicts
              </VisualElement>
              <Switch id="copy-skip-conflicts" checked={skipConflicts} onCheckedChange={setSkipConflicts} />
            </VisualElement>
          </VisualElement>

          <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2694-10" className="rounded-lg border border-border bg-card p-3">
            <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2695-12" className="flex items-center justify-between font-semibold">
              <VisualElement as="span" visualId="routes--app-schedule-tsx-span-2696-14">Ready to apply: {simulation.planned.length} shift cells</VisualElement>
              <VisualElement as="span" visualId="routes--app-schedule-tsx-span-2697-14" className="flex items-center gap-2 text-xs font-normal text-muted-foreground">
                {simulation.skippedAbsences > 0 && (
                  <VisualElement as="span" visualId="routes--app-schedule-tsx-span-2699-18">
                    {simulation.skippedAbsences} absence{simulation.skippedAbsences === 1 ? '' : 's'} preserved
                  </VisualElement>
                )}
                {simulation.keptExisting > 0 && (
                  <VisualElement as="span" visualId="routes--app-schedule-tsx-span-2704-18">
                    {simulation.keptExisting} existing cell{simulation.keptExisting === 1 ? '' : 's'} kept
                  </VisualElement>
                )}
              </VisualElement>
            </VisualElement>

            {simulation.conflicts.length > 0 ? (
              <VisualElement as="div" role="alert" visualId="routes--app-schedule-tsx-div-2712-14" className="mt-2 max-h-28 space-y-1 overflow-y-auto rounded-lg bg-danger-subtle p-2 text-xs text-destructive">
                <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2713-16" className="font-semibold">
                  {simulation.conflicts.length} rule warning{simulation.conflicts.length === 1 ? '' : 's'}
                  {skipConflicts ? ' (will be skipped):' : ' (will be copied & flagged):'}
                </VisualElement>
                {simulation.conflicts.slice(0, 6).map((c, idx) => (
                  <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2718-18" visualInstance={idx} key={idx}>
                    · <VisualElement as="span" visualId="routes--app-schedule-tsx-span-2719-22" className="font-semibold">{c.staffName}</VisualElement> ({shortDate(c.date)} · {c.code}):{' '}
                    {c.issues.join(', ')}
                  </VisualElement>
                ))}
                {simulation.conflicts.length > 6 && <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2723-52">· …and {simulation.conflicts.length - 6} more</VisualElement>}
              </VisualElement>
            ) : (
              <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2726-14" className="mt-1 text-xs text-success">
                All {simulation.planned.length} shifts pass rest, consecutive-day, weekly-cap, and MOD rules.
              </VisualElement>
            )}
          </VisualElement>
        </VisualElement>

        <DialogFooter>
          <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-2734-10" variant="outline" className="rounded-full px-4 text-xs font-normal" onClick={onClose}>
            Cancel
          </VisualElement>
          <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-2737-10"
            className="rounded-full px-4 text-xs font-normal"
            disabled={sourceWeek === targetWeek || simulation.planned.length === 0}
            title={
              sourceWeek === targetWeek
                ? 'Pick a different week to copy into'
                : simulation.planned.length === 0
                  ? 'Nothing in this week can be copied'
                  : 'Copy these shifts into the target week'
            }
            onClick={handleConfirm}
          >
            Copy {simulation.planned.length} Shifts
          </VisualElement>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A locked grid swallows taps by design, so say why the first time one lands - otherwise the roster
 * looks broken. Throttled, because a frustrated thumb taps three times in a row.
 */
let lastLockHint = 0;
function hintLocked() {
  const now = Date.now();
  if (now - lastLockHint < 4000) return;
  lastLockHint = now;
  toast('Viewing only - tap the padlock by the date to edit.');
}

function FooterRows({ rota, days, today }: { rota: Rota; days: string[]; today: string }) {
  const stats = days.map(d => rota.day(d));
  const row = (label: string, render: (s: (typeof stats)[number]) => React.ReactNode, strong = false) => (
    <VisualElement as="tr" visualId="routes--app-schedule-tsx-tr-2772-4" className={cn(strong && 'font-semibold')}>
      <VisualElement as="td" visualId="routes--app-schedule-tsx-td-2773-6" className="sticky left-0 z-10 overflow-hidden text-ellipsis whitespace-nowrap border-b border-r border-border bg-muted px-2.5 py-1 text-xs font-semibold text-foreground">
        {label}
      </VisualElement>
      {stats.map(s => (
        <VisualElement as="td" visualId="routes--app-schedule-tsx-td-2777-8" visualInstance={s.date}
          key={s.date}
          className={cn(
            'border-b border-border px-1 py-1 text-center font-mono text-xs tabular-nums',
            s.date === today ? 'bg-primary/10' : 'bg-secondary/30',
          )}
        >
          {render(s)}
        </VisualElement>
      ))}
    </VisualElement>
  );
  return (
    <>
      <VisualElement as="tr" visualId="routes--app-schedule-tsx-tr-2791-6">
        <VisualElement as="td" visualId="routes--app-schedule-tsx-td-2792-8"
          colSpan={days.length + 1}
          className={cn('bg-muted/95 px-2.5 py-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground')}
        >
          <VisualElement as="span" visualId="routes--app-schedule-tsx-span-2796-10" className="sticky left-2.5 inline-block">Daily headcount</VisualElement>
        </VisualElement>
      </VisualElement>
      {DEPARTMENTS.map(dep => row(dep, s => s.byDept[dep] ?? 0))}
      {row('On duty', s => s.onDuty, true)}
      {row('Mgr + PIC', s => s.managersAndPics)}
      {row('MOD', s => (
        <VisualElement as="span" visualId="routes--app-schedule-tsx-span-2803-8" className={cn(s.tooFewManagers && 'font-semibold text-destructive')}>{s.mod.join(', ') || '—'}</VisualElement>
      ))}
      {row('Target', s => s.target)}
      {row(
        'Gap',
        s => (
          <VisualElement as="span" visualId="routes--app-schedule-tsx-span-2809-10" className={cn(s.gap < 0 ? 'font-semibold text-destructive' : 'text-success')}>
            {s.gap > 0 ? `+${s.gap}` : s.gap}
          </VisualElement>
        ),
        true,
      )}
    </>
  );
}

function CoverGaps({
  rota,
  days,
  onFill,
}: {
  rota: Rota;
  days: string[];
  onFill: (s: string, d: string, c: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const today = todayIso();
  // "Nobody rostered yet" is not the same problem as "rostered but short". Conflating them made
  // a month that is simply not built out read as 27 days of understaffing.
  const upcoming = useMemo(() => days.filter(d => d >= today).map(d => rota.brief(d)), [days, rota, today]);
  const unplanned = upcoming.filter(d => d.onDuty === 0);
  const short = upcoming.filter(d => d.onDuty > 0 && (d.belowTarget || d.tooFewManagers));
  if (!short.length && !unplanned.length) return null;

  const pick = (date: string, managersOnly: boolean) => {
    const counts = new Map<string, number>();
    for (const s of rota.staff) {
      const c = rota.get(s.id, date);
      if (rota.isWork(c)) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    const code = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? rota.data.codes.find(c => c.isWorkingShift)?.code;
    if (!code) return null;
    const c = rota.reliefCandidates(date, 'All', code).find(x => x.eligible && (!managersOnly || x.staff.isManager));
    return c ? { ...c, code } : null;
  };

  return (
    <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2850-4" className="mb-3.5 rounded-lg border border-border bg-card p-3">
      <VisualElement as="button" visualId="routes--app-schedule-tsx-button-2851-6" onClick={() => setOpen(o => !o)} className="text-xs font-semibold uppercase tracking-wider text-destructive">
        Cover gap finder · {short.length} day{short.length === 1 ? '' : 's'} short
        {unplanned.length > 0 && ` · ${unplanned.length} not rostered`} {open ? '▴' : '▾'}
      </VisualElement>
      {open && (
        <>
          {short.length > 0 && (
            <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2858-12" className="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {short.map(g => {
                const sug = pick(g.date, g.tooFewManagers && !g.belowTarget);
                return (
                  <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2862-18" visualInstance={g.date}
                    key={g.date}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/60 px-2.5 py-1.5 text-xs"
                  >
                    <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2866-20">
                      <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2867-22" className="font-semibold">{shortDate(g.date)}</VisualElement>
                      <VisualElement as="div" visualId="routes--app-schedule-tsx-div-2868-22" className="text-muted-foreground">
                        {g.belowTarget && `${g.onDuty}/${g.target} on duty`}
                        {g.belowTarget && g.tooFewManagers && ' · '}
                        {g.tooFewManagers && 'needs manager'}
                      </VisualElement>
                    </VisualElement>
                    {sug ? (
                      <VisualElement as={Button} visualId="routes--app-schedule-tsx-Button-2875-22"
                        size="sm"
                        variant="outline"
                        className="h-11 sm:h-9 rounded-full border-primary px-2.5 text-xs font-normal text-primary hover:bg-primary/5"
                        onClick={() => onFill(sug.staff.id, g.date, sug.code)}
                        title="Rule-safe: rest, run and weekly cap all OK"
                      >
                        Add {sug.staff.name} · {sug.code}
                      </VisualElement>
                    ) : (
                      <VisualElement as="span" visualId="routes--app-schedule-tsx-span-2885-22" className="text-xs italic text-muted-foreground">No rule-safe cover</VisualElement>
                    )}
                  </VisualElement>
                );
              })}
            </VisualElement>
          )}
          {unplanned.length > 0 && (
            <VisualElement as="p" visualId="routes--app-schedule-tsx-p-2893-12" className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {unplanned.length} upcoming day{unplanned.length === 1 ? ' has' : 's have'} nobody rostered yet (
              {unplanned
                .slice(0, 3)
                .map(u => shortDate(u.date))
                .join(', ')}
              {unplanned.length > 3 ? '...' : ''}). These are not counted as short - the roster simply has not been built
              that far.
            </VisualElement>
          )}
        </>
      )}
    </VisualElement>
  );
}
