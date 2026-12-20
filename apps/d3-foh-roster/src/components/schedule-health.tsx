import { VisualElement, VisualScope } from './visual-content';
import { useMemo } from 'react';
import { Link } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, ExternalLink, Users } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@project/components/ui/dialog';
import { Button } from '@project/components/ui/button';
import { cn } from '@project/components/lib/utils';
import { mondayOf, monthDays, monthLabel, personMonth, shortDate, todayIso, type Rota } from '../lib/rota';
import { CHECK_KINDS, CHECK_LABEL, checkCounts, type CheckKind, type ScheduleCheck } from '../lib/schedule-checks';
import type { Staff } from '../lib/types';

const TONE: Record<CheckKind, string> = {
  coverage: 'text-destructive',
  rest: 'text-destructive',
  cap: 'text-warning',
  missing: 'text-warning dark:text-warning',
  run: 'text-violet-700 dark:text-violet-400',
  skills: 'text-primary',
  cert: 'text-warning',
};

/**
 * The whole state of the schedule in one line. Each item is the filter for its own issues, so the
 * strip is navigation rather than decoration: tapping Rest shows the people with short turnarounds.
 */
export function ScheduleHealth({
  checks,
  active,
  onPick,
}: {
  checks: ScheduleCheck[];
  active: CheckKind | null;
  onPick: (kind: CheckKind | null) => void;
}) {
  const counts = useMemo(() => checkCounts(checks), [checks]);
  const total = checks.length;
  return (
    <VisualElement as="div" visualId="components-schedule-health-tsx-div-37-4" className="flex flex-wrap items-center gap-1 text-[11px] sm:text-xs" role="group" aria-label="Schedule checks">
      {total === 0 ? (
        <VisualElement as="span" visualId="components-schedule-health-tsx-span-39-8" className="inline-flex items-center gap-1 rounded-md bg-success-subtle px-2 py-1 font-semibold text-success">
          ✓ This week is clear
        </VisualElement>
      ) : (
        CHECK_KINDS.filter(k => counts[k] > 0).map(k => (
          <VisualElement as="button" visualId="components-schedule-health-tsx-button-44-10" visualInstance={k}
            key={k}
            type="button"
            onClick={() => onPick(active === k ? null : k)}
            aria-pressed={active === k}
            title={`Show ${CHECK_LABEL[k].toLowerCase()} issues`}
            className={cn(
              'inline-flex items-center gap-1 rounded-md border px-1.5 py-1 tabular-nums transition-colors active:opacity-70',
              active === k ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted',
            )}
          >
            <VisualElement as="span" visualId="components-schedule-health-tsx-span-55-12" className={cn('font-semibold', active === k ? '' : TONE[k])}>{counts[k]}</VisualElement>
            <VisualElement as="span" visualId="components-schedule-health-tsx-span-56-12" className={active === k ? '' : 'text-muted-foreground'}>{CHECK_LABEL[k]}</VisualElement>
          </VisualElement>
        ))
      )}
    </VisualElement>
  );
}

/** One issue at a time, with the reason and the place it lives. */
export function IssueNavigator({
  checks,
  index,
  onStep,
  onJump,
  onClose,
}: {
  checks: ScheduleCheck[];
  index: number;
  onStep: (delta: number) => void;
  onJump: (c: ScheduleCheck) => void;
  onClose: () => void;
}) {
  const item = checks[index];
  if (!item) return null;
  return (
    <VisualElement as="div" visualId="components-schedule-health-tsx-div-81-4" className="mb-2 flex items-center gap-2 rounded-lg border border-border bg-card px-2 py-1.5 text-xs">
      <VisualElement as="span" visualId="components-schedule-health-tsx-span-82-6" className={cn('font-semibold', TONE[item.kind])}>{CHECK_LABEL[item.kind]}</VisualElement>
      <VisualElement as="span" visualId="components-schedule-health-tsx-span-83-6" className="min-w-0 flex-1 truncate">
        {item.staffName ? `${item.staffName} · ` : ''}
        <VisualElement as="span" visualId="components-schedule-health-tsx-span-85-8" className="font-mono">{shortDate(item.date)}</VisualElement> - {item.reason}
      </VisualElement>
      <VisualElement as="span" visualId="components-schedule-health-tsx-span-87-6" className="shrink-0 tabular-nums text-muted-foreground">
        {index + 1}/{checks.length}
      </VisualElement>
      <VisualElement as={Button} visualId="components-schedule-health-tsx-Button-90-6" variant="ghost" size="icon" className="h-8 w-8" aria-label="Previous issue" onClick={() => onStep(-1)}>
        <ChevronLeft className="h-4 w-4" />
      </VisualElement>
      <VisualElement as={Button} visualId="components-schedule-health-tsx-Button-93-6" variant="ghost" size="icon" className="h-8 w-8" aria-label="Next issue" onClick={() => onStep(1)}>
        <ChevronRight className="h-4 w-4" />
      </VisualElement>
      <VisualElement as={Button} visualId="components-schedule-health-tsx-Button-96-6" variant="outline" size="sm" className="h-8" onClick={() => onJump(item)}>
        Show in grid
      </VisualElement>
      <VisualElement as={Button} visualId="components-schedule-health-tsx-Button-99-6" variant="ghost" size="icon" className="h-8 w-8" aria-label="Close the issue navigator" onClick={onClose}>
        <ChevronRight className="h-4 w-4 rotate-90" />
      </VisualElement>
    </VisualElement>
  );
}

