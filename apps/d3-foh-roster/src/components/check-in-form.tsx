import { VisualElement, VisualScope } from './visual-content';
import { Textarea } from '@project/components/ui/textarea';
import { cn } from '@project/components/lib/utils';
import { AlertTriangle } from 'lucide-react';
import { CHECK_IN_SCALE, groupPrompts, type AnswerRow, type PromptRow } from '../lib/check-in';
import { withVenue } from '../lib/venue';

type Patch = {
  promptId: string;
  employeeRating?: number;
  supervisorRating?: number;
  employeeComment?: string;
  supervisorComment?: string;
};

const ASCENDING = [...CHECK_IN_SCALE].sort((a, b) => a.value - b.value);

/** Five tappable scores, each with its label, instead of a dropdown: quicker, and easy on a phone. */
function Rating({
  value,
  onChange,
  disabled,
  readOnly,
}: {
  value: number | null;
  onChange?: (n: number) => void;
  disabled?: boolean;
  readOnly?: boolean;
}) {
  return (
    <VisualElement as="div" visualId="components-check-in-form-tsx-div-30-4" className="grid grid-cols-5 gap-1" role="radiogroup">
      {ASCENDING.map(s => {
        const on = value === s.value;
        return (
          <VisualElement as="button" visualId="components-check-in-form-tsx-button-34-10" visualInstance={s.value}
            key={s.value}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled || readOnly}
            onClick={() => onChange?.(s.value)}
            className={cn(
              'flex min-h-[3.25rem] flex-col items-center justify-center rounded-lg border px-1 py-1.5 text-center transition-colors active:scale-100',
              on
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background hover:border-primary/50',
              (disabled || readOnly) && !on && 'opacity-50',
              readOnly && 'cursor-default',
            )}
          >
            <VisualElement as="span" visualId="components-check-in-form-tsx-span-50-12" className="text-base font-semibold tabular-nums leading-none">{s.value}</VisualElement>
            <VisualElement as="span" visualId="components-check-in-form-tsx-span-51-12"
              className={cn('mt-1 text-[10px] leading-tight', on ? 'text-primary-foreground/90' : 'text-muted-foreground')}
            >
              {s.label}
            </VisualElement>
          </VisualElement>
        );
      })}
    </VisualElement>
  );
}

const SECTION_TITLE: Record<string, string> = {
  'Category rating': 'Performance ratings (1–5)',
  Statement: 'How true is this? (1–5)',
  Question: 'In your own words',
};

/**
 * The 30/60/90 check-in, in the template's three parts. Employee mode writes their column; supervisor mode writes
 * theirs and sees the employee's beside it - the gap between the two ratings is what the conversation is for.
 */
