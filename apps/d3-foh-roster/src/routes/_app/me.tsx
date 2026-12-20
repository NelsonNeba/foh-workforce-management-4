import { VisualElement, VisualScope } from '../../components/visual-content';
import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { queryOptions, useSuspenseQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  FileUp,
  HandHelping,
  LogOut,
  Palmtree,
  Stethoscope,
  X,
} from 'lucide-react';
import { useUpload } from 'zitejs/upload';
import { logout } from 'zitejs/auth';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '../../components/responsive-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { Switch } from '@project/components/ui/switch';
import { cn } from '@project/components/lib/utils';
import { DatePicker } from '@project/components/ui/date-picker';
import { format } from 'date-fns';
import { RouteError, PageSkeleton, PageHeader, Pill, Stat, StatRow } from '../../components/bits';
import { MyReviews } from '../../components/my-reviews';
import { useRosterMutation } from '../../lib/queries';
import {
  DOW,
  addDays,
  dow,
  isPendingOff,
  mondayOf,
  monthCap,
  monthDays,
  monthEnd,
  monthLabel,
  monthStart,
  shortDate,
  todayIso,
} from '../../lib/rota';
import {
  cancelLeaveRequest,
  cancelShiftSwap,
  acknowledgeRosterChanges,
  cancelDayOff,
  claimOpenShift,
  getMyPortal,
  postShiftSwap,
  requestDayOff,
  requestLeave,
  submitSickCertificate,
} from '../../lib/roster.functions';
import { defaultLeaveDays, leaveEndDate, LEAVE_LAW_NOTES } from '../../lib/leave';
import { LEAVE_TYPES, type Entry, type ShiftCode } from '../../lib/types';

const portalQuery = (today: string) =>
  queryOptions({
    queryKey: ['portal', today],
    queryFn: () =>
      getMyPortal({
        data: {
          from: today,
          to: addDays(today, 42),
          monthFrom: monthStart(today.slice(0, 7)),
          monthTo: monthEnd(today.slice(0, 7)),
        },
      }),
  });

export const Route = createFileRoute('/_app/me')({
  validateSearch: z.object({ view: z.enum(['month', 'requests', 'records', 'reviews']).optional() }),
  loader: ({ context }) => context.queryClient.query(portalQuery(todayIso())),
  head: () => ({ meta: [{ title: 'My Shifts · D3 FOH' }] }),
  pendingComponent: PageSkeleton,
  errorComponent: RouteError,
  component: MePage,
});

