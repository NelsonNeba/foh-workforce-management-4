import { VisualElement, VisualScope } from '../../components/visual-content';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { z } from 'zod';
import { ChevronLeft, ChevronRight, ClipboardCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { RouteError, PageHeader, PageSkeleton, Pill, Stat, StatRow, Toolbar } from '../../components/bits';
import { createCheckIns, createReviewCycle, getAppraisals, openCheckIn } from '../../lib/roster.functions';
import { sortStaff, todayIso } from '../../lib/rota';
import { missingCycle, reviewWindow, APPRAISAL_BANDS } from '../../lib/appraisal';
import { visualLayoutQuery } from '../../lib/queries';

const appraisalsQuery = () => ({ queryKey: ['appraisals'] as const, queryFn: () => getAppraisals() });

export const Route = createFileRoute('/_app/appraisals/')({
  validateSearch: z.object({ year: z.coerce.number().optional() }),
  loader: ({ context }) => context.queryClient.ensureQueryData(appraisalsQuery()),
  head: () => ({ meta: [{ title: 'Appraisals · D3 FOH' }] }),
  pendingComponent: PageSkeleton,
  errorComponent: RouteError,
  component: AppraisalsPage,
});

const TONE: Record<string, 'good' | 'warn' | 'bad' | 'muted'> = {
  Acknowledged: 'good',
  Discussed: 'good',
  'Manager review': 'warn',
  'Self review': 'muted',
  'Not started': 'muted',
};

function AppraisalsPage() {
  const { data } = useSuspenseQuery(appraisalsQuery());
  const { data: visualLayout } = useQuery(visualLayoutQuery('appraisals'));
  const visualBlocks = visualLayout?.blocks ?? ['summary', 'cycle', 'reviews'];
  const { year: yearParam } = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const year = yearParam ?? Number(todayIso().slice(0, 4));
  const cycle = reviewWindow(year);

  const open = data.appraisals.filter(a => a.cycle === cycle.cycle);
  const missing = missingCycle(data.staff, data.appraisals, cycle.cycle);
  const done = open.filter(a => a.status === 'Acknowledged').length;
  const waiting = open.filter(a => a.status === 'Self review' || a.status === 'Not started').length;

  const create = useMutation({
    mutationFn: () => createReviewCycle({ data: { year } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['appraisals'] }),
  });

  const [pick, setPick] = useState('');

  const startCheckIn = useMutation({
    mutationFn: (staffId: string) => openCheckIn({ data: { staffId } }),
    onSuccess: res => {
      queryClient.invalidateQueries({ queryKey: ['appraisals'] });
      if (res.id) navigate({ to: '/appraisals/$id', params: { id: res.id } });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const checkIns = useMutation({
    mutationFn: () => createCheckIns(),
    onSuccess: res => {
      toast.success(
        res.created ? `${res.created} check-in${res.created === 1 ? '' : 's'} opened.` : 'No check-ins are due.',
      );
      queryClient.invalidateQueries({ queryKey: ['appraisals'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const byStaff = new Map(open.map(a => [a.staffId, a]));
  const banded = APPRAISAL_BANDS.map(band => ({ band, n: open.filter(a => a.band === band).length })).filter(b => b.n > 0);
  const staffName = new Map(data.staff.map(s => [s.id, s.name]));
  const rows = sortStaff(data.staff).filter(s => s.active && !s.leftOn);

  return (
    <VisualElement as="div" visualId="routes--app-appraisals-index-tsx-div-82-4" className="flex flex-col">
      <VisualScope visualId="routes--app-appraisals-index-tsx-PageHeader-83-6"><PageHeader
        title="Appraisals"
        subtitle={`${cycle.cycle} cycle · due ${cycle.due} · ${done} acknowledged of ${open.length || rows.length}`}
      /></VisualScope>

      <VisualElement as="div" visualId="routes--app-appraisals-index-tsx-div-88-6" data-foh-element="summary" style={{ order: visualBlocks.indexOf('summary') }}><VisualScope visualId="routes--app-appraisals-index-tsx-StatRow-88-89"><StatRow>
        <VisualScope visualId="routes--app-appraisals-index-tsx-Stat-89-8"><Stat label="Reviews" value={String(open.length)} hint={`of ${rows.length} active staff`} /></VisualScope>
        <VisualScope visualId="routes--app-appraisals-index-tsx-Stat-90-8"><Stat
          label="Awaiting self-review"
          value={String(waiting)}
          hint="not yet written"
          tone={waiting ? 'warn' : undefined}
        /></VisualScope>
        <VisualScope visualId="routes--app-appraisals-index-tsx-Stat-96-8"><Stat
          label="Acknowledged"
          value={String(done)}
          hint="signed by the person"
          tone={done === open.length && open.length > 0 ? 'good' : undefined}
        /></VisualScope>
        <VisualScope visualId="routes--app-appraisals-index-tsx-Stat-102-8"><Stat
          label="Not created"
          value={String(missing.length)}
          hint={missing.length ? 'open the cycle' : 'everyone has one'}
        /></VisualScope>
      </StatRow></VisualScope></VisualElement>

      {banded.length > 0 && (
        <VisualElement as="p" visualId="routes--app-appraisals-index-tsx-p-110-8" className="mb-3 text-xs text-muted-foreground">
          Outcomes so far: {banded.map(b => `${b.n} ${b.band.toLowerCase()}`).join(' · ')}
        </VisualElement>
      )}

      <VisualScope visualId="routes--app-appraisals-index-tsx-Toolbar-115-6"><Toolbar data-foh-element="cycle" style={{ order: visualBlocks.indexOf('cycle') }}>
        <VisualElement as={Button} visualId="routes--app-appraisals-index-tsx-Button-116-8"
          variant="outline"
          size="sm"
          onClick={() => navigate({ search: { year: year - 1 } })}
          aria-label="Previous year"
        >
          <ChevronLeft className="size-4" />
        </VisualElement>
        <VisualElement as="span" visualId="routes--app-appraisals-index-tsx-span-124-8" className="text-sm font-semibold tabular-nums">{year}</VisualElement>
        <VisualElement as={Button} visualId="routes--app-appraisals-index-tsx-Button-125-8" variant="outline" size="sm" onClick={() => navigate({ search: { year: year + 1 } })} aria-label="Next year">
          <ChevronRight className="size-4" />
        </VisualElement>
        <VisualElement as="span" visualId="routes--app-appraisals-index-tsx-span-128-8" className="flex-1" />
        {missing.length > 0 && (
          <VisualElement as={Button} visualId="routes--app-appraisals-index-tsx-Button-130-10" size="sm" onClick={() => create.mutate()} disabled={create.isPending}>
            <ClipboardCheck className="size-4" />
            {create.isPending ? 'Creating…' : `Create ${year} reviews for ${missing.length}`}
          </VisualElement>
        )}
        <VisualElement as={Button} visualId="routes--app-appraisals-index-tsx-Button-135-8" variant="outline" size="sm" onClick={() => checkIns.mutate()} disabled={checkIns.isPending}>
          {checkIns.isPending ? 'Checking…' : 'Open due check-ins'}
        </VisualElement>
        <Select value={pick} onValueChange={setPick}>
          <SelectTrigger aria-label="disabled= > reviews for $ `}" className="w-40">
            <SelectValue placeholder="Check-in for…" />
          </SelectTrigger>
          <SelectContent>
            {rows.map(person => (
              <SelectItem key={person.id} value={person.id}>
                {person.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <VisualElement as={Button} visualId="routes--app-appraisals-index-tsx-Button-150-8"
          variant="outline"
          size="sm"
          disabled={!pick || startCheckIn.isPending}
          onClick={() => startCheckIn.mutate(pick)}
        >
          {startCheckIn.isPending ? 'Opening…' : 'Open check-in'}
        </VisualElement>
      </Toolbar></VisualScope>

      <VisualElement as="div" visualId="routes--app-appraisals-index-tsx-div-160-6" className="overflow-auto rounded-lg border border-border bg-card" style={{ order: visualBlocks.indexOf('reviews') }}>
        <VisualElement as="table" visualId="routes--app-appraisals-index-tsx-table-161-8" className="w-full text-sm">
          <VisualElement as="thead" visualId="routes--app-appraisals-index-tsx-thead-162-10" className="border-b border-border text-xs uppercase text-muted-foreground">
            <VisualElement as="tr" visualId="routes--app-appraisals-index-tsx-tr-163-12">
              <VisualElement as="th" visualId="routes--app-appraisals-index-tsx-th-164-14" className="px-3 py-2 text-left font-semibold">Name</VisualElement>
              <VisualElement as="th" visualId="routes--app-appraisals-index-tsx-th-165-14" className="px-3 py-2 text-left font-semibold">Group</VisualElement>
              <VisualElement as="th" visualId="routes--app-appraisals-index-tsx-th-166-14" className="px-3 py-2 text-left font-semibold">Kind</VisualElement>
              <VisualElement as="th" visualId="routes--app-appraisals-index-tsx-th-167-14" className="px-3 py-2 text-left font-semibold">Status</VisualElement>
              <VisualElement as="th" visualId="routes--app-appraisals-index-tsx-th-168-14" className="px-3 py-2 text-left font-semibold">Reviewer</VisualElement>
              <VisualElement as="th" visualId="routes--app-appraisals-index-tsx-th-169-14" className="px-3 py-2 text-right font-semibold">Due</VisualElement>
              <VisualElement as="th" visualId="routes--app-appraisals-index-tsx-th-170-14" className="px-3 py-2" />
            </VisualElement>
          </VisualElement>
          <VisualElement as="tbody" visualId="routes--app-appraisals-index-tsx-tbody-173-10">
            {rows.map(person => {
              const review = byStaff.get(person.id);
              return (
                <VisualElement as="tr" visualId="routes--app-appraisals-index-tsx-tr-177-16" visualInstance={person.id} key={person.id} className="border-b border-border/60 last:border-0">
                  <VisualElement as="td" visualId="routes--app-appraisals-index-tsx-td-178-18" className="px-3 py-2">
                    {review ? (
                      <Link to="/appraisals/$id" params={{ id: review.id }} className="hover:underline">
                        {person.name}
                      </Link>
                    ) : (
                      person.name
                    )}
                  </VisualElement>
                  <VisualElement as="td" visualId="routes--app-appraisals-index-tsx-td-187-18" className="px-3 py-2 text-muted-foreground">{person.filterGroup || person.role}</VisualElement>
                  <VisualElement as="td" visualId="routes--app-appraisals-index-tsx-td-188-18" className="px-3 py-2 text-xs text-muted-foreground">{review?.kind || '—'}</VisualElement>
                  <VisualElement as="td" visualId="routes--app-appraisals-index-tsx-td-189-18" className="px-3 py-2">
                    {review ? (
                      <VisualScope visualId="routes--app-appraisals-index-tsx-Pill-191-22"><Pill tone={TONE[review.status] ?? 'muted'}>{review.status}</Pill></VisualScope>
                    ) : (
                      <VisualElement as="span" visualId="routes--app-appraisals-index-tsx-span-193-22" className="text-muted-foreground">Not created</VisualElement>
                    )}
                  </VisualElement>
                  <VisualElement as="td" visualId="routes--app-appraisals-index-tsx-td-196-18" className="px-3 py-2 text-muted-foreground">
                    {review?.reviewerId ? (staffName.get(review.reviewerId) ?? '—') : '—'}
                  </VisualElement>
                  <VisualElement as="td" visualId="routes--app-appraisals-index-tsx-td-199-18" className="px-3 py-2 text-right tabular-nums text-muted-foreground">{review?.dueDate || '—'}</VisualElement>
                  <VisualElement as="td" visualId="routes--app-appraisals-index-tsx-td-200-18" className="px-3 py-2 text-right">
                    {review ? (
                      <Link
                        to="/appraisals/$id"
                        params={{ id: review.id }}
                        className="text-sm font-semibold text-primary hover:underline"
                      >
                        Review →
                      </Link>
                    ) : null}
                  </VisualElement>
                </VisualElement>
              );
            })}
          </VisualElement>
        </VisualElement>
      </VisualElement>

      <VisualElement as="p" visualId="routes--app-appraisals-index-tsx-p-218-6" className="mt-3 text-xs text-muted-foreground">
        A review is only ever what was written in it. Nothing here is scored from attendance.
      </VisualElement>
    </VisualElement>
  );
}