export function CheckInForm({
  mode,
  editable,
  prompts,
  answers,
  onSave,
}: {
  mode: 'employee' | 'supervisor';
  editable: boolean;
  prompts: PromptRow[];
  answers: AnswerRow[];
  onSave: (patch: Patch) => void;
}) {
  const byPrompt = new Map(answers.map(a => [a.promptId, a]));
  const meLabel = mode === 'employee' ? 'You' : 'Supervisor (you)';
  const themLabel = mode === 'employee' ? 'Supervisor' : 'Employee';
  return (
    <VisualElement as="div" visualId="components-check-in-form-tsx-div-90-4" className="space-y-6">
      {groupPrompts(prompts).map(group => (
        <VisualElement as="section" visualId="components-check-in-form-tsx-section-92-8" visualInstance={group.section} key={group.section}>
          <VisualElement as="h3" visualId="components-check-in-form-tsx-h3-93-10" className="mb-2 text-sm font-semibold">{SECTION_TITLE[group.section] ?? group.section}</VisualElement>
          <VisualElement as="div" visualId="components-check-in-form-tsx-div-94-10" className="space-y-2">
            {group.items.map(prompt => {
              const answer = byPrompt.get(prompt.id);
              const mine = mode === 'employee' ? (answer?.employeeRating ?? null) : (answer?.supervisorRating ?? null);
              const theirs = mode === 'employee' ? (answer?.supervisorRating ?? null) : (answer?.employeeRating ?? null);
              const myComment = mode === 'employee' ? (answer?.employeeComment ?? '') : (answer?.supervisorComment ?? '');
              const theirComment = mode === 'employee' ? (answer?.supervisorComment ?? '') : (answer?.employeeComment ?? '');
              const gap = mine && theirs ? Math.abs(mine - theirs) : 0;

              return (
                <VisualElement as="div" visualId="components-check-in-form-tsx-div-104-16" visualInstance={prompt.id}
                  key={prompt.id}
                  className={cn(
                    'rounded-xl border bg-card p-3 sm:p-4',
                    gap >= 2 ? 'border-warning-border' : 'border-border',
                  )}
                >
                  <VisualElement as="div" visualId="components-check-in-form-tsx-div-111-18" className="flex items-start justify-between gap-2">
                    <VisualElement as="div" visualId="components-check-in-form-tsx-div-112-20">
                      <VisualElement as="div" visualId="components-check-in-form-tsx-div-113-22" className="text-sm font-semibold">{withVenue(prompt.prompt)}</VisualElement>
                      {prompt.definition && <VisualElement as="p" visualId="components-check-in-form-tsx-p-114-44" className="mt-0.5 text-xs text-muted-foreground">{prompt.definition}</VisualElement>}
                    </VisualElement>
                    {gap >= 2 && (
                      <VisualElement as="span" visualId="components-check-in-form-tsx-span-117-22" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning-subtle px-2 py-0.5 text-[11px] font-semibold text-warning">
                        <AlertTriangle className="size-3" /> {gap}-point gap
                      </VisualElement>
                    )}
                  </VisualElement>

                  {group.section === 'Question' ? (
                    <VisualElement as="div" visualId="components-check-in-form-tsx-div-124-20" className="mt-3 grid gap-2 md:grid-cols-2">
                      <VisualElement as="div" visualId="components-check-in-form-tsx-div-125-22">
                        <VisualElement as="div" visualId="components-check-in-form-tsx-div-126-24" className="mb-1 text-xs font-semibold text-muted-foreground">{themLabel}</VisualElement>
                        <VisualElement as="p" visualId="components-check-in-form-tsx-p-127-24" className="min-h-[3.5rem] whitespace-pre-wrap rounded-lg border border-dashed border-border bg-background p-2 text-sm">
                          {theirComment || <VisualElement as="span" visualId="components-check-in-form-tsx-span-128-43" className="text-muted-foreground">No answer yet</VisualElement>}
                        </VisualElement>
                      </VisualElement>
                      <VisualElement as="div" visualId="components-check-in-form-tsx-div-131-22">
                        <VisualElement as="div" visualId="components-check-in-form-tsx-div-132-24" className="mb-1 text-xs font-semibold text-muted-foreground">{meLabel}</VisualElement>
                        <VisualElement as={Textarea} aria-label="No answer yet" visualId="components-check-in-form-tsx-Textarea-133-24"
                          rows={2}
                          defaultValue={myComment}
                          disabled={!editable}
                          placeholder={mode === 'employee' ? 'Your answer' : 'Your note on this'}
                          onBlur={e => {
                            const next = e.target.value.trim();
                            if (next === myComment) return;
                            onSave(
                              mode === 'employee'
                                ? { promptId: prompt.id, employeeComment: next }
                                : { promptId: prompt.id, supervisorComment: next },
                            );
                          }}
                        />
                      </VisualElement>
                    </VisualElement>
                  ) : (
                    <VisualElement as="div" visualId="components-check-in-form-tsx-div-151-20" className="mt-3 grid gap-3 md:grid-cols-2">
                      <VisualElement as="div" visualId="components-check-in-form-tsx-div-152-22">
                        <VisualElement as="div" visualId="components-check-in-form-tsx-div-153-24" className="mb-1 text-xs font-semibold text-muted-foreground">{themLabel}</VisualElement>
                        {theirs ? (
                          <VisualScope visualId="components-check-in-form-tsx-Rating-155-26"><Rating value={theirs} readOnly /></VisualScope>
                        ) : (
                          <VisualElement as="p" visualId="components-check-in-form-tsx-p-157-26" className="text-xs text-muted-foreground">Not rated yet</VisualElement>
                        )}
                      </VisualElement>
                      <VisualElement as="div" visualId="components-check-in-form-tsx-div-160-22">
                        <VisualElement as="div" visualId="components-check-in-form-tsx-div-161-24" className="mb-1 text-xs font-semibold text-muted-foreground">{meLabel}</VisualElement>
                        <VisualScope visualId="components-check-in-form-tsx-Rating-162-24"><Rating
                          value={mine}
                          disabled={!editable}
                          onChange={n =>
                            onSave(
                              mode === 'employee'
                                ? { promptId: prompt.id, employeeRating: n }
                                : { promptId: prompt.id, supervisorRating: n },
                            )
                          }
                        /></VisualScope>
                      </VisualElement>
                    </VisualElement>
                  )}
                </VisualElement>
              );
            })}
          </VisualElement>
        </VisualElement>
      ))}
    </VisualElement>
  );
}
