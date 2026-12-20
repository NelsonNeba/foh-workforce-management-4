import { VisualElement, VisualScope } from './visual-content';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import { Label } from '@project/components/ui/label';
import { Textarea } from '@project/components/ui/textarea';
import { Pill } from './bits';
import { CheckInForm } from './check-in-form';
import { acknowledgeReview, getMyReviews, saveCheckInAnswer, submitSelfReview } from '../lib/roster.functions';

const STATUS_TONE: Record<string, 'good' | 'warn' | 'muted'> = {
  Acknowledged: 'good',
  Discussed: 'warn',
  'Manager review': 'muted',
  'Self review': 'warn',
  'Not started': 'muted',
};

/**
 * The staff side of a review: write your side, then read and sign off what was agreed.
 * Nothing here shows a manager's text before the status says the conversation happened.
 */
export function MyReviews() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['my-reviews'], queryFn: () => getMyReviews() });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [objectives, setObjectives] = useState<Record<string, string>>({});
  const [note, setNote] = useState<Record<string, string>>({});

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['my-reviews'] });

  const submit = useMutation({
    mutationFn: (vars: { id: string; text: string; objectives?: string }) => submitSelfReview({ data: vars }),
    onSuccess: () => {
      toast.success('Your side is with your manager.');
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const checkIn = useMutation({
    mutationFn: (patch: { appraisalId: string; promptId: string; employeeRating?: number; employeeComment?: string }) =>
      saveCheckInAnswer({ data: patch }),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });

  const acknowledge = useMutation({
    mutationFn: (vars: { id: string; note?: string; disagree?: boolean }) => acknowledgeReview({ data: vars }),
    onSuccess: (_r, vars) => {
      toast.success(vars.disagree ? 'Sent to a second manager.' : 'Review acknowledged.');
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading) return <VisualElement as="p" visualId="components-my-reviews-tsx-p-57-24" className="text-sm text-muted-foreground">Loading your reviews…</VisualElement>;

  const reviews = data?.appraisals ?? [];
  if (!reviews.length) {
    return (
      <VisualElement as="div" visualId="components-my-reviews-tsx-div-62-6" className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
        You do not have a review open yet. Your manager opens them near the end of the year.
      </VisualElement>
    );
  }

  return (
    <VisualElement as="div" visualId="components-my-reviews-tsx-div-69-4" className="space-y-4">
      {reviews.map(review => {
        const goals = (data?.goals ?? []).filter(g => g.appraisalId === review.id);
        const mineToWrite = review.status === 'Self review' || review.status === 'Not started';
        const value = draft[review.id] ?? review.selfReview;

        return (
          <VisualElement as="div" visualId="components-my-reviews-tsx-div-76-10" visualInstance={review.id} key={review.id} className="rounded-lg border border-border bg-card p-4">
            <VisualElement as="div" visualId="components-my-reviews-tsx-div-77-12" className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <VisualElement as="div" visualId="components-my-reviews-tsx-div-78-14">
                <VisualElement as="div" visualId="components-my-reviews-tsx-div-79-16" className="text-sm font-semibold">
                  {review.kind === '90-day' ? '90-day check-in' : `${review.cycle} review`}
                </VisualElement>
                <VisualElement as="div" visualId="components-my-reviews-tsx-div-82-16" className="text-xs text-muted-foreground">
                  {review.periodFrom} to {review.periodTo}
                  {review.dueDate ? ` · due ${review.dueDate}` : ''}
                </VisualElement>
              </VisualElement>
              <VisualScope visualId="components-my-reviews-tsx-Pill-87-14"><Pill tone={STATUS_TONE[review.status] ?? 'muted'}>{review.status}</Pill></VisualScope>
            </VisualElement>

            {review.kind !== 'Annual' && (
              <VisualElement as="div" visualId="components-my-reviews-tsx-div-91-14" className="mb-4">
                <VisualScope visualId="components-my-reviews-tsx-CheckInForm-92-16"><CheckInForm
                  mode="employee"
                  editable={mineToWrite}
                  prompts={data?.prompts ?? []}
                  answers={(data?.answers ?? []).filter(a => a.appraisalId === review.id)}
                  onSave={patch =>
                    checkIn.mutate({
                      appraisalId: review.id,
                      promptId: patch.promptId,
                      employeeRating: patch.employeeRating,
                      employeeComment: patch.employeeComment,
                    })
                  }
                /></VisualScope>
              </VisualElement>
            )}

            {mineToWrite && (
              <VisualElement as="div" visualId="components-my-reviews-tsx-div-110-14" className="space-y-2">
                <VisualElement as={Label} visualId="components-my-reviews-tsx-Label-111-16" htmlFor={`self-${review.id}`}>
                  {review.kind === 'Annual' ? 'Your side' : 'Anything else before you send it?'}
                </VisualElement>
                <VisualElement as="p" visualId="components-my-reviews-tsx-p-114-16" className="text-xs text-muted-foreground">
                  {review.kind === '90-day'
                    ? 'Six questions, not a form: how is it going, what is hard, what do you need, how is the rota, anything to raise, anything you want to learn.'
                    : 'What went well, what was hard, and what you want to work on. Your manager reads this before writing theirs.'}
                </VisualElement>
                <VisualElement as={Textarea} aria-label="In your own words" visualId="components-my-reviews-tsx-Textarea-119-16"
                  id={`self-${review.id}`}
                  rows={5}
                  value={value}
                  onChange={e => setDraft(d => ({ ...d, [review.id]: e.target.value }))}
                  placeholder="In your own words"
                />
                <VisualElement as={Label} visualId="components-my-reviews-tsx-Label-126-16" htmlFor={`obj-${review.id}`}>Objectives for the next 12 months (optional)</VisualElement>
                <VisualElement as="p" visualId="components-my-reviews-tsx-p-127-16" className="text-xs text-muted-foreground">
                  One per line. The form says objectives are set jointly, so what you write here is what your manager reviews
                  with you - nothing is agreed until you both sign it off.
                </VisualElement>
                <VisualElement as={Textarea} aria-label="e.g. be signed off on bar by March" visualId="components-my-reviews-tsx-Textarea-131-16"
                  id={`obj-${review.id}`}
                  rows={3}
                  value={objectives[review.id] ?? ''}
                  onChange={e => setObjectives(o => ({ ...o, [review.id]: e.target.value }))}
                  placeholder="e.g. be signed off on bar by March"
                />
                <VisualElement as={Button} visualId="components-my-reviews-tsx-Button-138-16"
                  size="sm"
                  disabled={submit.isPending || !value.trim()}
                  onClick={() =>
                    submit.mutate({ id: review.id, text: value, objectives: objectives[review.id] || undefined })
                  }
                >
                  {submit.isPending ? 'Sending…' : 'Send to my manager'}
                </VisualElement>
              </VisualElement>
            )}

            {review.status === 'Manager review' && (
              <VisualElement as="p" visualId="components-my-reviews-tsx-p-151-14" className="text-sm text-muted-foreground">
                Sent{review.selfSubmitted ? ` on ${review.selfSubmitted}` : ''}. Your manager is writing their side.
              </VisualElement>
            )}

            {(review.status === 'Discussed' || review.status === 'Acknowledged') && (
              <VisualElement as="div" visualId="components-my-reviews-tsx-div-157-14" className="space-y-3">
                {review.band && (
                  <VisualElement as="div" visualId="components-my-reviews-tsx-div-159-18" className="flex items-center gap-2 text-sm">
                    <VisualElement as="span" visualId="components-my-reviews-tsx-span-160-20" className="text-muted-foreground">Outcome</VisualElement>
                    <VisualElement as="span" visualId="components-my-reviews-tsx-span-161-20" className="font-semibold">{review.band}</VisualElement>
                    {review.goalMark && (
                      <VisualElement as="span" visualId="components-my-reviews-tsx-span-163-22" className="text-xs text-muted-foreground">· goals {review.goalMark.toLowerCase()}</VisualElement>
                    )}
                  </VisualElement>
                )}
                {review.strengths && (
                  <VisualElement as="div" visualId="components-my-reviews-tsx-div-168-18">
                    <VisualElement as="div" visualId="components-my-reviews-tsx-div-169-20" className="text-xs uppercase tracking-wide text-muted-foreground">Strengths</VisualElement>
                    <VisualElement as="p" visualId="components-my-reviews-tsx-p-170-20" className="whitespace-pre-wrap text-sm">{review.strengths}</VisualElement>
                  </VisualElement>
                )}
                {review.development && (
                  <VisualElement as="div" visualId="components-my-reviews-tsx-div-174-18">
                    <VisualElement as="div" visualId="components-my-reviews-tsx-div-175-20" className="text-xs uppercase tracking-wide text-muted-foreground">Development</VisualElement>
                    <VisualElement as="p" visualId="components-my-reviews-tsx-p-176-20" className="whitespace-pre-wrap text-sm">{review.development}</VisualElement>
                  </VisualElement>
                )}

                {goals.length > 0 && (
                  <VisualElement as="div" visualId="components-my-reviews-tsx-div-181-18">
                    <VisualElement as="div" visualId="components-my-reviews-tsx-div-182-20" className="text-xs uppercase tracking-wide text-muted-foreground">Agreed goals</VisualElement>
                    <VisualElement as="ul" visualId="components-my-reviews-tsx-ul-183-20" className="mt-1 space-y-1 text-sm">
                      {goals.map(g => (
                        <VisualElement as="li" visualId="components-my-reviews-tsx-li-185-24" visualInstance={g.id} key={g.id} className="flex items-center justify-between gap-3">
                          <VisualElement as="span" visualId="components-my-reviews-tsx-span-186-26">{g.title}</VisualElement>
                          <VisualElement as="span" visualId="components-my-reviews-tsx-span-187-26" className="text-xs text-muted-foreground">
                            {g.status}
                            {g.dueDate ? ` · ${g.dueDate}` : ''}
                          </VisualElement>
                        </VisualElement>
                      ))}
                    </VisualElement>
                  </VisualElement>
                )}

                {review.status === 'Discussed' ? (
                  <VisualElement as="div" visualId="components-my-reviews-tsx-div-198-18" className="space-y-2 border-t border-border pt-3">
                    <VisualElement as={Label} visualId="components-my-reviews-tsx-Label-199-20" htmlFor={`ack-${review.id}`}>Anything to add? (optional)</VisualElement>
                    <VisualElement as={Textarea} aria-label="Anything to add? (optional)" visualId="components-my-reviews-tsx-Textarea-200-20"
                      id={`ack-${review.id}`}
                      rows={2}
                      value={note[review.id] ?? ''}
                      onChange={e => setNote(n => ({ ...n, [review.id]: e.target.value }))}
                      placeholder="Your note is kept with the review"
                    />
                    <VisualElement as="div" visualId="components-my-reviews-tsx-div-207-20" className="flex flex-wrap gap-2">
                      <VisualElement as={Button} visualId="components-my-reviews-tsx-Button-208-22"
                        size="sm"
                        disabled={acknowledge.isPending}
                        onClick={() => acknowledge.mutate({ id: review.id, note: note[review.id] || undefined })}
                      >
                        {acknowledge.isPending ? 'Saving…' : 'Acknowledge'}
                      </VisualElement>
                      <VisualElement as={Button} visualId="components-my-reviews-tsx-Button-215-22"
                        size="sm"
                        variant="outline"
                        disabled={acknowledge.isPending || !(note[review.id] ?? '').trim()}
                        onClick={() => acknowledge.mutate({ id: review.id, note: note[review.id], disagree: true })}
                      >
                        I don&apos;t agree
                      </VisualElement>
                    </VisualElement>
                    <VisualElement as="p" visualId="components-my-reviews-tsx-p-224-20" className="text-xs text-muted-foreground">
                      A disagreement needs a reason in the box above, and goes to a second manager rather than closing the
                      review.
                    </VisualElement>
                  </VisualElement>
                ) : (
                  <VisualElement as="p" visualId="components-my-reviews-tsx-p-230-18" className="text-xs text-muted-foreground">
                    Acknowledged {review.acknowledgedOn || 'without a date'}
                    {review.acknowledgeNote ? ` - “${review.acknowledgeNote}”` : ''}
                  </VisualElement>
                )}
              </VisualElement>
            )}
          </VisualElement>
        );
      })}
    </VisualElement>
  );
}