/** Everything about one day, without leaving the grid. */
export function CoveragePanel({
  rota,
  date,
  days,
  onClose,
}: {
  rota: Rota;
  date: string;
  days: string[];
  onClose: () => void;
}) {
  const d = rota.day(date);
  const working = rota.data.codes.find(c => c.isWorkingShift);
  const relief = working ? rota.reliefCandidates(date, 'All', working.code).slice(0, 4) : [];
  return (
    <VisualScope visualId="components-schedule-health-tsx-SheetShell-122-4"><SheetShell title={`Coverage · ${shortDate(date)}`} onClose={onClose}>
      <VisualElement as="div" visualId="components-schedule-health-tsx-div-123-6" className="grid grid-cols-3 gap-2 text-center text-xs">
        {[
          ['On duty', d.onDuty],
          ['Target', d.target],
          ['Shortfall', Math.max(0, d.target - d.onDuty)],
        ].map(([label, value]) => (
          <VisualElement as="div" visualId="components-schedule-health-tsx-div-129-10" visualInstance={String(label)} key={String(label)} className="rounded-md border border-border px-2 py-1.5">
            <VisualElement as="div" visualId="components-schedule-health-tsx-div-130-12" className="font-mono text-base tabular-nums">{value as number}</VisualElement>
            <VisualElement as="div" visualId="components-schedule-health-tsx-div-131-12" className="text-[10px] text-muted-foreground">{label as string}</VisualElement>
          </VisualElement>
        ))}
      </VisualElement>
      <VisualElement as="dl" visualId="components-schedule-health-tsx-dl-135-6" className="mt-2 space-y-1 text-xs">
        <VisualElement as="div" visualId="components-schedule-health-tsx-div-136-8" className="flex justify-between gap-2">
          <VisualElement as="dt" visualId="components-schedule-health-tsx-dt-137-10" className="text-muted-foreground">Managers + PIC</VisualElement>
          <VisualElement as="dd" visualId="components-schedule-health-tsx-dd-138-10" className="font-mono tabular-nums">{d.managersAndPics}</VisualElement>
        </VisualElement>
        <VisualElement as="div" visualId="components-schedule-health-tsx-div-140-8" className="flex justify-between gap-2">
          <VisualElement as="dt" visualId="components-schedule-health-tsx-dt-141-10" className="text-muted-foreground">Manager on duty</VisualElement>
          <VisualElement as="dd" visualId="components-schedule-health-tsx-dd-142-10" className={cn('truncate', d.tooFewManagers && 'font-semibold text-destructive')}>{d.mod.join(', ') || '—'}</VisualElement>
        </VisualElement>
        {Object.entries(d.byDept).map(([dept, n]) => (
          <VisualElement as="div" visualId="components-schedule-health-tsx-div-145-10" visualInstance={dept} key={dept} className="flex justify-between gap-2">
            <VisualElement as="dt" visualId="components-schedule-health-tsx-dt-146-12" className="text-muted-foreground">{dept}</VisualElement>
            <VisualElement as="dd" visualId="components-schedule-health-tsx-dd-147-12" className="font-mono tabular-nums">{n}</VisualElement>
          </VisualElement>
        ))}
      </VisualElement>
      <VisualElement as="h3" visualId="components-schedule-health-tsx-h3-151-6" className="mt-3 text-xs font-semibold">Hourly cover</VisualElement>
      <VisualElement as="div" visualId="components-schedule-health-tsx-div-152-6" className="mt-1 flex items-end gap-0.5" aria-hidden="true">
        {d.hourly.map((n, i) => (
          <VisualElement as="div" visualId="components-schedule-health-tsx-div-154-10" visualInstance={i} key={i} className="flex-1 rounded-sm bg-primary/70" style={{ height: `${Math.max(2, n * 6)}px` }} />
        ))}
      </VisualElement>
      <VisualElement as="div" visualId="components-schedule-health-tsx-div-157-6" className="mt-1 flex justify-between text-[10px] text-muted-foreground">
        <VisualElement as="span" visualId="components-schedule-health-tsx-span-158-8">05:00</VisualElement>
        <VisualElement as="span" visualId="components-schedule-health-tsx-span-159-8">23:00</VisualElement>
      </VisualElement>
      <VisualElement as="h3" visualId="components-schedule-health-tsx-h3-161-6" className="mt-3 text-xs font-semibold">Available relief</VisualElement>
      {relief.length === 0 ? (
        <VisualElement as="p" visualId="components-schedule-health-tsx-p-163-8" className="mt-1 text-xs text-muted-foreground">Nobody free to cover this day.</VisualElement>
      ) : (
        <VisualElement as="ul" visualId="components-schedule-health-tsx-ul-165-8" className="mt-1 space-y-1 text-xs">
          {relief.map(r => (
            <VisualElement as="li" visualId="components-schedule-health-tsx-li-167-12" visualInstance={r.staff.id} key={r.staff.id} className="flex items-center justify-between gap-2">
              <VisualElement as="span" visualId="components-schedule-health-tsx-span-168-14" className="truncate">{r.staff.name}</VisualElement>
              <VisualElement as="span" visualId="components-schedule-health-tsx-span-169-14" className={cn('shrink-0 text-[10px]', r.eligible ? 'text-success' : 'text-warning')}>
                {r.eligible ? `free · ${r.weekDays}/${r.staff.weeklyCapDays}` : r.issues.join(', ')}
              </VisualElement>
            </VisualElement>
          ))}
        </VisualElement>
      )}
      <VisualElement as="div" visualId="components-schedule-health-tsx-div-176-6" className="mt-3 flex items-center gap-2">
        <VisualElement as={Button} visualId="components-schedule-health-tsx-Button-177-8" asChild variant="outline" size="sm" className="flex-1">
          <Link to="/daily" search={{ date }}>
            Open Day Board <ExternalLink className="ml-1 h-3.5 w-3.5" />
          </Link>
        </VisualElement>
        <VisualElement as={Button} visualId="components-schedule-health-tsx-Button-182-8" asChild variant="ghost" size="sm">
          <Link to="/analytics" search={{ tab: 'coverage' }}>
            Coverage report
          </Link>
        </VisualElement>
      </VisualElement>
      <VisualElement as="p" visualId="components-schedule-health-tsx-p-188-6" className="mt-2 text-[10px] text-muted-foreground">
        {days.length} day{days.length === 1 ? '' : 's'} in view · targets come from Setup.
      </VisualElement>
    </SheetShell></VisualScope>
  );
}

