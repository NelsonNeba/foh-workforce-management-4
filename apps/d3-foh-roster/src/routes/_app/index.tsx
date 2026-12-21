import { createFileRoute, Link, ClientOnly } from '@tanstack/react-router';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  ArrowRight, CalendarDays, ClipboardCheck, HeartPulse, Inbox, LayoutGrid, Search, Smartphone, UserMinus, Users,
} from 'lucide-react';
import { meQuery, rosterQuery } from '../../lib/queries';
import { ADMIN_GROUPS } from '../../lib/nav';
import { Rota, todayIso } from '../../lib/rota';
import { offToday, pendingCounts } from '../../lib/team-overview';
import { VENUE_NAME } from '../../lib/types';

export const Route = createFileRoute('/_app/')({
  head: () => ({ meta: [{ title: 'Home · FOH Roster' }] }),
  component: Home,
});

type Tile = { to: string; label: string; blurb: string; icon: typeof LayoutGrid; view?: string; primary?: boolean };

/** One-line descriptions for the sidebar destinations. The labels and groups come from src/lib/nav.ts,
 *  so a rename there lands in the rail and in this directory together. */
const BLURBS: Record<string, string> = {
  '/daily': "Who's on, stations and cover for today",
  '/schedule': 'Master rota with compliance checks',
  '/weekly': 'Printable week at a glance',
  '/auto-schedule': 'Draft a rota from weekly patterns',
  '/sick': 'Sick days, status and evidence',
  '/leave-plan': 'Annual leave across the year',
  '/ph': 'Public holidays and lieu balances',
  '/timesheet': 'Hours worked for payroll',
  '/onboarding': 'New-hire checklists',
  '/appraisals': 'Reviews, goals and check-ins',
  '/analytics': 'Coverage and team trends',
  '/setup': 'Staff, shift codes and access',
};

const RECENTS_KEY = 'd3-recent-nav';

const STAFF_TILES: Tile[] = [
  { to: '/me', view: 'month', label: 'My Shifts', blurb: 'Your upcoming rota', icon: Smartphone, primary: true },
  { to: '/me', view: 'requests', label: 'Requests', blurb: 'Days off and shift swaps', icon: CalendarDays },
  { to: '/me', view: 'records', label: 'Records', blurb: 'Sick certificates and balances', icon: HeartPulse },
  { to: '/me', view: 'reviews', label: 'Reviews', blurb: 'Your appraisals and goals', icon: ClipboardCheck },
];

const CARD = 'group flex min-h-[56px] items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5 transition hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function useRecentPaths() {
  const [paths, setPaths] = useState<string[]>([]);
  useEffect(() => {
    try {
      const raw: unknown = JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]');
      setPaths(Array.isArray(raw) ? raw.filter((p): p is string => typeof p === 'string') : []);
    } catch {
      setPaths([]);
    }
  }, []);
  return paths;
}

function Home() {
  const { data: me } = useSuspenseQuery(meQuery);
  const name = me.staffName?.split(' ')[0];
  const [q, setQ] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const [isMac] = useState(() => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform));
  const recentPaths = useRecentPaths();
  const counts = useTodayCounts(me.utcOffset, me.isAdmin);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const sections: { title: string; tiles: Tile[] }[] = me.isAdmin
    ? ADMIN_GROUPS.map(g => ({
        title: g.label,
        tiles: g.items.map(t => ({
          to: t.to, label: t.label, icon: t.icon, blurb: BLURBS[t.to] ?? '',
          // The day a manager opens the venue on is the one destination that gets the solid accent chip.
          primary: t.to === '/daily',
        })),
      }))
    : [{ title: 'Your roster', tiles: STAFF_TILES }];
  const allTiles = sections.flatMap(s => s.tiles);
  const recentTiles = recentPaths
    .map(p => allTiles.find(t => t.to === p))
    .filter((t): t is Tile => Boolean(t))
    .slice(0, 4);
  const query = q.trim();
  const matches = query
    ? allTiles.filter(t => `${t.label} ${t.blurb}`.toLowerCase().includes(query.toLowerCase()))
    : [];

  return (
    <div className="mx-auto max-w-6xl space-y-4 sm:space-y-5">
      <Hero name={name} isAdmin={me.isAdmin} query={q} onQuery={setQ} inputRef={inputRef} shortcut={isMac ? '⌘K' : 'Ctrl K'} counts={counts} />
      {query ? (
        matches.length > 0 ? (
          <Section title={`Matches · ${matches.length}`} tiles={matches} />
        ) : (
          <p className="rounded-xl border border-border bg-card px-3.5 py-3 text-sm text-muted-foreground">
            No page matches “{query}”.{' '}
            <button type="button" onClick={() => setQ('')} className="font-semibold text-primary underline-offset-2 hover:underline">
              Clear search
            </button>
          </p>
        )
      ) : (
        <>
          {recentTiles.length > 0 && <Section title="Recent" tiles={recentTiles} />}
          {sections.map(section => <Section key={section.title} title={section.title} tiles={section.tiles} />)}
        </>
      )}
    </div>
  );
}

