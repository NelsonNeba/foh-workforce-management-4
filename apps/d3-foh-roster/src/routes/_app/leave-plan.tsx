import { VisualElement, VisualScope } from '../../components/visual-content';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { z } from 'zod';
import { ChevronLeft, ChevronRight, Eraser } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { cn } from '@project/components/lib/utils';
import { toast } from 'sonner';
import { RouteError, PageHeader, PageSkeleton, ConfirmButton } from '../../components/bits';
import { deleteLeavePlan, getLeavePlan, saveLeavePlan } from '../../lib/roster.functions';
import { visualLayoutQuery } from '../../lib/queries';
import { monthLabel, monthTotals, usedInMonth } from '../../lib/leave-plan';
import { sortStaff, todayIso } from '../../lib/rota';
import type { LeavePlanEntry } from '../../lib/types';

const planQuery = () => ({ queryKey: ['leave-plan'] as const, queryFn: () => getLeavePlan() });

export const Route = createFileRoute('/_app/leave-plan')({
  validateSearch: z.object({ year: z.string().optional() }),
  loader: ({ context }) => context.queryClient.ensureQueryData(planQuery()),
  head: () => ({ meta: [{ title: 'Leave Plan · D3 FOH' }] }),
  pendingComponent: PageSkeleton,
  errorComponent: RouteError,
  component: LeavePlanPage,
});

const nextYear = () => Number(todayIso().slice(0, 4)) + 1;

/**
 * Which months each person may take annual leave in, and how many days that month allows.
 * A month with no number is assigned but uncapped; no cell means they cannot book it at all.
 * This grid is where the exception lives: a manager grants a month by assigning it here, so
 * every override is visible next to the rule rather than hidden in an approval.
 */
function LeavePlanPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const year = Number(search.year ?? nextYear());
  const { data } = useSuspenseQuery(planQuery());
  const { data: visualLayout } = useQuery(visualLayoutQuery('leave-plan'));
  const visualBlocks = visualLayout?.blocks ?? ['calendar', 'guidance'];
  const [edit, setEdit] = useState<{ staffId: string; month: string } | null>(null);

  const staff = useMemo(() => sortStaff(data.staff.filter(s => s.active)), [data.staff]);
  const months = useMemo(() => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`), [year]);
  const byKey = useMemo(() => {
    const m = new Map<string, LeavePlanEntry>();
    for (const p of data.plan) m.set(`${p.staffId}|${p.month}`, p);
    return m;
  }, [data.plan]);

  const go = (n: number) => navigate({ to: '.', search: prev => ({ ...prev, year: String(year + n) }), replace: true });
  const assignedMonths = (staffId: string) => data.plan.filter(p => p.staffId === staffId && p.month.startsWith(`${year}-`));
  const editing = edit ? (byKey.get(`${edit.staffId}|${edit.month}`) ?? null) : null;
  const editingStaff = edit ? staff.find(s => s.id === edit.staffId) : null;

  return (
    <VisualElement as="div" visualId="routes--app-leave-plan-tsx-div-61-4" className="flex flex-col">
      <VisualScope visualId="routes--app-leave-plan-tsx-PageHeader-62-6"><PageHeader
        title="Leave Plan"
        subtitle="Assign the months each person may take annual leave in. A number caps that month; a blank cap means the month is open. No cell means they cannot book it."
        nav={
          <VisualElement as="div" visualId="routes--app-leave-plan-tsx-div-66-10" className="flex h-9 items-center rounded-full border border-border bg-card px-0.5">
            <VisualElement as={Button} visualId="routes--app-leave-plan-tsx-Button-67-12"
              variant="ghost"
              aria-label="Previous year"
              size="icon"
              className="h-9 w-9 rounded-full"
              onClick={() => go(-1)}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </VisualElement>
            <VisualElement as="span" visualId="routes--app-leave-plan-tsx-span-76-12" className="min-w-[64px] px-2.5 text-center font-mono text-xs font-semibold">{year}</VisualElement>
            <VisualElement as={Button} visualId="routes--app-leave-plan-tsx-Button-77-12"
              variant="ghost"
              aria-label="Next year"
              size="icon"
              className="h-9 w-9 rounded-full"
              onClick={() => go(1)}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </VisualElement>
          </VisualElement>
        }
      /></VisualScope>

      <VisualElement as="div" visualId="routes--app-leave-plan-tsx-div-90-6" className="overflow-auto rounded-lg border border-border bg-card" data-foh-element="calendar" style={{ order: visualBlocks.indexOf('calendar') }}>
        <VisualElement as="table" visualId="routes--app-leave-plan-tsx-table-91-8" className="w-full border-collapse text-xs">
          <VisualElement as="thead" visualId="routes--app-leave-plan-tsx-thead-92-10">
            <VisualElement as="tr" visualId="routes--app-leave-plan-tsx-tr-93-12" className="border-b border-border bg-muted/60 text-[10px] uppercase tracking-wide text-muted-foreground">
              <VisualElement as="th" visualId="routes--app-leave-plan-tsx-th-94-14" className="sticky left-0 z-20 bg-muted/60 px-2.5 py-2 text-left font-semibold">Staff</VisualElement>
              {months.map(m => (
                <VisualElement as="th" visualId="routes--app-leave-plan-tsx-th-96-16" visualInstance={m} key={m} className="px-1 py-2 text-center font-semibold">
                  {monthLabel(m).split(' ')[0].slice(0, 3)}
                </VisualElement>
              ))}
              <VisualElement as="th" visualId="routes--app-leave-plan-tsx-th-100-14" className="border-l border-border px-2 py-2 text-right font-semibold">Year</VisualElement>
            </VisualElement>
          </VisualElement>
          <VisualElement as="tbody" visualId="routes--app-leave-plan-tsx-tbody-103-10">
            {staff.map(s => {
              const mine = assignedMonths(s.id);
              const total = mine.reduce((n, p) => n + (p.days ?? 0), 0);
              return (
                <VisualElement as="tr" visualId="routes--app-leave-plan-tsx-tr-108-16" visualInstance={s.id} key={s.id} className="border-b border-border align-middle hover:bg-muted/20">
                  <VisualElement as="td" visualId="routes--app-leave-plan-tsx-td-109-18" className="sticky left-0 z-10 whitespace-nowrap border-r border-border bg-card px-2.5 py-1.5 font-semibold">
                    {s.name}
                    <VisualElement as="div" visualId="routes--app-leave-plan-tsx-div-111-20" className="text-xs font-normal text-muted-foreground">{s.department}</VisualElement>
                  </VisualElement>
                  {months.map(m => {
                    const entry = byKey.get(`${s.id}|${m}`);
                    const used = usedInMonth(data.requests, s.id, m);
                    return (
                      <VisualElement as="td" visualId="routes--app-leave-plan-tsx-td-117-22" visualInstance={m} key={m} className="px-0.5 py-0.5 text-center">
                        <VisualElement as="button" visualId="routes--app-leave-plan-tsx-button-118-24"
                          type="button"
                          onClick={() => setEdit({ staffId: s.id, month: m })}
                          title={
                            entry
                              ? `${s.name} · ${monthLabel(m)} · ${entry.days == null ? 'no cap' : `${entry.days}d cap`} · ${used.toFixed(1)}d booked${entry.note ? ` · ${entry.note}` : ''}`
                              : `${s.name} · ${monthLabel(m)} · not assigned`
                          }
                          className={cn(
                            'h-9 w-full min-w-[34px] rounded text-xs font-mono tabular-nums transition-colors',
                            entry
                              ? entry.days == null
                                ? 'bg-primary/10 text-primary hover:bg-primary/20'
                                : 'bg-primary/15 font-semibold text-primary hover:bg-primary/25'
                              : 'text-muted-foreground/40 hover:bg-muted',
                          )}
                        >
                          {entry ? (entry.days == null ? '\u221e' : entry.days) : '\u00b7'}
                        </VisualElement>
                      </VisualElement>
                    );
                  })}
                  <VisualElement as="td" visualId="routes--app-leave-plan-tsx-td-140-18" className="border-l border-border px-2 text-right font-mono text-xs tabular-nums text-muted-foreground">
                    {mine.length === 0 ? '\u2014' : `${mine.length}m / ${total}d`}
                  </VisualElement>
                </VisualElement>
              );
            })}
          </VisualElement>
          <VisualElement as="tfoot" visualId="routes--app-leave-plan-tsx-tfoot-147-10">
            <VisualElement as="tr" visualId="routes--app-leave-plan-tsx-tr-148-12" className="border-t border-border bg-muted/40 text-[10px] text-muted-foreground">
              <VisualElement as="td" visualId="routes--app-leave-plan-tsx-td-149-14" className="sticky left-0 z-10 bg-muted/40 px-2.5 py-1.5 font-semibold uppercase tracking-wide">
                Assigned
              </VisualElement>
              {months.map(m => {
                const t = monthTotals(data.plan, m);
                return (
                  <VisualElement as="td" visualId="routes--app-leave-plan-tsx-td-155-18" visualInstance={m} key={m} className="px-0.5 py-1.5 text-center font-mono tabular-nums">
                    {t.staff === 0 ? '\u2014' : `${t.staff}\u00d7`}
                    {t.days > 0 && <VisualElement as="div" visualId="routes--app-leave-plan-tsx-div-157-35" className="text-[10px] opacity-70">{t.days}d</VisualElement>}
                  </VisualElement>
                );
              })}
              <VisualElement as="td" visualId="routes--app-leave-plan-tsx-td-161-14" className="border-l border-border px-2 text-right font-mono tabular-nums">
                {data.plan.filter(p => p.month.startsWith(`${year}-`)).length} rows
              </VisualElement>
            </VisualElement>
          </VisualElement>
        </VisualElement>
      </VisualElement>

      <VisualElement as="p" visualId="routes--app-leave-plan-tsx-p-169-6" className="mt-3 text-xs text-muted-foreground" data-foh-element="guidance" style={{ order: visualBlocks.indexOf('guidance') }}>
        Staff can only request Annual Vacation inside an assigned month, and only within its cap. A manager adds a month by
        clicking the cell - that is the override, and it stays visible here.
      </VisualElement>

      {edit && editingStaff && (
        <VisualScope visualId="routes--app-leave-plan-tsx-PlanDialog-175-8" key={`${edit.staffId}|${edit.month}`} visualInstance={`${edit.staffId}|${edit.month}`}><PlanDialog
          key={`${edit.staffId}|${edit.month}`}
          staffId={edit.staffId}
          month={edit.month}
          name={editingStaff.name}
          entry={editing}
          booked={usedInMonth(data.requests, edit.staffId, edit.month)}
          onClose={() => setEdit(null)}
        /></VisualScope>
      )}
    </VisualElement>
  );
}

function PlanDialog({
  staffId,
  month,
  name,
  entry,
  booked,
  onClose,
}: {
  staffId: string;
  month: string;
  name: string;
  entry: LeavePlanEntry | null;
  booked: number;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [days, setDays] = useState(entry?.days != null ? String(entry.days) : '');
  const [note, setNote] = useState(entry?.note ?? '');
  const done = async () => {
    await qc.invalidateQueries({ queryKey: ['leave-plan'] });
    onClose();
  };
  const save = useMutation({
    mutationFn: () =>
      saveLeavePlan({
        data: { staffId, month, days: days.trim() === '' ? null : Number(days), note: note.trim() },
      }),
    onSuccess: done,
  });
  const remove = useMutation({
    mutationFn: () => deleteLeavePlan({ data: { id: entry?.id ?? '' } }),
    onSuccess: () => {
      toast.success('Month removed from the plan');
      done();
    },
  });

  const value = days.trim() === '' ? null : Number(days);
  const invalid = value !== null && (!Number.isFinite(value) || value < 0.5 || value > 31);

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="rounded-lg sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-base">
            {name} · {monthLabel(month)}
          </DialogTitle>
        </DialogHeader>
        <VisualElement as="div" visualId="routes--app-leave-plan-tsx-div-237-8" className="space-y-3">
          <VisualElement as="div" visualId="routes--app-leave-plan-tsx-div-238-10" className="space-y-1.5">
            <VisualElement as={Label} visualId="routes--app-leave-plan-tsx-Label-239-12" htmlFor="plan-days">Day cap for this month</VisualElement>
            <VisualElement as={Input} type="number" autoComplete="off" aria-label="Day cap for this month" visualId="routes--app-leave-plan-tsx-Input-240-12"
              id="plan-days"
              inputMode="decimal"
              value={days}
              placeholder="Leave blank for no cap"
              onChange={e => setDays(e.target.value)}
              className="h-9 rounded-full"
            />
            <VisualElement as="p" visualId="routes--app-leave-plan-tsx-p-248-12" className="text-xs text-muted-foreground">
              {value === null ? 'No cap: they may book any part of this month.' : `${value}d may be booked here in total.`}
              {booked > 0 && ` ${booked.toFixed(1)}d already booked or pending.`}
            </VisualElement>
          </VisualElement>
          <VisualElement as="div" visualId="routes--app-leave-plan-tsx-div-253-10" className="space-y-1.5">
            <VisualElement as={Label} visualId="routes--app-leave-plan-tsx-Label-254-12" htmlFor="plan-note">Note (optional)</VisualElement>
            <VisualElement as={Input} type="text" autoComplete="off" aria-label="Note (optional)" visualId="routes--app-leave-plan-tsx-Input-255-12"
              id="plan-note"
              value={note}
              onChange={e => setNote(e.target.value)}
              className="h-9 rounded-full"
              placeholder="e.g. school holidays"
            />
          </VisualElement>
          {save.isError && <VisualElement as="p" role="alert" visualId="routes--app-leave-plan-tsx-p-263-27" className="text-xs text-destructive">{(save.error as Error).message}</VisualElement>}
          {remove.isError && <VisualElement as="p" role="alert" visualId="routes--app-leave-plan-tsx-p-264-29" className="text-xs text-destructive">{(remove.error as Error).message}</VisualElement>}
        </VisualElement>
        <DialogFooter className="flex-wrap gap-2 sm:justify-between">
          {entry ? (
            <VisualScope visualId="routes--app-leave-plan-tsx-ConfirmButton-268-12"><ConfirmButton
              variant="ghost"
              className="h-11 rounded-full px-3 text-xs font-normal text-destructive hover:bg-destructive/5 sm:h-9"
              disabled={remove.isPending}
              title="Remove this month from the plan?"
              description="The month is deleted for this person and they will not be able to book it. Other months are untouched."
              confirmLabel="Remove month"
              onConfirm={() => remove.mutate()}
            >
              <Eraser className="mr-1.5 h-3.5 w-3.5" /> Remove month
            </ConfirmButton></VisualScope>
          ) : (
            <VisualElement as="span" visualId="routes--app-leave-plan-tsx-span-280-12" />
          )}
          <VisualElement as="div" visualId="routes--app-leave-plan-tsx-div-282-10" className="flex gap-2">
            <VisualElement as={Button} visualId="routes--app-leave-plan-tsx-Button-283-12" variant="outline" className="h-9 rounded-full" onClick={onClose}>
              Cancel
            </VisualElement>
            <VisualElement as={Button} visualId="routes--app-leave-plan-tsx-Button-286-12"
              className="h-9 rounded-full"
              disabled={invalid || save.isPending}
              title={invalid ? 'Enter between 0.5 and 31 days, or leave it blank' : undefined}
              onClick={() => save.mutate()}
            >
              {entry ? 'Save' : 'Assign month'}
            </VisualElement>
          </VisualElement>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