/** Everything about one person, without adding columns to the grid. */
export function PersonPanel({ rota, staff, ym, onClose }: { rota: Rota; staff: Staff; ym: string; onClose: () => void }) {
  const days = useMemo(() => monthDays(ym), [ym]);
  const m = useMemo(() => personMonth(rota, staff, days), [rota, staff, days]);
  const week = rota.weekTotal(staff.id, mondayOf(days.find(d => d >= todayIso()) ?? days[0]));
  const leave = (rota.data.leaveRequests ?? []).filter(
    r => r.staffId === staff.id && r.status === 'Approved' && r.fromDate >= days[0],
  );
  return (
    <VisualScope visualId="components-schedule-health-tsx-SheetShell-204-4"><SheetShell title={staff.name} subtitle={`${staff.department} · ${staff.role}`} onClose={onClose}>
      <VisualElement as="div" visualId="components-schedule-health-tsx-div-205-6" className="grid grid-cols-4 gap-1.5 text-center text-xs">
        {[
          ['Days', m.days],
          ['Hours', m.paidHours],
          ['Off', m.off],
          ['Sick', m.sick],
        ].map(([label, value]) => (
          <VisualElement as="div" visualId="components-schedule-health-tsx-div-212-10" visualInstance={String(label)} key={String(label)} className="rounded-md border border-border px-1 py-1">
            <VisualElement as="div" visualId="components-schedule-health-tsx-div-213-12" className="font-mono text-sm tabular-nums">{value as number}</VisualElement>
            <VisualElement as="div" visualId="components-schedule-health-tsx-div-214-12" className="text-[10px] text-muted-foreground">{label as string}</VisualElement>
          </VisualElement>
        ))}
      </VisualElement>
      <VisualElement as="dl" visualId="components-schedule-health-tsx-dl-218-6" className="mt-2 space-y-1 text-xs">
        <VisualScope visualId="components-schedule-health-tsx-Row-219-8"><Row label="Weekly cap" value={`${staff.weeklyCapDays} days`} /></VisualScope>
        <VisualScope visualId="components-schedule-health-tsx-Row-220-8"><Row label={`Week of ${shortDate(days[0])}`} value={`${week} scheduled`} /></VisualScope>
        <VisualScope visualId="components-schedule-health-tsx-Row-221-8"><Row label="Short rest gaps" value={String(m.shortRests ?? 0)} warn={(m.shortRests ?? 0) > 0} /></VisualScope>
        <VisualScope visualId="components-schedule-health-tsx-Row-222-8"><Row label="Closing shifts" value={String(m.closing)} /></VisualScope>
        <VisualScope visualId="components-schedule-health-tsx-Row-223-8"><Row label="Weekend days" value={String(m.weekend)} /></VisualScope>
        <VisualScope visualId="components-schedule-health-tsx-Row-224-8"><Row label="Certificate" value={staff.certExpiryDate ? staff.certExpiryDate : 'not recorded'} /></VisualScope>
      </VisualElement>
      <VisualElement as="h3" visualId="components-schedule-health-tsx-h3-226-6" className="mt-3 text-xs font-semibold">Qualifications</VisualElement>
      <VisualElement as="p" visualId="components-schedule-health-tsx-p-227-6" className="text-xs text-muted-foreground">{staff.skills.length ? staff.skills.join(' · ') : 'None recorded'}</VisualElement>
      <VisualElement as="h3" visualId="components-schedule-health-tsx-h3-228-6" className="mt-3 text-xs font-semibold">Approved leave in {monthLabel(ym)}</VisualElement>
      {leave.length === 0 ? (
        <VisualElement as="p" visualId="components-schedule-health-tsx-p-230-8" className="text-xs text-muted-foreground">None.</VisualElement>
      ) : (
        <VisualElement as="ul" visualId="components-schedule-health-tsx-ul-232-8" className="space-y-0.5 text-xs">
          {leave.map(r => (
            <VisualElement as="li" visualId="components-schedule-health-tsx-li-234-12" visualInstance={r.id} key={r.id}>
              {shortDate(r.fromDate)} → {shortDate(r.toDate)} · {r.leaveType}
            </VisualElement>
          ))}
        </VisualElement>
      )}
      <VisualElement as="div" visualId="components-schedule-health-tsx-div-240-6" className="mt-3 flex items-center gap-2">
        <VisualElement as={Button} visualId="components-schedule-health-tsx-Button-241-8" asChild variant="outline" size="sm" className="flex-1">
          <Link to="/setup">
            <Users className="mr-1 h-3.5 w-3.5" /> Staff record
          </Link>
        </VisualElement>
        <VisualElement as={Button} visualId="components-schedule-health-tsx-Button-246-8" asChild variant="ghost" size="sm">
          <Link to="/analytics">Insights</Link>
        </VisualElement>
      </VisualElement>
    </SheetShell></VisualScope>
  );
}

function Row({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <VisualElement as="div" visualId="components-schedule-health-tsx-div-256-4" className="flex justify-between gap-2">
      <VisualElement as="dt" visualId="components-schedule-health-tsx-dt-257-6" className="text-muted-foreground">{label}</VisualElement>
      <VisualElement as="dd" visualId="components-schedule-health-tsx-dd-258-6" className={cn('font-mono tabular-nums', warn && 'font-semibold text-destructive')}>{value}</VisualElement>
    </VisualElement>
  );
}

/** One dialog shape for both panels: a sheet on a phone, a centred card on a desktop. */
function SheetShell({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Dialog open onOpenChange={v => !v && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[85dvh] overflow-auto max-sm:inset-x-0 max-sm:bottom-0 max-sm:top-auto max-sm:w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none"
      >
        <DialogTitle className="text-sm">
          {title}
          {subtitle && <VisualElement as="span" visualId="components-schedule-health-tsx-span-283-23" className="block text-xs font-normal text-muted-foreground">{subtitle}</VisualElement>}
        </DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}