type TodayCounts = {
  loading: boolean;
  error: boolean;
  onDuty?: number;
  target?: number;
  short?: number;
  noManager?: boolean;
  offTotal?: number;
  offDetail?: string;
  pending?: number;
  pendingDetail?: string;
};

/** Today's numbers from the same roster read the Day Board uses (Rota.brief / offToday / pendingCounts).
 *  Returns null for staff; while loading or on error the caller prints a dash and says so - never a
 *  placeholder figure. A below-target day is the only thing flagged. */
function useTodayCounts(utcOffset: number, enabled: boolean): TodayCounts | null {
  const today = todayIso(utcOffset);
  const { data, isError } = useQuery({ ...rosterQuery(today, today), enabled, retry: 1 });
  return useMemo(() => {
    if (!enabled) return null;
    if (isError) return { loading: false, error: true };
    if (!data) return { loading: true, error: false };
    const rota = new Rota(data);
    const brief = rota.brief(today);
    const off = offToday(data, today);
    const pending = pendingCounts(data);
    return {
      loading: false,
      error: false,
      onDuty: brief.onDuty,
      target: brief.target,
      short: brief.belowTarget ? -brief.gap : 0,
      noManager: brief.tooFewManagers,
      offTotal: off.total,
      offDetail: Object.entries(off.byKind).map(([k, n]) => `${n} ${k}`).join(' · '),
      pending: pending.leave + pending.swaps,
      pendingDetail: [pending.leave > 0 ? `${pending.leave} leave` : '', pending.swaps > 0 ? `${pending.swaps} swap` : ''].filter(Boolean).join(' · '),
    };
  }, [data, isError, enabled, today]);
}

const PILL = 'inline-flex h-7 items-center gap-1.5 rounded-md border border-white/10 bg-white/10 px-2.5 text-xs text-white/80 transition hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30';

