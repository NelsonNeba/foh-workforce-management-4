import { createFileRoute, Link, ClientOnly } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { ArrowRight, CalendarDays, ClipboardCheck, HeartPulse, LayoutGrid, Search, Smartphone } from 'lucide-react';
import { meQuery } from '../../lib/queries';
import { ADMIN_GROUPS } from '../../lib/nav';
import { VENUE_NAME } from '../../lib/types';

export const Route = createFileRoute('/_app/')({
  head: () => ({ meta: [{ title: 'Home · FOH Roster' }] }),
  component: Home,
});

type Tile = { to: string; label: string; blurb: string; icon: typeof LayoutGrid; view?: string };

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
  { to: '/me', view: 'month', label: 'My Shifts', blurb: 'Your upcoming rota', icon: Smartphone },
  { to: '/me', view: 'requests', label: 'Requests', blurb: 'Days off and shift swaps', icon: CalendarDays },
  { to: '/me', view: 'records', label: 'Records', blurb: 'Sick certificates and balances', icon: HeartPulse },
  { to: '/me', view: 'reviews', label: 'Reviews', blurb: 'Your appraisals and goals', icon: ClipboardCheck },
];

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
        tiles: g.items.map(t => ({ to: t.to, label: t.label, icon: t.icon, blurb: BLURBS[t.to] ?? '' })),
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
      <Hero name={name} isAdmin={me.isAdmin} query={q} onQuery={setQ} inputRef={inputRef} shortcut={isMac ? '⌘K' : 'Ctrl K'} />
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

function Hero({ name, isAdmin, query, onQuery, inputRef, shortcut }: {
  name?: string;
  isAdmin: boolean;
  query: string;
  onQuery: (v: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  shortcut: string;
}) {
  return (
    <section className="relative overflow-hidden rounded-xl bg-secondary px-5 py-5 text-secondary-foreground">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/60">
        {VENUE_NAME} · <ClientOnly fallback={<span>Today</span>}><TodayLabel /></ClientOnly>
      </p>
      <div className="mt-1.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-[28px] leading-tight text-white sm:text-[34px]">
          {name ? `Hello, ${name}.` : 'Hello there.'}
        </h1>
        <label className="relative flex h-9 w-full items-center sm:w-60">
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
      <p className="mt-1.5 text-sm leading-snug text-white/75">
        {isAdmin
          ? 'Everything front-of-house in one place: rota, leave, people and pay.'
          : 'Your shifts, requests and reviews, all in one place.'}
      </p>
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
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map(tile => <TileCard key={tile.label + (tile.view ?? '')} tile={tile} />)}
      </div>
    </section>
  );
}

function TileCard({ tile }: { tile: Tile }) {
  const Icon = tile.icon;
  return (
    <Link to={tile.to} search={(tile.view ? { view: tile.view } : {}) as never}
      className="group flex min-h-[56px] items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5 transition hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-primary/10 text-accent transition group-hover:bg-primary group-hover:text-primary-foreground">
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