function MePage() {
  const today = todayIso();
  const { data } = useSuspenseQuery(portalQuery(today));
  const search = Route.useSearch();
  const view = search.view ?? 'month';
  const [dialog, setDialog] = useState<'off' | 'leave' | 'sick' | 'swap' | null>(null);
  const [swapInitialDate, setSwapInitialDate] = useState<string | undefined>(undefined);
  const [workingOnly, setWorkingOnly] = useState(false);
  const [weekOffset, setWeekOffset] = useState(0);
  const [swapFilter, setSwapFilter] = useState<'active' | 'all'>('active');

  const cancelOff = useRosterMutation((date: string) => cancelDayOff({ data: { date } }), 'Day-off request withdrawn');
  const ack = useRosterMutation(() => acknowledgeRosterChanges(), 'Thanks - marked as seen');
  const claim = useRosterMutation(
    (swapId: string) => claimOpenShift({ data: { swapId } }),
    'Shift claimed! Awaiting manager approval.',
  );
  const cancel = useRosterMutation((swapId: string) => cancelShiftSwap({ data: { swapId } }), 'Swap request cancelled');
  const cancelLeave = useRosterMutation(
    (leaveId: string) => cancelLeaveRequest({ data: { leaveId } }),
    'Leave request cancelled',
  );

  if (!data)
    return (
      <VisualElement as="div" visualId="routes--app-me-tsx-div-110-6" className="mx-auto max-w-md rounded-lg border border-border bg-card p-6 text-center">
        <VisualElement as="h1" visualId="routes--app-me-tsx-h1-111-8" className="text-xl font-semibold">Almost there</VisualElement>
        <VisualElement as="p" visualId="routes--app-me-tsx-p-112-8" className="mt-2 text-xs text-muted-foreground">
          Your sign-in email isn't linked to a staff profile yet. Ask your manager to add it to your profile in Setup.
        </VisualElement>
        <VisualElement as={Button} visualId="routes--app-me-tsx-Button-115-8"
          variant="outline"
          className="mt-4 h-9 rounded-full border-primary px-5 text-xs text-primary"
          onClick={() => logout()}
        >
          <LogOut className="mr-1.5 h-3.5 w-3.5" />
          Sign out
        </VisualElement>
      </VisualElement>
    );

  const codes = new Map(data.codes.map(c => [c.code, c]));
  const byDate = new Map(data.entries.map(e => [e.date, e]));
  const hol = new Map(data.holidays.map(h => [h.date, h.name]));
  const weekStart = mondayOf(today);
  const weekFirst = addDays(weekStart, weekOffset * 7);
  const weekRows = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(weekFirst, i);
    const e = byDate.get(d);
    const c = e ? codes.get(e.code) : undefined;
    const worked = !!c?.isWorkingShift;
    // A public holiday not worked is still paid - the strip shows what the person is paid, not just what they touch.
    const paidDay = hol.has(d) || c?.kind === 'Holiday';
    const hours = worked ? c!.paidHours : paidDay ? data.hours.phPaidHours : 0;
    return { d, e, c, worked, hours };
  });
  const weekHours = weekRows.reduce((a, r) => a + r.hours, 0);
  const weekRange = `${shortDate(weekFirst)} – ${shortDate(addDays(weekFirst, 6))}`;
  const weekHeading =
    weekOffset === 0 ? 'This week' : weekOffset === 1 ? 'Next week' : weekOffset === -1 ? 'Last week' : 'Week';
  const weekList = workingOnly ? weekRows.filter(r => r.worked) : weekRows;
  const goWeek = (delta: number) => setWeekOffset(w => Math.max(-26, Math.min(26, w + delta)));
  const pendingOffs = data.entries
    .filter(e => isPendingOff(e.code) && e.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const monthRows = monthDays(today.slice(0, 7)).map(d => {
    const e = byDate.get(d);
    const c = e ? codes.get(e.code) : undefined;
    const worked = !!c?.isWorkingShift;
    const paidDay = hol.has(d) || c?.kind === 'Holiday';
    const hours = worked ? c!.paidHours : paidDay ? data.hours.phPaidHours : null;
    return { d, c, worked: worked ? 1 : 0, hours };
  });
  const monthTotals = {
    hours: monthRows.reduce((a, r) => a + (r.hours ?? 0), 0),
    days: monthRows.filter(r => r.worked).length,
  };
  const ym = today.slice(0, 7);
  const worked = monthDays(ym).filter(d => codes.get(byDate.get(d)?.code ?? '')?.isWorkingShift).length;
  // A public holiday on a weekday is not an expected working day; monthCap takes it off the target.
  const cap = monthCap(monthDays(ym), [...hol.keys()], data.me.weeklyCapDays);
  const upcomingHolidays = data.holidays.filter(h => h.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  // "Next shift" means the next one; today's is already on the strip above.
  const next = Array.from({ length: 56 }, (_, i) => addDays(today, i + 1)).find(
    d => codes.get(byDate.get(d)?.code ?? '')?.isWorkingShift,
  );

  const visibleSwaps = useMemo(
    () =>
      swapFilter === 'active' ? data.mySwaps.filter(sw => ['Open', 'Awaiting Manager'].includes(sw.status)) : data.mySwaps,
    [data.mySwaps, swapFilter],
  );

  const openSwapForDate = (date?: string) => {
    setSwapInitialDate(date);
    setDialog('swap');
  };

  return (
    <VisualElement as="div" visualId="routes--app-me-tsx-div-184-4" className="mx-auto max-w-2xl">
      <VisualScope visualId="routes--app-me-tsx-PageHeader-185-6"><PageHeader title="My Shifts" subtitle={`Hi ${data.me.name} · ${data.me.department} · ${data.me.role}`} /></VisualScope>

      {data.rosterChanges.length > 0 && (
        <VisualElement as="div" visualId="routes--app-me-tsx-div-188-8" className="mb-4 rounded-lg border border-warning-border/40 bg-warning/5 p-3">
          <VisualElement as="div" visualId="routes--app-me-tsx-div-189-10" className="mb-1.5 flex items-center justify-between gap-2">
            <VisualElement as="h2" visualId="routes--app-me-tsx-h2-190-12" className="text-xs font-semibold uppercase tracking-wider text-warning">Your roster changed</VisualElement>
            <VisualElement as={Button} visualId="routes--app-me-tsx-Button-191-12"
              size="sm"
              variant="ghost"
              className="h-11 px-3 text-xs sm:h-9"
              disabled={ack.isPending}
              onClick={() => ack.mutate(undefined)}
            >
              Got it
            </VisualElement>
          </VisualElement>
          <VisualElement as="ul" visualId="routes--app-me-tsx-ul-201-10" className="space-y-1 text-xs">
            {data.rosterChanges.slice(0, 4).map(c => (
              <VisualElement as="li" visualId="routes--app-me-tsx-li-203-14" visualInstance={c.id} key={c.id} className="flex flex-wrap items-center gap-1.5">
                <VisualElement as="span" visualId="routes--app-me-tsx-span-204-16" className="font-mono tabular-nums">{shortDate(c.date)}</VisualElement>
                <VisualElement as="span" visualId="routes--app-me-tsx-span-205-16" className="text-muted-foreground line-through">{c.fromCode}</VisualElement>
                <VisualElement as="span" visualId="routes--app-me-tsx-span-206-16" className="text-muted-foreground">→</VisualElement>
                <VisualElement as="span" visualId="routes--app-me-tsx-span-207-16" className="font-semibold">{c.toCode}</VisualElement>
              </VisualElement>
            ))}
          </VisualElement>
          {data.rosterChanges.length > 4 && (
            <VisualElement as="p" visualId="routes--app-me-tsx-p-212-12" className="mt-1 text-xs text-muted-foreground">+{data.rosterChanges.length - 4} more</VisualElement>
          )}
        </VisualElement>
      )}

      {view === 'month' && (
        <>
          <VisualScope visualId="routes--app-me-tsx-StatRow-219-10"><StatRow>
            <VisualScope visualId="routes--app-me-tsx-Stat-220-12"><Stat
              label="Next shift"
              value={<VisualElement as="span" visualId="routes--app-me-tsx-span-222-21" className="text-sm">{next ? byDate.get(next)!.code : '—'}</VisualElement>}
              hint={next ? `${shortDate(next)} · ${codes.get(byDate.get(next)!.code)?.paidHours ?? 0}h` : 'Nothing rostered'}
            /></VisualScope>
            <VisualScope visualId="routes--app-me-tsx-Stat-225-12"><Stat
              label="Annual leave"
              value={`${data.leaveSummary.available.toFixed(1)}d`}
              hint={`${data.leaveSummary.accruedThisYear.toFixed(1)} accrued · ${data.leaveSummary.takenThisYear}d used · ${data.leaveSummary.pendingThisYear}d pend`}
              tone={data.leaveSummary.available <= 0 ? 'bad' : undefined}
            /></VisualScope>
            <VisualScope visualId="routes--app-me-tsx-Stat-231-12"><Stat label="PH lieu balance" value={data.lieu.balance.toFixed(1)} hint="days owed" /></VisualScope>
            <VisualScope visualId="routes--app-me-tsx-Stat-232-12"><Stat
              label={`Worked · ${monthLabel(ym).split(' ')[0]}`}
              value={`${worked}/${cap}`}
              hint={`days vs cap (PH excluded) · ${data.hours.month}h paid this month · ${data.hours.week}h this week`}
              tone={worked > cap ? 'bad' : undefined}
            /></VisualScope>
          </StatRow></VisualScope>

          {upcomingHolidays.length > 0 && (
            <VisualElement as="p" visualId="routes--app-me-tsx-p-241-12" className="mb-4 text-xs text-muted-foreground">
              Next public holiday: <VisualElement as="span" visualId="routes--app-me-tsx-span-242-35" className="font-semibold text-foreground">{upcomingHolidays[0].name}</VisualElement> on{' '}
              {shortDate(upcomingHolidays[0].date)} · working a PH earns a lieu day
            </VisualElement>
          )}
        </>
      )}

      {view === 'requests' && (
        <>
          <VisualElement as="div" visualId="routes--app-me-tsx-div-251-10" className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <VisualElement as={Button} visualId="routes--app-me-tsx-Button-252-12"
              className="h-9 justify-start rounded-full px-3.5 text-xs font-normal sm:justify-center"
              onClick={() => openSwapForDate(undefined)}
            >
              <ArrowLeftRight className="mr-1.5 h-3.5 w-3.5 shrink-0" />
              <VisualElement as="span" visualId="routes--app-me-tsx-span-257-14">Offer / Swap</VisualElement>
            </VisualElement>
            <VisualElement as={Button} visualId="routes--app-me-tsx-Button-259-12"
              variant="outline"
              className="h-9 justify-start rounded-full border-primary bg-card px-3.5 text-xs font-normal text-primary hover:bg-primary/5 hover:text-primary sm:justify-center"
              onClick={() => setDialog('leave')}
            >
              <Palmtree className="mr-1.5 h-3.5 w-3.5 shrink-0" />
              <VisualElement as="span" visualId="routes--app-me-tsx-span-265-14">Vacation / Leave</VisualElement>
            </VisualElement>
            <VisualElement as={Button} visualId="routes--app-me-tsx-Button-267-12"
              variant="outline"
              className="h-9 justify-start rounded-full border-primary bg-card px-3.5 text-xs font-normal text-primary hover:bg-primary/5 hover:text-primary sm:justify-center"
              onClick={() => setDialog('off')}
            >
              <CalendarOff className="mr-1.5 h-3.5 w-3.5 shrink-0" />
              <VisualElement as="span" visualId="routes--app-me-tsx-span-273-14">Day off</VisualElement>
            </VisualElement>
            <VisualElement as={Button} visualId="routes--app-me-tsx-Button-275-12"
              variant="outline"
              className="h-9 justify-start rounded-full border-primary bg-card px-3.5 text-xs font-normal text-primary hover:bg-primary/5 hover:text-primary sm:justify-center"
              onClick={() => setDialog('sick')}
            >
              <Stethoscope className="mr-1.5 h-3.5 w-3.5 shrink-0" />
              <VisualElement as="span" visualId="routes--app-me-tsx-span-281-14">Sick cert</VisualElement>
            </VisualElement>
          </VisualElement>

          {(data.me.skills.length > 0 || data.me.certExpiryDate) && (
            <VisualElement as="div" visualId="routes--app-me-tsx-div-286-12" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-xs">
              <VisualElement as="div" visualId="routes--app-me-tsx-div-287-14" className="flex flex-wrap items-center gap-1.5">
                <Award className="h-3.5 w-3.5 text-primary" />
                <VisualElement as="span" visualId="routes--app-me-tsx-span-289-16" className="font-semibold">Skills:</VisualElement>
                {data.me.skills.length > 0 ? (
                  data.me.skills.map(sk => (
                    <VisualElement as="span" visualId="routes--app-me-tsx-span-292-20" visualInstance={sk} key={sk} className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                      {sk}
                    </VisualElement>
                  ))
                ) : (
                  <VisualElement as="span" visualId="routes--app-me-tsx-span-297-18" className="text-muted-foreground">None tagged</VisualElement>
                )}
              </VisualElement>
              {data.me.certExpiryDate && (
                <VisualElement as="span" visualId="routes--app-me-tsx-span-301-16" className="font-mono text-xs text-muted-foreground">Cert exp: {data.me.certExpiryDate}</VisualElement>
              )}
            </VisualElement>
          )}

          {data.openShifts.length > 0 && (
            <VisualElement as="section" visualId="routes--app-me-tsx-section-307-12" className="mb-5 rounded-lg border border-primary/25 bg-card p-4">
              <VisualElement as="div" visualId="routes--app-me-tsx-div-308-14" className="mb-2 flex items-center justify-between">
                <VisualElement as="h2" visualId="routes--app-me-tsx-h2-309-16" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
                  <HandHelping className="h-3.5 w-3.5" /> Open Shift Board ({data.me.filterGroup})
                </VisualElement>
                <VisualElement as="span" visualId="routes--app-me-tsx-span-312-16" className="text-xs text-muted-foreground">{data.openShifts.length} available</VisualElement>
              </VisualElement>
              <VisualElement as="div" visualId="routes--app-me-tsx-div-314-14" className="space-y-2">
                {data.openShifts.map(sw => {
                  const sc = codes.get(sw.requesterShiftCode);
                  const isMine = sw.requesterId === data.me.id;
                  return (
                    <VisualElement as="div" visualId="routes--app-me-tsx-div-319-20" visualInstance={sw.id}
                      key={sw.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background/60 px-3 py-2 text-xs"
                    >
                      <VisualElement as="div" visualId="routes--app-me-tsx-div-323-22" className="min-w-0 flex-1">
                        <VisualElement as="div" visualId="routes--app-me-tsx-div-324-24" className="flex flex-wrap items-center gap-2">
                          <VisualElement as="span" visualId="routes--app-me-tsx-span-325-26" className="font-semibold">{shortDate(sw.requesterDate)}</VisualElement>
                          <VisualElement as="span" visualId="routes--app-me-tsx-span-326-26"
                            className="rounded-full px-2 py-0.5 font-mono text-xs text-neutral-800"
                            style={{ backgroundColor: sc?.colorHex ?? 'hsl(var(--muted))' }}
                          >
                            {sc ? `${sc.startTime} – ${sc.endTime}` : sw.requesterShiftCode}
                          </VisualElement>
                          <VisualElement as="span" visualId="routes--app-me-tsx-span-332-26" className="text-muted-foreground">from {isMine ? 'you' : sw.requesterName}</VisualElement>
                        </VisualElement>
                        {sw.note && <VisualElement as="div" visualId="routes--app-me-tsx-div-334-36" className="mt-0.5 italic text-muted-foreground">"{sw.note}"</VisualElement>}
                        {!isMine && !sw.eligible && (
                          <VisualElement as="div" visualId="routes--app-me-tsx-div-336-26" className="mt-0.5 text-xs font-semibold text-destructive">{sw.issues.join(' · ')}</VisualElement>
                        )}
                      </VisualElement>
                      {isMine ? (
                        <VisualElement as={Button} visualId="routes--app-me-tsx-Button-340-24"
                          size="sm"
                          variant="ghost"
                          className="h-11 rounded-full px-3 text-xs text-destructive hover:bg-destructive/5 sm:h-9"
                          disabled={cancel.isPending}
                          title={cancel.isPending ? 'Withdrawing…' : 'Withdraw this request'}
                          onClick={() => cancel.mutate(sw.id)}
                        >
                          Withdraw
                        </VisualElement>
                      ) : (
                        <VisualElement as={Button} visualId="routes--app-me-tsx-Button-351-24"
                          size="sm"
                          className="h-11 rounded-full px-3 text-xs font-normal sm:h-9"
                          disabled={!sw.eligible || claim.isPending}
                          onClick={() => claim.mutate(sw.id)}
                          title={sw.eligible ? 'Claim shift for manager approval' : sw.issues.join(' · ')}
                        >
                          Claim shift
                        </VisualElement>
                      )}
                    </VisualElement>
                  );
                })}
              </VisualElement>
            </VisualElement>
          )}

          {data.myLeave.length > 0 && (
            <VisualElement as="section" visualId="routes--app-me-tsx-section-369-12" className="mb-5">
              {pendingOffs.length > 0 && (
                <VisualElement as="div" visualId="routes--app-me-tsx-div-371-16" className="mb-4">
                  <VisualElement as="h2" visualId="routes--app-me-tsx-h2-372-18" className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    My day-off requests
                  </VisualElement>
                  <VisualElement as="div" visualId="routes--app-me-tsx-div-375-18" className="divide-y divide-border rounded-lg border border-border bg-card text-xs">
                    {pendingOffs.map(e => (
                      <VisualElement as="div" visualId="routes--app-me-tsx-div-377-22" visualInstance={e.date} key={e.date} className="flex items-center justify-between gap-2 px-3 py-2">
                        <VisualElement as="div" visualId="routes--app-me-tsx-div-378-24" className="min-w-0">
                          <VisualElement as="span" visualId="routes--app-me-tsx-span-379-26" className="font-mono tabular-nums">{shortDate(e.date)}</VisualElement>
                          <VisualElement as="span" visualId="routes--app-me-tsx-span-380-26" className="ml-2 rounded-full bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                            Pending
                          </VisualElement>
                          {e.note && (
                            <VisualElement as="span" visualId="routes--app-me-tsx-span-384-28" className="ml-2 text-muted-foreground">
                              {e.note.replace(/\[Prior:[^\]]*\]/, '').trim()}
                            </VisualElement>
                          )}
                        </VisualElement>
                        <VisualElement as={Button} visualId="routes--app-me-tsx-Button-389-24"
                          size="sm"
                          variant="ghost"
                          className="h-11 shrink-0 px-3 text-xs sm:h-9"
                          disabled={cancelOff.isPending}
                          onClick={() => cancelOff.mutate(e.date)}
                        >
                          Withdraw
                        </VisualElement>
                      </VisualElement>
                    ))}
                  </VisualElement>
                </VisualElement>
              )}

              <VisualElement as="h2" visualId="routes--app-me-tsx-h2-404-14" className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                My leave requests
              </VisualElement>
              <VisualElement as="div" visualId="routes--app-me-tsx-div-407-14" className="divide-y divide-border rounded-lg border border-border bg-card text-xs">
                {data.myLeave.map(lr => (
                  <VisualElement as="div" visualId="routes--app-me-tsx-div-409-18" visualInstance={lr.id} key={lr.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                    <VisualElement as="div" visualId="routes--app-me-tsx-div-410-20" className="min-w-0 flex-1">
                      <VisualElement as="div" visualId="routes--app-me-tsx-div-411-22" className="font-semibold">
                        {lr.leaveType} · {lr.totalDays}d ({shortDate(lr.fromDate)} → {shortDate(lr.toDate)})
                      </VisualElement>
                      {lr.reason && <VisualElement as="div" visualId="routes--app-me-tsx-div-414-36" className="truncate text-xs text-muted-foreground">{lr.reason}</VisualElement>}
                    </VisualElement>
                    <VisualElement as="div" visualId="routes--app-me-tsx-div-416-20" className="flex shrink-0 items-center gap-2">
                      <VisualScope visualId="routes--app-me-tsx-Pill-417-22"><Pill
                        tone={
                          lr.status === 'Approved'
                            ? 'good'
                            : lr.status === 'Declined'
                              ? 'bad'
                              : lr.status === 'Cancelled'
                                ? 'muted'
                                : 'warn'
                        }
                      >
                        {lr.status}
                      </Pill></VisualScope>
                      {lr.status === 'Pending' && (
                        <VisualElement as={Button} visualId="routes--app-me-tsx-Button-431-24"
                          aria-label="Cancel leave request"
                          size="icon"
                          variant="ghost"
                          className="h-9 w-9 rounded-full text-muted-foreground hover:text-destructive"
                          title="Cancel leave request"
                          disabled={cancelLeave.isPending}
                          onClick={() => cancelLeave.mutate(lr.id)}
                        >
                          <X className="h-3.5 w-3.5" />
                        </VisualElement>
                      )}
                    </VisualElement>
                  </VisualElement>
                ))}
              </VisualElement>
            </VisualElement>
          )}

          {data.mySwaps.length > 0 && (
            <VisualElement as="section" visualId="routes--app-me-tsx-section-451-12" className="mb-5">
              <VisualElement as="div" visualId="routes--app-me-tsx-div-452-14" className="mb-2 flex items-center justify-between gap-2">
                <VisualElement as="h2" visualId="routes--app-me-tsx-h2-453-16" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">My swap requests</VisualElement>
                <VisualElement as="div" visualId="routes--app-me-tsx-div-454-16" className="flex rounded-full border border-border bg-card p-0.5">
                  {(
                    [
                      ['active', 'Active'],
                      ['all', `All (${data.mySwaps.length})`],
                    ] as const
                  ).map(([k, lbl]) => (
                    <VisualElement as="button" visualId="routes--app-me-tsx-button-461-20" visualInstance={k}
                      key={k}
                      type="button"
                      aria-pressed={swapFilter === k}
                      onClick={() => setSwapFilter(k)}
                      className={cn(
                        'rounded-full px-2.5 py-0.5 text-xs font-normal transition-colors active:opacity-70',
                        swapFilter === k
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {lbl}
                    </VisualElement>
                  ))}
                </VisualElement>
              </VisualElement>
              {visibleSwaps.length === 0 ? (
                <VisualElement as="div" visualId="routes--app-me-tsx-div-479-16" className="rounded-lg border border-border bg-card px-4 py-4 text-center text-xs text-muted-foreground">
                  No active swap requests. Switch to{' '}
                  <VisualElement as="button" visualId="routes--app-me-tsx-button-481-18"
                    type="button"
                    onClick={() => setSwapFilter('all')}
                    className="font-semibold text-primary hover:underline"
                  >
                    All
                  </VisualElement>{' '}
                  to view history.
                </VisualElement>
              ) : (
                <VisualElement as="div" visualId="routes--app-me-tsx-div-491-16" className="divide-y divide-border rounded-lg border border-border bg-card text-xs">
                  {visibleSwaps.map(sw => (
                    <VisualElement as="div" visualId="routes--app-me-tsx-div-493-20" visualInstance={sw.id} key={sw.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                      <VisualElement as="div" visualId="routes--app-me-tsx-div-494-22" className="min-w-0 flex-1">
                        <VisualElement as="div" visualId="routes--app-me-tsx-div-495-24" className="truncate font-semibold">{sw.summary}</VisualElement>
                        {sw.note && <VisualElement as="div" visualId="routes--app-me-tsx-div-496-36" className="truncate text-xs text-muted-foreground">{sw.note}</VisualElement>}
                      </VisualElement>
                      <VisualElement as="div" visualId="routes--app-me-tsx-div-498-22" className="flex shrink-0 items-center gap-2">
                        <VisualScope visualId="routes--app-me-tsx-Pill-499-24"><Pill
                          tone={
                            sw.status === 'Approved'
                              ? 'good'
                              : sw.status === 'Declined'
                                ? 'bad'
                                : sw.status === 'Cancelled'
                                  ? 'muted'
                                  : 'warn'
                          }
                        >
                          {sw.status}
                        </Pill></VisualScope>
                        {['Open', 'Awaiting Manager'].includes(sw.status) && (
                          <VisualElement as={Button} visualId="routes--app-me-tsx-Button-513-26"
                            aria-label="Cancel request"
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9 rounded-full text-muted-foreground hover:text-destructive"
                            title="Cancel request"
                            disabled={cancel.isPending}
                            onClick={() => cancel.mutate(sw.id)}
                          >
                            <X className="h-3.5 w-3.5" />
                          </VisualElement>
                        )}
                      </VisualElement>
                    </VisualElement>
                  ))}
                </VisualElement>
              )}
            </VisualElement>
          )}
        </>
      )}

      {view === 'month' && (
        <VisualElement as="div" visualId="routes--app-me-tsx-div-536-8" className="mb-5">
          <VisualElement as="div" visualId="routes--app-me-tsx-div-537-10" className="mb-2 flex items-end justify-between gap-2">
            <VisualElement as="div" visualId="routes--app-me-tsx-div-538-12" className="min-w-0">
              <VisualElement as="h2" visualId="routes--app-me-tsx-h2-539-14" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{weekHeading}</VisualElement>
              <VisualElement as="p" visualId="routes--app-me-tsx-p-540-14" className="mt-0.5 text-xs text-muted-foreground">
                {weekRange} · {weekHours}h paid · {weekRows.filter(r => r.worked).length} days worked
              </VisualElement>
            </VisualElement>
            <VisualElement as="div" visualId="routes--app-me-tsx-div-544-12" className="flex shrink-0 items-center gap-1">
              <VisualElement as={Button} visualId="routes--app-me-tsx-Button-545-14"
                variant="outline"
                size="icon"
                className="h-11 w-11 sm:h-9 sm:w-9"
                aria-label="Previous week"
                onClick={() => goWeek(-1)}
              >
                <ChevronLeft className="h-4 w-4" />
              </VisualElement>
              <VisualElement as={Button} visualId="routes--app-me-tsx-Button-554-14"
                variant="outline"
                size="icon"
                className="h-11 w-11 sm:h-9 sm:w-9"
                aria-label="Next week"
                onClick={() => goWeek(1)}
              >
                <ChevronRight className="h-4 w-4" />
              </VisualElement>
            </VisualElement>
          </VisualElement>

          <VisualElement as="div" visualId="routes--app-me-tsx-div-566-10" className="grid grid-cols-7 gap-0.5 sm:gap-1">
            {weekRows.map(r => (
              <VisualElement as="div" visualId="routes--app-me-tsx-div-568-14" visualInstance={r.d}
                key={r.d}
                className={cn(
                  'rounded-lg border px-1 py-1.5 text-center',
                  r.d === today ? 'border-primary bg-primary/5' : 'border-border bg-card',
                )}
              >
                <VisualElement as="div" visualId="routes--app-me-tsx-div-575-16" className="text-[10px] uppercase tracking-wide text-muted-foreground">{DOW[dow(r.d)].slice(0, 3)}</VisualElement>
                <VisualElement as="div" visualId="routes--app-me-tsx-div-576-16" className={cn('font-mono text-xs font-semibold tabular-nums', r.d === today && 'text-primary')}>
                  {Number(r.d.slice(8, 10))}
                </VisualElement>
                <VisualElement as="div" visualId="routes--app-me-tsx-div-579-16" className="mt-1 truncate text-[10px] leading-tight">
                  {r.c?.isWorkingShift ? r.c.startTime : (r.e?.code ?? '\u2014')}
                </VisualElement>
                <VisualElement as="div" visualId="routes--app-me-tsx-div-582-16" className="font-mono text-[10px] text-muted-foreground">{r.hours ? `${r.hours}h` : ''}</VisualElement>
              </VisualElement>
            ))}
          </VisualElement>

          <VisualElement as="div" visualId="routes--app-me-tsx-div-587-10" className="mb-2 mt-3 flex items-center justify-end gap-2">
            <Switch id="working-only" checked={workingOnly} onCheckedChange={setWorkingOnly} />
            <VisualElement as={Label} visualId="routes--app-me-tsx-Label-589-12" htmlFor="working-only" className="cursor-pointer text-xs font-normal text-muted-foreground">
              Working shifts only
            </VisualElement>
          </VisualElement>

          <VisualElement as="div" visualId="routes--app-me-tsx-div-594-10" className="divide-y divide-border rounded-lg border border-border bg-card text-xs">
            {weekList.length === 0 ? (
              <VisualElement as="div" visualId="routes--app-me-tsx-div-596-14" className="px-4 py-6 text-center text-muted-foreground">Nothing rostered this week.</VisualElement>
            ) : (
              weekList.map(r => (
                <VisualElement as="div" visualId="routes--app-me-tsx-div-599-16" visualInstance={r.d}
                  key={r.d}
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-2 px-4 py-2',
                    r.d === today && 'border-l-2 border-primary bg-primary/5 pl-[14px]',
                  )}
                >
                  <VisualElement as="div" visualId="routes--app-me-tsx-div-606-18" className="flex min-w-0 flex-1 items-center gap-2.5">
                    <VisualElement as="div" visualId="routes--app-me-tsx-div-607-20" className={cn('w-24 shrink-0 font-semibold', r.d === today && 'text-primary')}>
                      {shortDate(r.d)}
                    </VisualElement>
                    <VisualElement as="div" visualId="routes--app-me-tsx-div-610-20" className="min-w-0 flex-1">
                      {r.e?.code ? (
                        <VisualElement as="span" visualId="routes--app-me-tsx-span-612-24"
                          className="inline-block rounded-full px-2 py-0.5 font-mono text-xs text-neutral-800"
                          style={{ backgroundColor: r.c?.colorHex }}
                        >
                          {r.c?.isWorkingShift ? `${r.c.startTime} \u2013 ${r.c.endTime}` : r.e.code}
                        </VisualElement>
                      ) : (
                        <VisualElement as="span" visualId="routes--app-me-tsx-span-619-24" className="text-muted-foreground">Not rostered yet</VisualElement>
                      )}
                      {hol.get(r.d) && <VisualElement as="span" visualId="routes--app-me-tsx-span-621-39" className="ml-2 text-xs font-semibold text-warning">{hol.get(r.d)}</VisualElement>}
                      {!hol.get(r.d) && r.c?.kind === 'Holiday' && (
                        <VisualElement as="span" visualId="routes--app-me-tsx-span-623-24" className="ml-2 text-xs text-muted-foreground">PH lieu - day owed, taken</VisualElement>
                      )}
                    </VisualElement>
                  </VisualElement>
                  <VisualElement as="div" visualId="routes--app-me-tsx-div-627-18" className="flex shrink-0 items-center gap-2">
                    {isPendingOff(r.e?.code) && <VisualScope visualId="routes--app-me-tsx-Pill-628-48"><Pill tone="warn">Awaiting approval</Pill></VisualScope>}
                    {r.c?.isWorkingShift && (
                      <>
                        <VisualElement as="span" visualId="routes--app-me-tsx-span-631-24" className="hidden text-xs text-muted-foreground sm:inline">{r.c.label}</VisualElement>
                        <VisualElement as={Button} visualId="routes--app-me-tsx-Button-632-24"
                          size="sm"
                          variant="ghost"
                          className="h-11 rounded-full px-3 text-xs text-primary hover:bg-primary/10 hover:text-primary sm:h-9"
                          onClick={() => openSwapForDate(r.d)}
                        >
                          Swap
                        </VisualElement>
                      </>
                    )}
                  </VisualElement>
                </VisualElement>
              ))
            )}
          </VisualElement>
        </VisualElement>
      )}

      {view === 'reviews' && (
        <VisualElement as="div" visualId="routes--app-me-tsx-div-651-8" className="mb-5">
          <VisualScope visualId="routes--app-me-tsx-MyReviews-652-10"><MyReviews /></VisualScope>
        </VisualElement>
      )}

      {view === 'records' && (
        <VisualElement as="div" visualId="routes--app-me-tsx-div-657-8" className="mb-5">
          <VisualElement as="h2" visualId="routes--app-me-tsx-h2-658-10" className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {monthLabel(ym)} timesheet
          </VisualElement>
          <VisualElement as="div" visualId="routes--app-me-tsx-div-661-10" className="overflow-auto rounded-lg border border-border bg-card">
            <VisualElement as="table" visualId="routes--app-me-tsx-table-662-12" className="w-full text-xs">
              <VisualElement as="thead" visualId="routes--app-me-tsx-thead-663-14" className="text-[10px] uppercase tracking-wide text-muted-foreground">
                <VisualElement as="tr" visualId="routes--app-me-tsx-tr-664-16" className="border-b border-border">
                  <VisualElement as="th" visualId="routes--app-me-tsx-th-665-18" className="px-3 py-1.5 text-left font-semibold">Date</VisualElement>
                  <VisualElement as="th" visualId="routes--app-me-tsx-th-666-18" className="px-2 py-1.5 text-left font-semibold">Shift</VisualElement>
                  <VisualElement as="th" visualId="routes--app-me-tsx-th-667-18" className="px-2 py-1.5 text-right font-semibold">Hours</VisualElement>
                  <VisualElement as="th" visualId="routes--app-me-tsx-th-668-18" className="px-2 py-1.5 text-right font-semibold">Worked</VisualElement>
                </VisualElement>
              </VisualElement>
              <VisualElement as="tbody" visualId="routes--app-me-tsx-tbody-671-14">
                {monthRows.map(r => (
                  <VisualElement as="tr" visualId="routes--app-me-tsx-tr-673-18" visualInstance={r.d} key={r.d} className="border-b border-dashed border-border last:border-0">
                    <VisualElement as="td" visualId="routes--app-me-tsx-td-674-20" className="px-3 py-1 font-mono tabular-nums">{shortDate(r.d)}</VisualElement>
                    <VisualElement as="td" visualId="routes--app-me-tsx-td-675-20" className="px-2 py-1">
                      {r.c?.isWorkingShift ? `${r.c.startTime}–${r.c.endTime}` : (r.c?.label ?? '—')}
                    </VisualElement>
                    <VisualElement as="td" visualId="routes--app-me-tsx-td-678-20" className="px-2 py-1 text-right font-mono tabular-nums">{r.hours ?? ''}</VisualElement>
                    <VisualElement as="td" visualId="routes--app-me-tsx-td-679-20" className="px-2 py-1 text-right font-mono">{r.worked}</VisualElement>
                  </VisualElement>
                ))}
              </VisualElement>
            </VisualElement>
          </VisualElement>
          <VisualElement as="p" visualId="routes--app-me-tsx-p-685-10" className="mt-1 text-xs text-muted-foreground">
            {monthTotals.hours}h paid over {monthTotals.days} days worked this month - public holidays are included.
          </VisualElement>
        </VisualElement>
      )}

      {view === 'records' && data.sick.length === 0 && (
        <VisualElement as="p" visualId="routes--app-me-tsx-p-692-8" className="text-xs text-muted-foreground">No sickness recorded on your profile.</VisualElement>
      )}
      {view === 'records' && data.sick.length > 0 && (
        <>
          <VisualElement as="h2" visualId="routes--app-me-tsx-h2-696-10" className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">My sick records</VisualElement>
          <VisualElement as="div" visualId="routes--app-me-tsx-div-697-10" className="divide-y divide-border rounded-lg border border-border bg-card text-xs">
            {data.sick.map(s => (
              <VisualElement as="div" visualId="routes--app-me-tsx-div-699-14" visualInstance={s.id} key={s.id} className="flex items-center justify-between px-4 py-2">
                <VisualElement as="span" visualId="routes--app-me-tsx-span-700-16">
                  {shortDate(s.fromDate)} → {shortDate(s.toDate)}
                </VisualElement>
                <VisualScope visualId="routes--app-me-tsx-Pill-703-16"><Pill tone={s.status === 'Justified' ? 'good' : s.status === 'Unjustified' ? 'bad' : 'warn'}>
                  {s.status}
                </Pill></VisualScope>
              </VisualElement>
            ))}
          </VisualElement>
        </>
      )}

      {dialog === 'off' && <VisualScope visualId="routes--app-me-tsx-DayOffDialog-712-27"><DayOffDialog onClose={() => setDialog(null)} /></VisualScope>}
      {dialog === 'leave' && (
        <VisualScope visualId="routes--app-me-tsx-LeaveDialog-714-8"><LeaveDialog
          remainingLeave={data.leaveSummary.available}
          allowance={data.leaveSummary.allowance}
          nextAccrual={data.leaveSummary.nextAccrual}
          plan={data.leavePlan.map(p => ({ month: p.month, days: p.days }))}
          onClose={() => setDialog(null)}
        /></VisualScope>
      )}
      {dialog === 'sick' && <VisualScope visualId="routes--app-me-tsx-SickDialog-722-28"><SickDialog onClose={() => setDialog(null)} /></VisualScope>}
      {dialog === 'swap' && (
        <VisualScope visualId="routes--app-me-tsx-SwapDialog-724-8"><SwapDialog
          initialDate={swapInitialDate}
          canPostOpenShift={data.canPostSwaps}
          myEntries={data.entries}
          codes={data.codes}
          peers={data.peers}
          peerShifts={data.peerShifts}
          onClose={() => setDialog(null)}
        /></VisualScope>
      )}
    </VisualElement>
  );
}

function LeaveDialog({
  remainingLeave,
  allowance,
  nextAccrual,
  plan,
  onClose,
}: {
  remainingLeave: number;
  allowance: number;
  nextAccrual: string;
  plan: { month: string; days: number | null }[];
  onClose: () => void;
}) {
  // Annual leave opens on ONE day. It used to open on the statutory maximum (30 days, starting a week
  // out), one tap from submitting a month-long request by accident; the 1/3/5-day chips are the fast
  // path for a longer booking. Statutory types keep the length the law gives them: maternity 60,
  // parental 5 working days, bereavement 3 (5 for a spouse).
  const [fromDate, setFromDate] = useState(addDays(todayIso(), 7));
  const [toDate, setToDate] = useState(leaveEndDate('Annual Vacation', addDays(todayIso(), 7), 1));
  const setStart = (d: string) => {
    setFromDate(d);
    setToDate(leaveEndDate(leaveType, d, daysCount));
  };
  const [leaveType, setLeaveType] = useState<(typeof LEAVE_TYPES)[number]>('Annual Vacation');
  const [reason, setReason] = useState('');

  const daysCount = useMemo(() => {
    if (!fromDate || !toDate || toDate < fromDate) return 0;
    return Math.round((Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86_400_000) + 1;
  }, [fromDate, toDate]);

  const send = useRosterMutation(
    () => requestLeave({ data: { fromDate, toDate, leaveType, reason } }),
    'Leave request submitted for manager approval',
  );

  // Annual leave cannot exceed the balance on file: a request larger than the days available is one the
  // manager can only decline. Statutory types (maternity, parental, bereavement) are entitlements, not
  // drawn from the annual balance, so they are not capped by it.
  const overBalance = leaveType === 'Annual Vacation' && daysCount > remainingLeave;
  const valid = Boolean(fromDate && toDate && toDate >= fromDate && fromDate >= todayIso() && daysCount <= 90 && !overBalance);

  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()}>
      <ResponsiveDialogContent className="rounded-lg">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Request vacation or leave</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <VisualElement as="div" visualId="routes--app-me-tsx-div-780-8" className="space-y-3 text-xs">
          <VisualElement as="div" visualId="routes--app-me-tsx-div-781-10" className="space-y-1">
            <VisualElement as={Label} visualId="routes--app-me-tsx-Label-782-12" className="text-xs">Leave type</VisualElement>
            <Select
              value={leaveType}
              onValueChange={v => {
                const t = v as (typeof LEAVE_TYPES)[number];
                setLeaveType(t);
                setToDate(leaveEndDate(t, fromDate, defaultLeaveDays(t, daysCount)));
              }}
            >
              <SelectTrigger aria-label="Leave type" className="h-9 rounded-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LEAVE_TYPES.map(t => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </VisualElement>
          <VisualElement as="div" visualId="routes--app-me-tsx-div-803-10" className="grid grid-cols-2 gap-3">
            <VisualElement as="div" visualId="routes--app-me-tsx-div-804-12" className="space-y-1">
              <VisualElement as={Label} visualId="routes--app-me-tsx-Label-805-14" className="text-xs">From</VisualElement>
              <DatePicker value={new Date(`${fromDate}T00:00:00`)} onChange={d => d && setStart(format(d, 'yyyy-MM-dd'))} />
            </VisualElement>
            <VisualElement as="div" visualId="routes--app-me-tsx-div-808-12" className="space-y-1">
              <VisualElement as={Label} visualId="routes--app-me-tsx-Label-809-14" className="text-xs">To</VisualElement>
              <DatePicker value={new Date(`${toDate}T00:00:00`)} onChange={d => d && setToDate(format(d, 'yyyy-MM-dd'))} />
            </VisualElement>
          </VisualElement>
          {leaveType === 'Annual Vacation' && (
            <div className="flex items-center gap-1.5">
              {[1, 3, 5].map(n => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setToDate(leaveEndDate(leaveType, fromDate, n))}
                  aria-pressed={daysCount === n}
                  className="h-9 rounded-full border border-border px-3.5 text-xs text-muted-foreground hover:bg-muted aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                >
                  {n} day{n === 1 ? '' : 's'}
                </button>
              ))}
            </div>
          )}
          {overBalance && (
            <p role="alert" className="text-xs text-danger">
              That is {daysCount - remainingLeave} day{daysCount - remainingLeave === 1 ? '' : 's'} more than the{' '}
              {remainingLeave.toFixed(1)} days you have available. Shorten the dates or pick fewer days.
            </p>
          )}
          {LEAVE_LAW_NOTES[leaveType] && <VisualElement as="p" visualId="routes--app-me-tsx-p-813-41" className="text-xs text-muted-foreground">{LEAVE_LAW_NOTES[leaveType]}</VisualElement>}
          {daysCount > 0 && (
            <VisualElement as="div" visualId="routes--app-me-tsx-div-815-12" className="flex items-center justify-between rounded-lg bg-muted px-3 py-1.5 text-xs">
              <VisualElement as="span" visualId="routes--app-me-tsx-span-816-14">
                Duration: <VisualElement as="strong" visualId="routes--app-me-tsx-strong-817-26" className="font-mono">{daysCount}</VisualElement> day{daysCount === 1 ? '' : 's'}
              </VisualElement>
              {leaveType === 'Annual Vacation' && (
                <VisualElement as="span" visualId="routes--app-me-tsx-span-820-16" className={cn(daysCount > remainingLeave && 'font-semibold text-danger')}>
                  Available: <VisualElement as="strong" visualId="routes--app-me-tsx-strong-821-29" className="font-mono">{remainingLeave.toFixed(1)}d</VisualElement>
                  <VisualElement as="span" visualId="routes--app-me-tsx-span-822-18" className="opacity-70">
                    {' '}
                    of {allowance}/yr{nextAccrual ? ` · next credit ${shortDate(nextAccrual)}` : ''}
                  </VisualElement>
                </VisualElement>
              )}
              {leaveType === 'Annual Vacation' && (
                <VisualElement as="span" visualId="routes--app-me-tsx-span-829-16" className="text-xs text-muted-foreground">
                  {plan.length === 0
                    ? 'No leave months are open to you yet - ask your manager to assign one in Leave Plan.'
                    : `You may book: ${plan
                        .slice(0, 6)
                        .map(x => `${monthLabel(x.month).split(' ')[0]}${x.days == null ? '' : ` (${x.days}d)`}`)
                        .join(', ')}`}
                </VisualElement>
              )}
            </VisualElement>
          )}
          <VisualElement as="div" visualId="routes--app-me-tsx-div-840-10" className="space-y-1">
            <VisualElement as={Label} visualId="routes--app-me-tsx-Label-841-12" className="text-xs">Reason / notes (optional)</VisualElement>
            <VisualElement as={Input} type="text" autoComplete="off" aria-label="Reason / notes (optional)" visualId="routes--app-me-tsx-Input-842-12"
              value={reason}
              maxLength={300}
              placeholder="e.g. Family trip, planned holiday"
              onChange={e => setReason(e.target.value)}
            />
          </VisualElement>
        </VisualElement>
        <ResponsiveDialogFooter>
          <VisualElement as={Button} visualId="routes--app-me-tsx-Button-851-10" variant="outline" className="h-9 rounded-full px-4 text-xs font-normal" onClick={onClose}>
            Cancel
          </VisualElement>
          <VisualElement as={Button} visualId="routes--app-me-tsx-Button-854-10"
            className="h-9 rounded-full px-4 text-xs font-normal"
            disabled={!valid || send.isPending}
            title={!valid ? 'Complete the required fields first' : undefined}
            onClick={() => send.mutate(undefined, { onSuccess: onClose })}
          >
            {send.isPending ? 'Submitting…' : 'Submit request'}
          </VisualElement>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function SwapDialog({
  initialDate,
  myEntries,
  codes,
  peers,
  peerShifts,
  canPostOpenShift,
  onClose,
}: {
  initialDate?: string;
  myEntries: Entry[];
  codes: ShiftCode[];
  peers: { id: string; name: string; department: string; role: string }[];
  peerShifts: Entry[];
  /** False while management has the Open Shift board closed; direct swaps stay available. */
  canPostOpenShift: boolean;
  onClose: () => void;
}) {
  const today = todayIso();
  const codeMap = new Map(codes.map(c => [c.code, c]));
  const myUpcomingShifts = myEntries
    .filter(e => e.date >= today && codeMap.get(e.code)?.isWorkingShift)
    .sort((a, b) => a.date.localeCompare(b.date));

  const [type, setType] = useState<'Open Shift' | 'Direct Swap'>(canPostOpenShift ? 'Open Shift' : 'Direct Swap');
  const [requesterDate, setRequesterDate] = useState(
    initialDate && myUpcomingShifts.some(s => s.date === initialDate) ? initialDate : (myUpcomingShifts[0]?.date ?? ''),
  );
  const [targetStaffId, setTargetStaffId] = useState(peers[0]?.id ?? '');
  const swappableKind = (code: string) => {
    const c = codeMap.get(code);
    const kind = c?.kind || (c?.isWorkingShift ? 'Working' : 'Off');
    return kind === 'Working' || kind === 'Off' || kind === 'Holiday';
  };
  const teammateShifts = peerShifts
    .filter(e => e.staffId === targetStaffId && e.date >= today && swappableKind(e.code))
    .sort((a, b) => a.date.localeCompare(b.date));
  const [targetDate, setTargetDate] = useState(teammateShifts[0]?.date ?? '');
  const targetCode = teammateShifts.find(e => e.date === targetDate)?.code ?? '';
  const targetKind = targetCode ? codeMap.get(targetCode)?.kind || 'Off' : '';
  const [note, setNote] = useState('');

  const handlePeerChange = (id: string) => {
    setTargetStaffId(id);
    const firstShift = peerShifts
      .filter(e => e.staffId === id && e.date >= today && swappableKind(e.code))
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    setTargetDate(firstShift?.date ?? '');
  };

  const send = useRosterMutation(
    () =>
      postShiftSwap({
        data: {
          type,
          requesterDate,
          ...(type === 'Direct Swap' ? { targetStaffId, targetDate } : {}),
          note,
        },
      }),
    type === 'Open Shift' ? 'Posted to Open Shift board' : 'Direct swap sent for manager approval',
  );

  const valid =
    Boolean(requesterDate) &&
    (type === 'Open Shift' ||
      (Boolean(targetStaffId) &&
        Boolean(targetDate) &&
        !(
          requesterDate === targetDate &&
          myEntries.find(e => e.date === requesterDate)?.code === teammateShifts.find(s => s.date === targetDate)?.code
        )));

  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()}>
      <ResponsiveDialogContent className="rounded-lg">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Offer or swap a shift</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        {myUpcomingShifts.length === 0 ? (
          <VisualElement as="p" visualId="routes--app-me-tsx-p-948-10" className="text-xs text-muted-foreground">You don't have any upcoming working shifts rostered yet.</VisualElement>
        ) : (
          <VisualElement as="div" visualId="routes--app-me-tsx-div-950-10" className="space-y-3 text-xs">
            <VisualElement as="div" visualId="routes--app-me-tsx-div-951-12" className="grid grid-cols-2 gap-2">
              <VisualElement as={Button} visualId="routes--app-me-tsx-Button-952-14"
                type="button"
                className="h-9 rounded-full text-xs"
                variant={type === 'Open Shift' ? 'default' : 'outline'}
                disabled={!canPostOpenShift}
                title={!canPostOpenShift ? 'The Open Shift board is closed until management approves' : undefined}
                onClick={() => setType('Open Shift')}
              >
                Post as Open Shift
              </VisualElement>
              <VisualElement as={Button} visualId="routes--app-me-tsx-Button-962-14"
                type="button"
                className="h-9 rounded-full text-xs"
                variant={type === 'Direct Swap' ? 'default' : 'outline'}
                onClick={() => setType('Direct Swap')}
              >
                1-to-1 Direct Swap
              </VisualElement>
            </VisualElement>
            {!canPostOpenShift && (
              <VisualElement as="p" visualId="routes--app-me-tsx-p-972-14" className="text-xs text-muted-foreground">
                Posting to the Open Shift board is paused until management approves - a 1-to-1 swap with a colleague still
                works.
              </VisualElement>
            )}

            <VisualElement as="div" visualId="routes--app-me-tsx-div-978-12" className="space-y-1">
              <VisualElement as={Label} visualId="routes--app-me-tsx-Label-979-14" className="text-xs">Your shift to give up</VisualElement>
              <Select value={requesterDate} onValueChange={setRequesterDate}>
                <SelectTrigger className="h-9 rounded-full text-xs" aria-label="Choose your shift…">
                  <SelectValue placeholder="Choose your shift…" />
                </SelectTrigger>
                <SelectContent>
                  {myUpcomingShifts.map(s => {
                    const sc = codeMap.get(s.code);
                    return (
                      <SelectItem key={s.date} value={s.date}>
                        {shortDate(s.date)} · {sc ? `${sc.startTime}–${sc.endTime} (${s.code})` : s.code}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </VisualElement>

            {type === 'Direct Swap' && (
              <>
                <VisualElement as="div" visualId="routes--app-me-tsx-div-999-16" className="space-y-1">
                  <VisualElement as={Label} visualId="routes--app-me-tsx-Label-1000-18" className="text-xs">Swap with teammate</VisualElement>
                  <Select value={targetStaffId} onValueChange={handlePeerChange}>
                    <SelectTrigger className="h-9 rounded-full text-xs" aria-label="Choose teammate…">
                      <SelectValue placeholder="Choose teammate…" />
                    </SelectTrigger>
                    <SelectContent>
                      {peers.map(p => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name} ({p.department})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </VisualElement>

                <VisualElement as="div" visualId="routes--app-me-tsx-div-1015-16" className="space-y-1">
                  <VisualElement as={Label} visualId="routes--app-me-tsx-Label-1016-18" className="text-xs">Teammate's shift you will take</VisualElement>
                  {teammateShifts.length === 0 ? (
                    <VisualElement as="p" visualId="routes--app-me-tsx-p-1018-20" className="text-xs text-muted-foreground">
                      No upcoming shifts or days off rostered for this teammate.
                    </VisualElement>
                  ) : (
                    <>
                      <Select value={targetDate} onValueChange={setTargetDate}>
                        <SelectTrigger className="h-9 rounded-full text-xs" aria-label="Choose their day…">
                          <SelectValue placeholder="Choose their day…" />
                        </SelectTrigger>
                        <SelectContent>
                          {teammateShifts.map(s => {
                            const sc = codeMap.get(s.code);
                            return (
                              <SelectItem key={s.date} value={s.date}>
                                {shortDate(s.date)} ·{' '}
                                {sc?.isWorkingShift && sc.startTime
                                  ? `${sc.startTime}–${sc.endTime}`
                                  : (sc?.label ?? s.code)}{' '}
                                (${s.code})
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                      {targetKind === 'Off' && (
                        <VisualElement as="p" visualId="routes--app-me-tsx-p-1043-24" className="text-xs text-muted-foreground">
                          Their day off: they work your shift and you take the rest day.
                        </VisualElement>
                      )}
                      {targetKind === 'Holiday' && (
                        <VisualElement as="p" visualId="routes--app-me-tsx-p-1048-24" className="text-xs text-muted-foreground">
                          A public holiday: they work your shift and the paid holiday moves to you.
                        </VisualElement>
                      )}
                    </>
                  )}
                </VisualElement>
              </>
            )}

            <VisualElement as="div" visualId="routes--app-me-tsx-div-1058-12" className="space-y-1">
              <VisualElement as={Label} visualId="routes--app-me-tsx-Label-1059-14" className="text-xs">Note (optional)</VisualElement>
              <VisualElement as={Input} type="text" autoComplete="off" aria-label="Note (optional)" visualId="routes--app-me-tsx-Input-1060-14"
                value={note}
                maxLength={200}
                placeholder="e.g. Family commitment, can cover next week"
                onChange={e => setNote(e.target.value)}
              />
            </VisualElement>
          </VisualElement>
        )}
        <ResponsiveDialogFooter>
          <VisualElement as={Button} visualId="routes--app-me-tsx-Button-1070-10" variant="outline" className="h-9 rounded-full px-4 text-xs font-normal" onClick={onClose}>
            Cancel
          </VisualElement>
          {myUpcomingShifts.length > 0 && (
            <VisualElement as={Button} visualId="routes--app-me-tsx-Button-1074-12"
              className="h-9 rounded-full px-4 text-xs font-normal"
              disabled={!valid || send.isPending}
              title={!valid ? 'Complete the required fields first' : undefined}
              onClick={() => send.mutate(undefined, { onSuccess: onClose })}
            >
              {send.isPending ? 'Submitting…' : type === 'Open Shift' ? 'Post Open Shift' : 'Request Swap'}
            </VisualElement>
          )}
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function DayOffDialog({ onClose }: { onClose: () => void }) {
  const [date, setDate] = useState(addDays(todayIso(), 7));
  const [reason, setReason] = useState('');
  const send = useRosterMutation(() => requestDayOff({ data: { date, reason } }), 'Request sent to your manager');
  const valid = date >= todayIso();
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()}>
      <ResponsiveDialogContent className="rounded-lg">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Request a day off</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <VisualElement as="div" visualId="routes--app-me-tsx-div-1100-8" className="space-y-3 text-xs">
          <VisualElement as="div" visualId="routes--app-me-tsx-div-1101-10" className="space-y-1">
            <VisualElement as={Label} visualId="routes--app-me-tsx-Label-1102-12" className="text-xs">Date</VisualElement>
            <DatePicker value={new Date(`${date}T00:00:00`)} onChange={d => d && setDate(format(d, 'yyyy-MM-dd'))} />
          </VisualElement>
          {!valid && <VisualElement as="p" role="alert" visualId="routes--app-me-tsx-p-1105-21" className="text-xs text-destructive">Pick today or a future date.</VisualElement>}
          <VisualElement as="div" visualId="routes--app-me-tsx-div-1106-10" className="space-y-1">
            <VisualElement as={Label} visualId="routes--app-me-tsx-Label-1107-12" className="text-xs">Reason (optional)</VisualElement>
            <VisualElement as={Input} type="text" autoComplete="off" aria-label="Reason (optional)" visualId="routes--app-me-tsx-Input-1108-12" value={reason} maxLength={200} onChange={e => setReason(e.target.value)} />
          </VisualElement>
        </VisualElement>
        <ResponsiveDialogFooter>
          <VisualElement as={Button} visualId="routes--app-me-tsx-Button-1112-10" variant="outline" className="h-9 rounded-full px-4 text-xs font-normal" onClick={onClose}>
            Cancel
          </VisualElement>
          <VisualElement as={Button} visualId="routes--app-me-tsx-Button-1115-10"
            className="h-9 rounded-full px-4 text-xs font-normal"
            disabled={!valid || send.isPending}
            title={!valid ? 'Complete the required fields first' : undefined}
            onClick={() => send.mutate(undefined, { onSuccess: onClose })}
          >
            Send request
          </VisualElement>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function SickDialog({ onClose }: { onClose: () => void }) {
  const [from, setFrom] = useState(todayIso());
  const [to, setTo] = useState(todayIso());
  const [note, setNote] = useState('');
  const [file, setFile] = useState<{ url: string; filename: string } | null>(null);
  const { upload, isUploading } = useUpload();
  const send = useRosterMutation(
    () => submitSickCertificate({ data: { fromDate: from, toDate: to, note, url: file!.url, filename: file!.filename } }),
    'Certificate submitted',
  );
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const { url } = await upload(f);
      setFile({ url, filename: f.name });
    } catch {
      toast.error('Upload failed, please try again.');
    }
  };
  const tooLong = addDays(from, 60) < to;
  const valid = file && to >= from && !tooLong;
  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()}>
      <ResponsiveDialogContent className="rounded-lg">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Submit a sick certificate</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <VisualElement as="div" visualId="routes--app-me-tsx-div-1157-8" className="space-y-3 text-xs">
          <VisualElement as="div" visualId="routes--app-me-tsx-div-1158-10" className="grid grid-cols-2 gap-3">
            <VisualElement as="div" visualId="routes--app-me-tsx-div-1159-12" className="space-y-1">
              <VisualElement as={Label} visualId="routes--app-me-tsx-Label-1160-14" className="text-xs">From</VisualElement>
              <DatePicker value={new Date(`${from}T00:00:00`)} onChange={d => d && setFrom(format(d, 'yyyy-MM-dd'))} />
            </VisualElement>
            <VisualElement as="div" visualId="routes--app-me-tsx-div-1163-12" className="space-y-1">
              <VisualElement as={Label} visualId="routes--app-me-tsx-Label-1164-14" className="text-xs">To</VisualElement>
              <DatePicker value={new Date(`${to}T00:00:00`)} onChange={d => d && setTo(format(d, 'yyyy-MM-dd'))} />
            </VisualElement>
          </VisualElement>
          {tooLong && <VisualElement as="p" role="alert" visualId="routes--app-me-tsx-p-1168-22" className="text-xs text-destructive">Submit at most 60 days at once.</VisualElement>}
          {to < from && <VisualElement as="p" role="alert" visualId="routes--app-me-tsx-p-1169-24" className="text-xs text-destructive">The To date must be on or after From.</VisualElement>}
          <VisualElement as="label" visualId="routes--app-me-tsx-label-1170-10" className="flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed border-border p-4 text-xs text-muted-foreground hover:border-primary">
            <FileUp className="h-4 w-4" />
            {isUploading ? (
              'Uploading…'
            ) : file ? (
              <VisualElement as="span" visualId="routes--app-me-tsx-span-1175-14" className="font-semibold text-foreground">{file.filename}</VisualElement>
            ) : (
              'Attach certificate (photo or PDF)'
            )}
            <VisualElement as="input" visualId="routes--app-me-tsx-input-1179-12"
              type="file"
              accept="image/*,application/pdf"
              className="hidden"
              onChange={onFile}
              disabled={isUploading}
            />
          </VisualElement>
          <VisualElement as="div" visualId="routes--app-me-tsx-div-1187-10" className="space-y-1">
            <VisualElement as={Label} visualId="routes--app-me-tsx-Label-1188-12" className="text-xs">Note (optional - no medical details)</VisualElement>
            <VisualElement as={Input} type="text" autoComplete="off" aria-label="Note (optional - no medical details)" visualId="routes--app-me-tsx-Input-1189-12" value={note} maxLength={300} onChange={e => setNote(e.target.value)} />
          </VisualElement>
        </VisualElement>
        <ResponsiveDialogFooter>
          <VisualElement as={Button} visualId="routes--app-me-tsx-Button-1193-10" variant="outline" className="h-9 rounded-full px-4 text-xs font-normal" onClick={onClose}>
            Cancel
          </VisualElement>
          <VisualElement as={Button} visualId="routes--app-me-tsx-Button-1196-10"
            className="h-9 rounded-full px-4 text-xs font-normal"
            disabled={!valid || send.isPending || isUploading}
            title={!valid ? 'Complete the required fields first' : isUploading ? 'Uploading the certificate…' : undefined}
            onClick={() => send.mutate(undefined, { onSuccess: onClose })}
          >
            Submit
          </VisualElement>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