function Hero({ name, isAdmin, query, onQuery, inputRef, shortcut, counts }: {
  name?: string;
  isAdmin: boolean;
  query: string;
  onQuery: (v: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  shortcut: string;
  counts: TodayCounts | null;
}) {
  const primary = isAdmin ? { to: '/daily', label: "Today's board" } : { to: '/me', label: 'My shifts' };
  return (
    <section className="relative overflow-hidden rounded-xl bg-secondary px-5 py-5 text-secondary-foreground">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/60">
        {VENUE_NAME} · <ClientOnly fallback={<span>Today</span>}><TodayLabel /></ClientOnly>
      </p>
      <div className="mt-1.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-[28px] leading-tight text-white sm:text-[34px]">
          {name ? `Hello, ${name}.` : 'Hello there.'}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <Link to={primary.to}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-foreground transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40">
            {primary.label} <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <label className="relative flex h-9 min-w-0 flex-1 items-center sm:w-56 sm:flex-none">
            <Search className="pointer-events-none absolute left-2.5 h-4 w-4 text-white/50" aria-hidden />
            <input
              ref={inputRef}
              value={query}
              onChange={e => onQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape') { onQuery(''); e.currentTarget.blur(); } }}
              type="search"
              placeholder="Find a page…"
              aria-label="Find a page"
              className="h-9 w-full rounded-lg border border-white/15 bg-white/10 pl-8 pr-14 text-sm text-white placeholder:text-white/50 focus:border-white/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/30"
            />
            <kbd className="pointer-events-none absolute right-2 hidden rounded border border-white/15 px-1 font-mono text-[10px] leading-4 text-white/60 sm:block">{shortcut}</kbd>
          </label>
        </div>
      </div>
      <p className="mt-1.5 text-sm leading-snug text-white/75">
        {isAdmin
          ? 'Everything front-of-house in one place: rota, leave, people and pay.'
          : 'Your shifts, requests and reviews, all in one place.'}
      </p>
      {counts && (
        <div className="mt-3 flex items-center gap-1.5 whitespace-nowrap">
          {counts.error ? (
            <Link to="/daily" className={PILL}>
              <span className="sm:hidden">Numbers unavailable</span>
              <span className="hidden sm:inline">Today's numbers unavailable — open the Day Board</span>
            </Link>
          ) : (
            <>
              <Link to="/daily" className={PILL}
                title={counts.noManager ? 'No manager on shift today' : 'Open the Day Board'}
                aria-label={counts.loading ? 'On shift today, loading'
                  : `On shift today ${counts.onDuty} of ${counts.target}${counts.short ? `, ${counts.short} short` : ''}${counts.noManager ? ', no manager on' : ''}`}>
                <Users className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="hidden text-white/60 sm:inline">On shift</span>
                <span className="font-mono font-semibold text-white">{counts.loading ? '—' : counts.onDuty}</span>
                {!counts.loading && <span className="text-white/50">/{counts.target}</span>}
                {!counts.loading && !!counts.short && (
                  <>
                    <span className="hidden rounded bg-white/15 px-1 text-[10px] leading-4 text-white sm:inline">{counts.short} short</span>
                    <span className="rounded bg-white/15 px-1 font-mono text-[10px] leading-4 text-white sm:hidden">-{counts.short}</span>
                  </>
                )}
                {!counts.loading && counts.noManager && (
                  <>
                    <span className="hidden rounded bg-white/15 px-1 text-[10px] leading-4 text-white sm:inline">no manager</span>
                    <span title="No manager on shift" className="rounded bg-white/15 px-1 font-mono text-[10px] leading-4 text-white sm:hidden">!</span>
                  </>
                )}
              </Link>
              <Link to="/sick" className={PILL} title={counts.offDetail || 'Everyone in'}
                aria-label={counts.loading ? 'Off today, loading' : `Off today ${counts.offTotal}${counts.offDetail ? `: ${counts.offDetail}` : ''}`}>
                <UserMinus className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="hidden text-white/60 sm:inline">Off</span>
                <span className="font-mono font-semibold text-white">{counts.loading ? '—' : counts.offTotal}</span>
              </Link>
              <Link to="/daily" search={{ approvals: true } as never} className={PILL} title={counts.pendingDetail || 'Nothing waiting'}
                aria-label={counts.loading ? 'Pending approvals, loading' : `Pending approvals ${counts.pending}${counts.pendingDetail ? `: ${counts.pendingDetail}` : ''}`}>
                <Inbox className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="hidden text-white/60 sm:inline">Pending</span>
                <span className="font-mono font-semibold text-white">{counts.loading ? '—' : counts.pending}</span>
              </Link>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function TodayLabel() {
  return <span>{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>;
}

function Section({ title, tiles }: { title: string; tiles: Tile[] }) {
  return (
    <section>
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">{title}</h2>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
        {tiles.map(tile => <TileCard key={tile.label + (tile.view ?? '')} tile={tile} />)}
      </div>
    </section>
  );
}

function TileCard({ tile }: { tile: Tile }) {
  const Icon = tile.icon;
  return (
    <Link to={tile.to} search={(tile.view ? { view: tile.view } : {}) as never} className={CARD}>
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-md transition ${tile.primary ? 'bg-primary text-primary-foreground' : 'bg-primary/10 text-accent group-hover:bg-primary group-hover:text-primary-foreground'}`}>
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-foreground">{tile.label}</span>
        <span className="mt-0.5 block truncate text-xs leading-snug text-muted-foreground" title={tile.blurb}>{tile.blurb}</span>
      </span>
      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-foreground sm:hidden" />
    </Link>
  );
}
