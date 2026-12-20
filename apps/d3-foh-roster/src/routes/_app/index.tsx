import { createFileRoute, Link, ClientOnly } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import {
  Activity, ArrowRight, CalendarDays, CalendarRange, ClipboardCheck, FileText, HeartPulse,
  LayoutGrid, Settings, Smartphone, Sparkles, Sun, UserPlus,
} from 'lucide-react';
import { meQuery } from '../../lib/queries';
import { VENUE_NAME } from '../../lib/types';

export const Route = createFileRoute('/_app/')({
  head: () => ({ meta: [{ title: 'Home · FOH Roster' }] }),
  component: Home,
});

type Tile = { to: string; label: string; blurb: string; icon: typeof Sun; view?: string };

const MANAGER_SECTIONS: { title: string; tiles: Tile[] }[] = [
  { title: 'Scheduling', tiles: [
    { to: '/daily', label: 'Day Board', blurb: "Who's on, stations and cover for today", icon: Sun },
    { to: '/schedule', label: 'Schedule', blurb: 'Master rota with compliance checks', icon: LayoutGrid },
    { to: '/weekly', label: 'Weekly Roster', blurb: 'Printable week at a glance', icon: CalendarRange },
    { to: '/auto-schedule', label: 'Auto Schedule', blurb: 'Draft a rota from weekly patterns', icon: Sparkles },
  ] },
  { title: 'Leave & Pay', tiles: [
    { to: '/sick', label: 'Absence Log', blurb: 'Sick days, status and evidence', icon: HeartPulse },
    { to: '/leave-plan', label: 'Leave Plan', blurb: 'Annual leave across the year', icon: CalendarRange },
    { to: '/ph', label: 'PH & Lieu Ledger', blurb: 'Public holidays and lieu balances', icon: CalendarDays },
    { to: '/timesheet', label: 'Timesheet', blurb: 'Hours worked for payroll', icon: FileText },
  ] },
  { title: 'Team', tiles: [
    { to: '/onboarding', label: 'Onboarding', blurb: 'New-hire checklists', icon: UserPlus },
    { to: '/appraisals', label: 'Appraisals', blurb: 'Reviews, goals and check-ins', icon: ClipboardCheck },
    { to: '/analytics', label: 'Insights', blurb: 'Coverage and team trends', icon: Activity },
    { to: '/setup', label: 'Setup', blurb: 'Staff, shift codes and access', icon: Settings },
  ] },
];

const STAFF_TILES: Tile[] = [
  { to: '/me', view: 'month', label: 'My Shifts', blurb: 'Your upcoming rota', icon: Smartphone },
  { to: '/me', view: 'requests', label: 'Requests', blurb: 'Days off and shift swaps', icon: CalendarDays },
  { to: '/me', view: 'records', label: 'Records', blurb: 'Sick certificates and balances', icon: HeartPulse },
  { to: '/me', view: 'reviews', label: 'Reviews', blurb: 'Your appraisals and goals', icon: ClipboardCheck },
];

function Home() {
  const { data: me } = useSuspenseQuery(meQuery);
  const name = me.staffName?.split(' ')[0];
  return (
    <div className="mx-auto max-w-6xl space-y-4 sm:space-y-5">
      <Hero name={name} isAdmin={me.isAdmin} />
      {me.isAdmin ? (
        MANAGER_SECTIONS.map(section => <Section key={section.title} title={section.title} tiles={section.tiles} />)
      ) : (
        <Section title="Your roster" tiles={STAFF_TILES} />
      )}
    </div>
  );
}

function Hero({ name, isAdmin }: { name?: string; isAdmin: boolean }) {
  return (
    <section className="relative overflow-hidden rounded-xl bg-secondary px-5 py-5 text-secondary-foreground">
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/60">
        {VENUE_NAME} · <ClientOnly fallback={<span>Today</span>}><TodayLabel /></ClientOnly>
      </p>
      <h1 className="mt-1.5 text-[28px] leading-tight text-white sm:text-[34px]">
        {name ? `Hello, ${name}.` : 'Hello there.'}
      </h1>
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
        {tiles.map(tile => <TileCard key={tile.label} tile={tile} />)}
      </div>
    </section>
  );
}

function TileCard({ tile }: { tile: Tile }) {
  const Icon = tile.icon;
  return (
    <Link to={tile.to} search={(tile.view ? { view: tile.view } : {}) as never}
      className="group flex min-h-[56px] items-center gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5 transition hover:border-primary/40">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-primary/10 text-accent transition group-hover:bg-primary group-hover:text-primary-foreground">
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-foreground">{tile.label}</span>
        <span className="mt-0.5 block truncate text-xs leading-snug text-muted-foreground">{tile.blurb}</span>
      </span>
      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-foreground sm:hidden" />
    </Link>
  );
}
