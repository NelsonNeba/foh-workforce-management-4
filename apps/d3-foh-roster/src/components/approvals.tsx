import { VisualElement, VisualScope } from './visual-content';
import { useMemo, useState } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeftRight, CalendarOff, Check, ChevronDown, Inbox, Palmtree, X } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@project/components/ui/alert-dialog';
import { cn } from '@project/components/lib/utils';
import { isPendingOff, Rota, shortDate } from '../lib/rota';
import { useRosterMutation } from '../lib/queries';
import {
  decideLeaveRequest,
  decideShiftSwap,
  getPendingSwapsForManager,
  previewLeaveApproval,
} from '../lib/roster.functions';

const pendingSwapsQuery = queryOptions({
  queryKey: ['swaps', 'pending'],
  queryFn: () => getPendingSwapsForManager(),
  // Eight database calls (281-1204 ms live). The approvals panel does not need this on every focus.
  staleTime: 60_000,
  refetchOnWindowFocus: false,
});

/**
 * Approve with the cost shown: the dialog lists every working shift the approval would replace,
 * fetched when it opens, so a two-week vacation cannot quietly erase a built rota.
 */
function ApproveLeaveButton({ leaveId, pending, onApprove }: { leaveId: string; pending: boolean; onApprove: () => void }) {
  const [open, setOpen] = useState(false);
  const { data, isFetching } = useQuery({
    queryKey: ['leave-overwrite', leaveId],
    queryFn: () => previewLeaveApproval({ data: { leaveId } }),
    enabled: open,
    staleTime: 0,
  });
  const list = data?.overwritten ?? [];
  const overlaps = data?.overlaps ?? [];
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <VisualElement as={Button} visualId="components-approvals-tsx-Button-52-8"
          size="sm"
          className="h-11 sm:h-9 rounded-full px-3 text-[0.857em] font-normal"
          disabled={pending}
          title={pending ? 'Saving decision…' : 'Approve this leave request'}
        >
          <Check className="mr-1 h-3 w-3" /> Approve
        </VisualElement>
      </AlertDialogTrigger>
      <AlertDialogContent className="rounded-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>Approve this leave?</AlertDialogTitle>
          <AlertDialogDescription>
            {isFetching
              ? 'Checking what this replaces…'
              : list.length === 0
                ? 'No working shifts fall inside these dates - the rota is untouched.'
                : `This replaces ${list.length} working shift${list.length === 1 ? '' : 's'}: ${list
                    .map(x => `${shortDate(x.date)} ${x.code}`)
                    .join(' · ')}.`}
          </AlertDialogDescription>
          {overlaps.length > 0 && (
            <VisualElement as="p" visualId="components-approvals-tsx-p-74-12" className="text-[0.857em] text-warning">
              Also off in this group:{' '}
              {overlaps
                .map(o => `${o.name} (${shortDate(o.from)} – ${shortDate(o.to)}, ${o.status.toLowerCase()})`)
                .join(' · ')}
            </VisualElement>
          )}
          {data && data.phDays > 0 && (
            <VisualElement as="p" visualId="components-approvals-tsx-p-82-12" className="text-[0.857em] text-muted-foreground">
              {data.charged}d charged - {data.phDays} public holiday{data.phDays === 1 ? '' : 's'} fall inside these dates.
            </VisualElement>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-11 rounded-full sm:h-9">Back</AlertDialogCancel>
          <AlertDialogAction className="h-11 rounded-full sm:h-9" onClick={onApprove}>
            Approve and overwrite
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function UnifiedApprovals({
  rota,
  days,
  onDecideOff,
  defaultOpen = true,
  showEmpty = false,
}: {
  rota: Rota;
  days: string[];
  onDecideOff: (s: string, d: string, c: string) => void;
  defaultOpen?: boolean;
  showEmpty?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultOpen);
  const [kindFilter, setKindFilter] = useState<'all' | 'off' | 'swap' | 'leave'>('all');
  const { data: swaps = [] } = useQuery(pendingSwapsQuery);
  const decideSwap = useRosterMutation(
    (vars: { swapId: string; decision: 'Approved' | 'Declined' }) => decideShiftSwap({ data: vars }),
    'Shift swap updated',
  );
  const decideLeave = useRosterMutation(
    (vars: { leaveId: string; decision: 'Approved' | 'Declined' }) => decideLeaveRequest({ data: vars }),
    'Leave request updated',
    res => {
      if (res?.overwritten?.length) {
        toast.warning(
          `Approved - ${res.overwritten.length} rostered shift${res.overwritten.length === 1 ? '' : 's'} replaced (${res.overwritten.join(', ')})`,
        );
      }
      // The same rules the grid reports, checked again after an approval.
      const w = (res as { warnings?: { length: number } })?.warnings;
      if (w && w.length > 0) {
        toast.warning(`${w.length} rule warning${w.length === 1 ? '' : 's'} after this approval - check the schedule`);
      }
    },
  );

  const pendingLeaves = useMemo(
    () => rota.data.leaveRequests.filter(l => l.status === 'Pending'),
    [rota.data.leaveRequests],
  );
  const staffById = useMemo(() => new Map(rota.staff.map(s => [s.id, s])), [rota.staff]);

  const dayOffs = useMemo(() => {
    const notes = new Map(rota.data.entries.map(e => [`${e.staffId}|${e.date}`, e.note]));
    return rota.staff.flatMap(s =>
      days
        .filter(d => isPendingOff(rota.get(s.id, d)))
        .map(d => {
          const rawNote = notes.get(`${s.id}|${d}`) ?? '';
          const priorMatch = rawNote.match(/\[Prior:\s*([^\]]+)\]/);
          const priorCode = priorMatch ? priorMatch[1].trim() : '';
          const cleanNote = rawNote.replace(/\[Prior:[^\]]*\]/g, '').trim();
          return { staff: s, date: d, priorCode, cleanNote };
        }),
    );
  }, [rota, days]);

  const totalCount = swaps.length + dayOffs.length + pendingLeaves.length;
  // On the Day Board the row stays visible at zero, so a manager learns the inbox exists before
  // the first request arrives. On the schedule it disappears, where an empty row would be noise.
  if (totalCount === 0) {
    if (!showEmpty) return null;
    return (
      <VisualElement as="div" visualId="components-approvals-tsx-div-162-6" className="mb-[var(--global-section-gap,16px)] flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-[0.857em] text-muted-foreground">
        <Inbox className="h-3.5 w-3.5" />
        <VisualElement as="span" visualId="components-approvals-tsx-span-164-8">No requests waiting</VisualElement>
      </VisualElement>
    );
  }

  const showSwaps = kindFilter === 'all' || kindFilter === 'swap';
  const showOffs = kindFilter === 'all' || kindFilter === 'off';
  const showLeaves = kindFilter === 'all' || kindFilter === 'leave';

  return (
    <VisualElement as="div" visualId="components-approvals-tsx-div-174-4" className="mb-[var(--global-section-gap,16px)] rounded-lg border border-border bg-card p-3">
      <VisualElement as="div" visualId="components-approvals-tsx-div-175-6" className="flex flex-wrap items-center justify-between gap-2">
        <VisualElement as="button" visualId="components-approvals-tsx-button-176-8"
          type="button"
          onClick={() => setExpanded(e => !e)}
          aria-expanded={expanded}
          className="flex min-h-11 items-center gap-1.5 rounded-md text-[0.857em] font-semibold uppercase tracking-wider text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9"
        >
          <Inbox className="h-3.5 w-3.5 text-primary" />
          <VisualElement as="span" visualId="components-approvals-tsx-span-182-10">Requests awaiting approval ({totalCount})</VisualElement>
          <ChevronDown aria-hidden="true" className={cn('h-3.5 w-3.5 shrink-0 text-primary transition-transform', !expanded && '-rotate-90')} />
        </VisualElement>

        {expanded && (
          <VisualElement as="div" visualId="components-approvals-tsx-div-187-10" role="group" aria-label="Request type" className="no-scrollbar flex max-w-full flex-nowrap items-center gap-0.5 overflow-x-auto rounded-full border border-border bg-background p-0.5">
            {(
              [
                ['all', `All (${totalCount})`],
                ['leave', `Leave (${pendingLeaves.length})`],
                ['off', `Day off (${dayOffs.length})`],
                ['swap', `Swaps (${swaps.length})`],
              ] as const
            ).map(([k, lbl]) => (
              <VisualElement as="button" visualId="components-approvals-tsx-button-196-14" visualInstance={k}
                key={k}
                type="button"
                aria-pressed={kindFilter === k}
                onClick={() => setKindFilter(k)}
                className={cn(
                  'inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-[0.857em] font-normal transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:opacity-70 sm:h-7 sm:px-2.5',
                  kindFilter === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {lbl}
              </VisualElement>
            ))}
          </VisualElement>
        )}
      </VisualElement>

      {expanded && (
        <VisualElement as="div" visualId="components-approvals-tsx-div-214-8" className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {showLeaves &&
            pendingLeaves.map(lr => {
              const st = staffById.get(lr.staffId);
              return (
                <VisualElement as="div" visualId="components-approvals-tsx-div-219-16" visualInstance={lr.id}
                  key={lr.id}
                  className="flex flex-col justify-between gap-1.5 rounded-lg border border-border bg-background/60 p-2.5 text-[0.857em]"
                >
                  <VisualElement as="div" visualId="components-approvals-tsx-div-223-18">
                    <VisualElement as="div" visualId="components-approvals-tsx-div-224-20" className="flex items-center justify-between gap-2">
                      <VisualElement as="span" visualId="components-approvals-tsx-span-225-22" className="inline-flex items-center gap-1 rounded-full bg-success-subtle px-2 py-0.5 text-[0.857em] font-semibold uppercase tracking-wide text-success">
                        <Palmtree className="h-3 w-3" /> {lr.leaveType}
                      </VisualElement>
                      <VisualElement as="span" visualId="components-approvals-tsx-span-228-22" className="text-[0.857em] text-muted-foreground">{st?.department ?? ''}</VisualElement>
                    </VisualElement>
                    <VisualElement as="div" visualId="components-approvals-tsx-div-230-20" className="mt-1.5 font-semibold text-foreground">
                      {st?.name ?? 'Staff'} · {lr.totalDays}d ({shortDate(lr.fromDate)} → {shortDate(lr.toDate)})
                    </VisualElement>
                    {lr.reason && <VisualElement as="div" visualId="components-approvals-tsx-div-233-34" className="mt-0.5 truncate italic text-muted-foreground">"{lr.reason}"</VisualElement>}
                  </VisualElement>
                  <VisualElement as="div" visualId="components-approvals-tsx-div-235-18" className="flex items-center justify-end gap-1.5 border-t border-border pt-1.5">
                    <VisualElement as={Button} visualId="components-approvals-tsx-Button-236-20"
                      size="sm"
                      variant="outline"
                      className="h-11 sm:h-9 rounded-full border-destructive px-2.5 text-[0.857em] font-normal text-destructive hover:bg-destructive/5"
                      disabled={decideLeave.isPending}
                      title={decideLeave.isPending ? 'Saving decision…' : 'Decline this leave request'}
                      onClick={() => decideLeave.mutate({ leaveId: lr.id, decision: 'Declined' })}
                    >
                      <X className="mr-1 h-3 w-3" /> Decline
                    </VisualElement>
                    <VisualScope visualId="components-approvals-tsx-ApproveLeaveButton-246-20"><ApproveLeaveButton
                      leaveId={lr.id}
                      pending={decideLeave.isPending}
                      onApprove={() => decideLeave.mutate({ leaveId: lr.id, decision: 'Approved' })}
                    /></VisualScope>
                  </VisualElement>
                </VisualElement>
              );
            })}

          {showSwaps &&
            swaps.map(sw => (
              <VisualElement as="div" visualId="components-approvals-tsx-div-258-14" visualInstance={sw.id}
                key={sw.id}
                className="flex flex-col justify-between gap-1.5 rounded-lg border border-border bg-background/60 p-2.5 text-[0.857em]"
              >
                <VisualElement as="div" visualId="components-approvals-tsx-div-262-16">
                  <VisualElement as="div" visualId="components-approvals-tsx-div-263-18" className="flex items-center justify-between gap-2">
                    <VisualElement as="span" visualId="components-approvals-tsx-span-264-20" className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[0.857em] font-semibold uppercase tracking-wide text-primary">
                      <ArrowLeftRight className="h-3 w-3" /> {sw.type}
                    </VisualElement>
                    <VisualElement as="span" visualId="components-approvals-tsx-span-267-20" className="text-[0.857em] text-muted-foreground">{sw.requesterDept}</VisualElement>
                  </VisualElement>
                  <VisualElement as="div" visualId="components-approvals-tsx-div-269-18" className="mt-1.5 font-semibold text-foreground">{sw.summary}</VisualElement>
                  {sw.note && <VisualElement as="div" visualId="components-approvals-tsx-div-270-30" className="mt-0.5 italic text-muted-foreground">"{sw.note}"</VisualElement>}
                  {sw.issues.length > 0 && (
                    <VisualElement as="div" visualId="components-approvals-tsx-div-272-20" className="mt-1 rounded-lg bg-danger-subtle px-2 py-0.5 text-[0.857em] font-semibold text-destructive">
                      Rule warning: {sw.issues.join(' · ')}
                    </VisualElement>
                  )}
                </VisualElement>
                <VisualElement as="div" visualId="components-approvals-tsx-div-277-16" className="flex items-center justify-end gap-1.5 border-t border-border pt-1.5">
                  <VisualElement as={Button} visualId="components-approvals-tsx-Button-278-18"
                    size="sm"
                    variant="outline"
                    className="h-11 sm:h-9 rounded-full border-destructive px-2.5 text-[0.857em] font-normal text-destructive hover:bg-destructive/5"
                    disabled={decideSwap.isPending}
                    title={decideSwap.isPending ? 'Saving decision…' : 'Decline this swap'}
                    onClick={() => decideSwap.mutate({ swapId: sw.id, decision: 'Declined' })}
                  >
                    <X className="mr-1 h-3 w-3" /> Decline
                  </VisualElement>
                  <VisualElement as={Button} visualId="components-approvals-tsx-Button-288-18"
                    size="sm"
                    className="h-11 sm:h-9 rounded-full px-3 text-[0.857em] font-normal"
                    disabled={decideSwap.isPending}
                    title={decideSwap.isPending ? 'Saving decision…' : 'Approve this swap'}
                    onClick={() => decideSwap.mutate({ swapId: sw.id, decision: 'Approved' })}
                  >
                    <Check className="mr-1 h-3 w-3" /> Approve
                  </VisualElement>
                </VisualElement>
              </VisualElement>
            ))}

          {showOffs &&
            dayOffs.map(({ staff: s, date: d, priorCode, cleanNote }) => (
              <VisualElement as="div" visualId="components-approvals-tsx-div-303-14" visualInstance={`${s.id}|${d}`}
                key={`${s.id}|${d}`}
                className="flex flex-col justify-between gap-1.5 rounded-lg border border-border bg-background/60 p-2.5 text-[0.857em]"
              >
                <VisualElement as="div" visualId="components-approvals-tsx-div-307-16">
                  <VisualElement as="div" visualId="components-approvals-tsx-div-308-18" className="flex items-center justify-between gap-2">
                    <VisualElement as="span" visualId="components-approvals-tsx-span-309-20" className="inline-flex items-center gap-1 rounded-full bg-warning-subtle px-2 py-0.5 text-[0.857em] font-semibold uppercase tracking-wide text-warning">
                      <CalendarOff className="h-3 w-3" /> Day Off
                    </VisualElement>
                    <VisualElement as="span" visualId="components-approvals-tsx-span-312-20" className="text-[0.857em] text-muted-foreground">{s.department}</VisualElement>
                  </VisualElement>
                  <VisualElement as="div" visualId="components-approvals-tsx-div-314-18" className="mt-1.5 flex items-center gap-2">
                    <VisualElement as="span" visualId="components-approvals-tsx-span-315-20" className="font-semibold text-foreground">{s.name}</VisualElement>
                    <VisualElement as="span" visualId="components-approvals-tsx-span-316-20" className="text-muted-foreground">· {shortDate(d)}</VisualElement>
                    {priorCode && (
                      <VisualElement as="span" visualId="components-approvals-tsx-span-318-22" className="rounded-full bg-muted px-2 py-0.5 font-mono text-[0.857em]">was {priorCode}</VisualElement>
                    )}
                  </VisualElement>
                  {cleanNote && <VisualElement as="div" visualId="components-approvals-tsx-div-321-32" className="mt-0.5 truncate italic text-muted-foreground">{cleanNote}</VisualElement>}
                </VisualElement>
                <VisualElement as="div" visualId="components-approvals-tsx-div-323-16" className="flex items-center justify-end gap-1.5 border-t border-border pt-1.5">
                  <VisualElement as={Button} visualId="components-approvals-tsx-Button-324-18"
                    size="sm"
                    variant="outline"
                    className="h-11 sm:h-9 rounded-full border-destructive px-2.5 text-[0.857em] font-normal text-destructive hover:bg-destructive/5"
                    onClick={() => onDecideOff(s.id, d, priorCode)}
                    title={priorCode ? `Decline (restore ${priorCode})` : 'Decline (clear)'}
                  >
                    <X className="mr-1 h-3 w-3" /> Decline
                  </VisualElement>
                  <VisualElement as={Button} visualId="components-approvals-tsx-Button-333-18"
                    size="sm"
                    className="h-11 sm:h-9 rounded-full px-3 text-[0.857em] font-normal"
                    onClick={() => onDecideOff(s.id, d, 'Off')}
                    title="Approve (set Off)"
                  >
                    <Check className="mr-1 h-3 w-3" /> Approve
                  </VisualElement>
                </VisualElement>
              </VisualElement>
            ))}
        </VisualElement>
      )}
    </VisualElement>
  );
}
