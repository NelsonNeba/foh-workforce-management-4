import { VisualElement, VisualScope } from '../../components/visual-content';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ArrowLeft, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { Textarea } from '@project/components/ui/textarea';
import { RouteError, PageSkeleton, PageHeader, Pill } from '../../components/bits';
import { CheckInForm } from '../../components/check-in-form';
import {
  addShiftNote,
  getAppraisalDetail,
  saveCheckInAnswer,
  saveGoal,
  saveManagerReview,
  saveRating,
  saveStationSignoff,
} from '../../lib/roster.functions';
import { GOAL_MARKS, SHIFT_NOTE_KINDS, STATIONS, STATION_LEVELS, needsSecondReviewer } from '../../lib/appraisal';
import { CATEGORY_DEFINITIONS, anchorFor, groupCriteria, levelsFor } from '../../lib/appraisal-criteria';
import { todayIso } from '../../lib/rota';
import { VENUE_NAME, niceDate } from '../../lib/venue';
import { FormSection, PdfButton, ReviewSteps, SignOff } from '../../components/appraisal-parts';

const detailQuery = (id: string) => ({
  queryKey: ['appraisal', id] as const,
  queryFn: () => getAppraisalDetail({ data: { id } }),
});

export const Route = createFileRoute('/_app/appraisals/$id')({
  loader: ({ context, params }) => context.queryClient.ensureQueryData(detailQuery(params.id)),
  head: () => ({ meta: [{ title: 'Appraisal · Onelife Kitchen & Cafe' }] }),
  pendingComponent: PageSkeleton,
  errorComponent: RouteError,
  component: AppraisalDetail,
});

const TONE_TEXT: Record<string, string> = {
  good: 'text-success',
  warn: 'text-warning',
  bad: 'text-danger',
};

type CriterionView = { id: string; criterion: string; category: string; order: number; anchors: string[] };
type RatingView = { id: string; criterionId: string; level: string; comment: string };

/**
 * The assessment in six categories, each criterion answered by picking one of its anchors. The anchor statement
 * is the answer; the level behind it only exists so the overall can be worked out from the answers.
 */
function CriteriaSection({
  criteria,
  ratings,
  onRate,
}: {
  criteria: CriterionView[];
  ratings: RatingView[];
  onRate: (criterionId: string, level: string, comment: string, id?: string) => void;
}) {
  const byCriterion = new Map(ratings.map(r => [r.criterionId, r]));
  return (
    <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-65-4" className="space-y-5">
      {groupCriteria(criteria).map(group => (
        <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-67-8" visualInstance={group.category} key={group.category}>
          <VisualElement as="h3" visualId="routes--app-appraisals--id-tsx-h3-68-10" className="text-xs uppercase tracking-wide text-muted-foreground">{group.category}</VisualElement>
          {CATEGORY_DEFINITIONS[group.category] && (
            <VisualElement as="p" visualId="routes--app-appraisals--id-tsx-p-70-12" className="mb-2 text-xs text-muted-foreground">{CATEGORY_DEFINITIONS[group.category]}</VisualElement>
          )}
          <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-72-10" className="space-y-2">
            {group.items.map(criterion => {
              const rating = byCriterion.get(criterion.id);
              const levels = levelsFor(criterion.anchors);
              return (
                <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-77-16" visualInstance={criterion.id} key={criterion.id} className="rounded-lg border border-border bg-card p-3">
                  <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-78-18" className="text-sm font-semibold">{criterion.criterion}</VisualElement>
                  <Select
                    value={rating?.level || 'none'}
                    onValueChange={value => {
                      if (value === 'none') return;
                      onRate(criterion.id, value, rating?.comment ?? '', rating?.id);
                    }}
                  >
                    <SelectTrigger className="mt-2 w-full" aria-label="Choose the answer that fits">
                      <SelectValue placeholder="Choose the answer that fits" />
                    </SelectTrigger>
                    <SelectContent className="max-w-[44rem]">
                      <SelectItem value="none">Not answered</SelectItem>
                      {levels.map((level, index) => (
                        <SelectItem key={level} value={level}>
                          {criterion.anchors[index] ?? level}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {rating?.level && (
                    <VisualElement as="p" visualId="routes--app-appraisals--id-tsx-p-99-20" className="mt-1 text-xs text-muted-foreground">{anchorFor(criterion, rating.level)}</VisualElement>
                  )}
                  <VisualElement as={Input} type="text" autoComplete="off" aria-label="Evidence or example (optional)" visualId="routes--app-appraisals--id-tsx-Input-101-18"
                    className="mt-2"
                    defaultValue={rating?.comment ?? ''}
                    placeholder="Evidence or example (optional)"
                    onBlur={e => {
                      const next = e.target.value.trim();
                      if (!rating?.level || next === rating.comment) return;
                      onRate(criterion.id, rating.level, next, rating.id);
                    }}
                  />
                </VisualElement>
              );
            })}
          </VisualElement>
        </VisualElement>
      ))}
    </VisualElement>
  );
}

/** One row of the evidence panel. A measure with no value says so rather than showing a zero. */
function Measure({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'good' | 'warn' | 'bad';
}) {
  return (
    <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-134-4" className="rounded-lg border border-border bg-card p-3">
      <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-135-6" className="text-xs uppercase tracking-wide text-muted-foreground">{label}</VisualElement>
      <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-136-6" className={`mt-1 text-xl font-semibold tabular-nums ${tone ? TONE_TEXT[tone] : ''}`}>{value}</VisualElement>
      {hint && <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-137-15" className="text-xs text-muted-foreground">{hint}</VisualElement>}
    </VisualElement>
  );
}

function AppraisalDetail() {
  const { id } = Route.useParams();
  const { data } = useSuspenseQuery(detailQuery(id));
  const queryClient = useQueryClient();
  const { appraisal, person, evidence, reviewerName } = data;

  const [goalMark, setGoalMark] = useState(appraisal.goalMark);
  const [strengths, setStrengths] = useState(appraisal.strengths);
  const [development, setDevelopment] = useState(appraisal.development);
  const [second, setSecond] = useState(appraisal.secondReviewerId || 'none');
  const [accomplishments, setAccomplishments] = useState(appraisal.accomplishments);

  const [goalTitle, setGoalTitle] = useState('');
  const [goalDue, setGoalDue] = useState('');
  const [station, setStation] = useState<string>(STATIONS[0]);
  const [level, setLevel] = useState<string>(STATION_LEVELS[1]);
  const [noteKind, setNoteKind] = useState<string>(SHIFT_NOTE_KINDS[0]);
  const [noteDate, setNoteDate] = useState(todayIso());
  const [noteMinutes, setNoteMinutes] = useState('');
  const [noteText, setNoteText] = useState('');

  useEffect(() => {
    setGoalMark(appraisal.goalMark);
    setStrengths(appraisal.strengths);
    setDevelopment(appraisal.development);
    setSecond(appraisal.secondReviewerId || 'none');
    setAccomplishments(appraisal.accomplishments);
  }, [
    appraisal.id,
    appraisal.band,
    appraisal.goalMark,
    appraisal.strengths,
    appraisal.development,
    appraisal.secondReviewerId,
    appraisal.accomplishments,
  ]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['appraisal', id] });
    queryClient.invalidateQueries({ queryKey: ['appraisals'] });
  };

  const save = useMutation({
    mutationFn: (status?: 'Discussed') =>
      saveManagerReview({
        data: {
          id,
          goalMark,
          strengths,
          development,
          secondReviewerId: second === 'none' ? undefined : second,
          accomplishments,
          ...(status ? { status, discussedOn: todayIso() } : {}),
        },
      }),
    onSuccess: (res, status) => {
      toast.success(
        status === 'Discussed'
          ? `Marked as discussed. Overall: ${res.band} (${res.average.toFixed(2)}).`
          : `Review saved. Overall: ${res.band} (${res.average.toFixed(2)}).`,
      );
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rate = useMutation({
    mutationFn: (vars: { criterionId: string; level: string; comment: string; id?: string }) =>
      saveRating({
        data: {
          appraisalId: id,
          staffId: person.id,
          criterionId: vars.criterionId,
          level: vars.level,
          comment: vars.comment,
          id: vars.id,
        },
      }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  const checkIn = useMutation({
    mutationFn: (patch: {
      promptId: string;
      employeeRating?: number;
      supervisorRating?: number;
      employeeComment?: string;
      supervisorComment?: string;
    }) => saveCheckInAnswer({ data: { appraisalId: id, ...patch } }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  const addGoal = useMutation({
    mutationFn: () =>
      saveGoal({ data: { appraisalId: id, staffId: person.id, title: goalTitle.trim(), dueDate: goalDue || undefined } }),
    onSuccess: () => {
      setGoalTitle('');
      setGoalDue('');
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const markGoal = useMutation({
    mutationFn: (vars: { goalId: string; title: string; dueDate: string; status: 'Open' | 'Done' | 'Dropped' }) =>
      saveGoal({
        data: {
          id: vars.goalId,
          appraisalId: id,
          staffId: person.id,
          title: vars.title,
          dueDate: vars.dueDate,
          status: vars.status,
        },
      }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  const addSignoff = useMutation({
    mutationFn: () =>
      saveStationSignoff({
        data: { staffId: person.id, station, level: level as 'Training' | 'Signed off' | 'Can train others' },
      }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  const addNote = useMutation({
    mutationFn: () =>
      addShiftNote({
        data: {
          staffId: person.id,
          kind: noteKind as 'Late arrival' | 'No-show' | 'Praise' | 'Complaint' | 'Extra mile',
          date: noteDate,
          minutes: noteMinutes ? Number(noteMinutes) : undefined,
          note: noteText || undefined,
        },
      }),
    onSuccess: () => {
      setNoteText('');
      setNoteMinutes('');
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const busy = save.isPending;
  const certTone =
    evidence.certDaysLeft === null
      ? undefined
      : evidence.certDaysLeft < 0
        ? 'bad'
        : evidence.certDaysLeft < 30
          ? 'warn'
          : 'good';
  const needsSecond = needsSecondReviewer(data.overall.band);

  const isCheckIn = appraisal.kind === '90-day' || appraisal.kind === 'Probation';
  const summaryDone = [strengths, development, accomplishments].filter(t => t.trim()).length;
  const bandTone =
    data.overall.band === 'Excellent' || data.overall.band === 'Good'
      ? 'good'
      : data.overall.band === 'Adequate'
        ? 'warn'
        : data.overall.band
          ? 'bad'
          : 'muted';

  return (
    <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-314-4" className="pb-24">
      <Link
        to="/appraisals"
        className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> All appraisals
      </Link>

      <VisualScope visualId="routes--app-appraisals--id-tsx-PageHeader-322-6"><PageHeader
        title={person.name}
        subtitle={`${isCheckIn ? `${appraisal.kind === '90-day' ? '30/60/90 day check-in' : 'Probation check-in'}` : `${appraisal.kind || 'Annual'} appraisal`} · ${niceDate(appraisal.periodFrom)} – ${niceDate(appraisal.periodTo)} · ${VENUE_NAME}`}
        actions={<VisualScope visualId="routes--app-appraisals--id-tsx-PdfButton-325-17"><PdfButton appraisalId={appraisal.id} /></VisualScope>}
      /></VisualScope>

      <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-328-6" className="mb-5 rounded-xl border border-border bg-card p-4">
        <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-329-8" className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <VisualElement as="span" visualId="routes--app-appraisals--id-tsx-span-330-10">
            <VisualElement as="span" visualId="routes--app-appraisals--id-tsx-span-331-12" className="text-muted-foreground">Reviewer</VisualElement>{' '}
            <VisualElement as="strong" visualId="routes--app-appraisals--id-tsx-strong-332-12" className="font-semibold">{reviewerName || 'Not set'}</VisualElement>
          </VisualElement>
          {person.role && (
            <VisualElement as="span" visualId="routes--app-appraisals--id-tsx-span-335-12">
              <VisualElement as="span" visualId="routes--app-appraisals--id-tsx-span-336-14" className="text-muted-foreground">Role</VisualElement> <VisualElement as="strong" visualId="routes--app-appraisals--id-tsx-strong-336-66" className="font-semibold">{person.role}</VisualElement>
            </VisualElement>
          )}
          {person.hireDate && (
            <VisualElement as="span" visualId="routes--app-appraisals--id-tsx-span-340-12">
              <VisualElement as="span" visualId="routes--app-appraisals--id-tsx-span-341-14" className="text-muted-foreground">Hired</VisualElement>{' '}
              <VisualElement as="strong" visualId="routes--app-appraisals--id-tsx-strong-342-14" className="font-semibold">{niceDate(person.hireDate)}</VisualElement>
            </VisualElement>
          )}
          {appraisal.acknowledgeNote.startsWith('Disagrees') && <VisualScope visualId="routes--app-appraisals--id-tsx-Pill-345-64"><Pill tone="bad">Disagreed</Pill></VisualScope>}
        </VisualElement>
        <VisualScope visualId="routes--app-appraisals--id-tsx-ReviewSteps-347-8"><ReviewSteps status={appraisal.status} /></VisualScope>
      </VisualElement>

      <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-350-6" className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-351-8" className="space-y-4">
          {isCheckIn ? (
            <VisualScope visualId="routes--app-appraisals--id-tsx-FormSection-353-12"><FormSection
              number={1}
              title="Check-in"
              status={`${data.answers.filter(a => a.supervisorRating || a.supervisorComment.trim()).length} of ${data.prompts.length} answered by you`}
            >
              <VisualElement as="p" visualId="routes--app-appraisals--id-tsx-p-358-14" className="text-xs text-muted-foreground">
                The employee&apos;s answer sits beside yours. A highlighted gap of 2 or more points is worth talking through.
              </VisualElement>
              <VisualScope visualId="routes--app-appraisals--id-tsx-CheckInForm-361-14"><CheckInForm
                mode="supervisor"
                editable
                prompts={data.prompts}
                answers={data.answers}
                onSave={patch => checkIn.mutate(patch)}
              /></VisualScope>
            </FormSection></VisualScope>
          ) : (
            <>
              <VisualScope visualId="routes--app-appraisals--id-tsx-FormSection-371-14"><FormSection
                number={1}
                title="Performance ratings"
                status={`${data.summary.rated} of ${data.summary.of} answered`}
                done={data.summary.of > 0 && data.summary.rated === data.summary.of}
              >
                <VisualScope visualId="routes--app-appraisals--id-tsx-CriteriaSection-377-16"><CriteriaSection
                  criteria={data.criteria}
                  ratings={data.ratings}
                  onRate={(criterionId, level, comment, ratingId) =>
                    rate.mutate({ criterionId, level, comment, id: ratingId })
                  }
                /></VisualScope>
                <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-384-16" className="flex flex-wrap items-center gap-3 rounded-xl bg-accent/60 p-4">
                  <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-385-18">
                    <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-386-20" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Overall job performance
                    </VisualElement>
                    <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-389-20" className="mt-1 flex items-baseline gap-2">
                      <VisualScope visualId="routes--app-appraisals--id-tsx-Pill-390-22"><Pill tone={bandTone}>{data.overall.band || 'Not rated yet'}</Pill></VisualScope>
                      {data.overall.complete && (
                        <VisualElement as="span" visualId="routes--app-appraisals--id-tsx-span-392-24" className="text-2xl font-semibold tabular-nums">{data.overall.average.toFixed(1)}</VisualElement>
                      )}
                    </VisualElement>
                  </VisualElement>
                  <VisualElement as="p" visualId="routes--app-appraisals--id-tsx-p-396-18" className="basis-full text-xs text-muted-foreground">
                    {data.overall.complete
                      ? `Worked out from ${data.overall.rated} answers.`
                      : `Appears once all answers are in (${data.overall.rated} of ${data.overall.of}).`}{' '}
                    Excellent 4.5+ · Good 3.5+ · Adequate 2.5+ · Unsatisfactory below.
                  </VisualElement>
                </VisualElement>
                {needsSecond && (
                  <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-404-18">
                    <VisualElement as={Label} visualId="routes--app-appraisals--id-tsx-Label-405-20" htmlFor="second">Second reviewer (required)</VisualElement>
                    <Select value={second} onValueChange={setSecond}>
                      <SelectTrigger id="second" aria-label="Pick a manager">
                        <SelectValue placeholder="Pick a manager" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Not set</SelectItem>
                        {data.managers
                          .filter(m => m.id !== appraisal.reviewerId)
                          .map(m => (
                            <SelectItem key={m.id} value={m.id}>
                              {m.name}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    <VisualElement as="p" visualId="routes--app-appraisals--id-tsx-p-421-20" className="mt-1 text-xs text-muted-foreground">
                      An Excellent or an Unsatisfactory is not one manager&apos;s call.
                    </VisualElement>
                  </VisualElement>
                )}
              </FormSection></VisualScope>

              <VisualScope visualId="routes--app-appraisals--id-tsx-FormSection-428-14"><FormSection number={2} title="Summary" status={`${summaryDone} of 3 written`} done={summaryDone === 3}>
                <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-429-16">
                  <VisualElement as={Label} visualId="routes--app-appraisals--id-tsx-Label-430-18" htmlFor="strengths">What are the employee&rsquo;s outstanding and strongest points?</VisualElement>
                  <VisualElement as={Textarea} aria-label="What they do well, with an example" visualId="routes--app-appraisals--id-tsx-Textarea-431-18"
                    id="strengths"
                    rows={3}
                    value={strengths}
                    onChange={e => setStrengths(e.target.value)}
                    placeholder="What they do well, with an example"
                  />
                </VisualElement>
                <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-439-16">
                  <VisualElement as={Label} visualId="routes--app-appraisals--id-tsx-Label-440-18" htmlFor="development">
                    What are the employee&rsquo;s most serious shortcomings and weaknesses and what is being done to improve
                    them?
                  </VisualElement>
                  <VisualElement as={Textarea} aria-label="What needs to change, and the plan" visualId="routes--app-appraisals--id-tsx-Textarea-444-18"
                    id="development"
                    rows={3}
                    value={development}
                    onChange={e => setDevelopment(e.target.value)}
                    placeholder="What needs to change, and the plan"
                  />
                </VisualElement>
                <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-452-16">
                  <VisualElement as={Label} visualId="routes--app-appraisals--id-tsx-Label-453-18" htmlFor="accomplishments">
                    List specific accomplishments and progress since last review (or date of employment, if new employee):
                  </VisualElement>
                  <VisualElement as={Textarea} aria-label="What they actually delivered" visualId="routes--app-appraisals--id-tsx-Textarea-456-18"
                    id="accomplishments"
                    rows={3}
                    value={accomplishments}
                    onChange={e => setAccomplishments(e.target.value)}
                    placeholder="What they actually delivered"
                  />
                </VisualElement>
              </FormSection></VisualScope>

              <VisualScope visualId="routes--app-appraisals--id-tsx-FormSection-466-14"><FormSection
                number={3}
                title="Objectives for the next 12 months"
                status={`${data.goals.length} agreed`}
                done={data.goals.length > 0}
              >
                <VisualElement as="p" visualId="routes--app-appraisals--id-tsx-p-472-16" className="text-xs text-muted-foreground">To be completed by supervisor and employee jointly.</VisualElement>

                {appraisal.proposedGoals && (
                  <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-475-18" className="rounded-lg border border-dashed border-border p-2">
                    <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-476-20" className="text-xs uppercase tracking-wide text-muted-foreground">Proposed by {person.name}</VisualElement>
                    <VisualElement as="p" visualId="routes--app-appraisals--id-tsx-p-477-20" className="whitespace-pre-wrap text-sm">{appraisal.proposedGoals}</VisualElement>
                    <VisualElement as={Button} visualId="routes--app-appraisals--id-tsx-Button-478-20"
                      size="sm"
                      variant="outline"
                      className="mt-2"
                      onClick={() =>
                        setGoalTitle(
                          appraisal.proposedGoals
                            .split(String.fromCharCode(10))[0]
                            .replace(/^[-\s]+/, '')
                            .trim(),
                        )
                      }
                    >
                      Use the first line as an objective
                    </VisualElement>
                  </VisualElement>
                )}

                {data.goals.length ? (
                  <VisualElement as="ul" visualId="routes--app-appraisals--id-tsx-ul-497-18" className="space-y-2 text-sm">
                    {data.goals.map(g => (
                      <VisualElement as="li" visualId="routes--app-appraisals--id-tsx-li-499-22" visualInstance={g.id} key={g.id} className="flex flex-wrap items-center justify-between gap-2">
                        <VisualElement as="span" visualId="routes--app-appraisals--id-tsx-span-500-24" className={g.status === 'Dropped' ? 'text-muted-foreground line-through' : ''}>{g.title}</VisualElement>
                        <VisualElement as="span" visualId="routes--app-appraisals--id-tsx-span-501-24" className="flex items-center gap-2 text-xs text-muted-foreground">
                          {g.dueDate ? `due ${niceDate(g.dueDate)}` : 'no date'}
                          <VisualScope visualId="routes--app-appraisals--id-tsx-Pill-503-26"><Pill tone={g.status === 'Done' ? 'good' : g.status === 'Dropped' ? 'muted' : 'warn'}>
                            {g.status}
                          </Pill></VisualScope>
                          <VisualElement as={Button} visualId="routes--app-appraisals--id-tsx-Button-506-26"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              markGoal.mutate({
                                goalId: g.id,
                                title: g.title,
                                dueDate: g.dueDate,
                                status: g.status === 'Done' ? 'Open' : 'Done',
                              })
                            }
                          >
                            {g.status === 'Done' ? 'Reopen' : 'Mark done'}
                          </VisualElement>
                        </VisualElement>
                      </VisualElement>
                    ))}
                  </VisualElement>
                ) : (
                  <VisualElement as="p" visualId="routes--app-appraisals--id-tsx-p-525-18" className="text-xs text-muted-foreground">No agreed objectives yet.</VisualElement>
                )}

                <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-528-16" className="flex flex-wrap items-end gap-2">
                  <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-529-18" className="min-w-[10rem] flex-1">
                    <VisualElement as={Label} visualId="routes--app-appraisals--id-tsx-Label-530-20" htmlFor="goal">New objective</VisualElement>
                    <VisualElement as={Input} type="text" autoComplete="off" aria-label="New objective" visualId="routes--app-appraisals--id-tsx-Input-531-20"
                      id="goal"
                      value={goalTitle}
                      onChange={e => setGoalTitle(e.target.value)}
                      placeholder="e.g. sign off on bar alone"
                    />
                  </VisualElement>
                  <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-538-18">
                    <VisualElement as={Label} visualId="routes--app-appraisals--id-tsx-Label-539-20" htmlFor="goaldue">Due</VisualElement>
                    <VisualElement as={Input} autoComplete="off" aria-label="Due" visualId="routes--app-appraisals--id-tsx-Input-540-20" id="goaldue" type="date" value={goalDue} onChange={e => setGoalDue(e.target.value)} />
                  </VisualElement>
                  <VisualElement as={Button} visualId="routes--app-appraisals--id-tsx-Button-542-18"
                    size="sm"
                    onClick={() => addGoal.mutate()}
                    disabled={addGoal.isPending || goalTitle.trim().length < 2}
                  >
                    Add
                  </VisualElement>
                </VisualElement>

                <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-551-16">
                  <VisualElement as={Label} visualId="routes--app-appraisals--id-tsx-Label-552-18" htmlFor="goals">Last cycle&apos;s objectives</VisualElement>
                  <Select value={goalMark || 'none'} onValueChange={v => setGoalMark(v === 'none' ? '' : v)}>
                    <SelectTrigger id="goals" aria-label="Not decided">
                      <SelectValue placeholder="Not decided" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Not decided</SelectItem>
                      {GOAL_MARKS.map(m => (
                        <SelectItem key={m} value={m}>
                          {m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </VisualElement>
              </FormSection></VisualScope>
            </>
          )}

          <VisualScope visualId="routes--app-appraisals--id-tsx-FormSection-571-10"><FormSection number={isCheckIn ? 2 : 4} title="Sign-off" done={appraisal.status === 'Acknowledged'}>
            <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-572-12" className="grid gap-3 sm:grid-cols-2">
              <VisualScope visualId="routes--app-appraisals--id-tsx-SignOff-573-14"><SignOff role="Supervisor" name={reviewerName} date={niceDate(appraisal.discussedOn)} /></VisualScope>
              <VisualScope visualId="routes--app-appraisals--id-tsx-SignOff-574-14"><SignOff
                role="Employee"
                name={person.name}
                date={appraisal.status === 'Acknowledged' ? niceDate(appraisal.acknowledgedOn) : ''}
                note={appraisal.acknowledgeNote || undefined}
              /></VisualScope>
            </VisualElement>
            <VisualElement as="p" visualId="routes--app-appraisals--id-tsx-p-581-12" className="text-xs text-muted-foreground">
              The supervisor signs by pressing <VisualElement as="em" visualId="routes--app-appraisals--id-tsx-em-582-47">Mark as discussed</VisualElement> after the conversation. The employee then signs in
              My Shifts.
            </VisualElement>
          </FormSection></VisualScope>
        </VisualElement>

        <VisualElement as="aside" visualId="routes--app-appraisals--id-tsx-aside-588-8" className="space-y-4">
          <VisualElement as="section" visualId="routes--app-appraisals--id-tsx-section-589-10" className="rounded-xl border border-border bg-card p-3">
            <VisualElement as="h2" visualId="routes--app-appraisals--id-tsx-h2-590-12" className="mb-2 text-sm font-semibold">Evidence for this period</VisualElement>
            <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-591-12" className="grid grid-cols-2 gap-2">
              <VisualScope visualId="routes--app-appraisals--id-tsx-Measure-592-14"><Measure
                label="Worked days"
                value={String(evidence.workedDays)}
                hint={`of ${evidence.rosteredDays} rostered`}
              /></VisualScope>
              <VisualScope visualId="routes--app-appraisals--id-tsx-Measure-597-14"><Measure label="Hours on site" value={`${evidence.hours}h`} hint="including paid breaks" /></VisualScope>
              <VisualScope visualId="routes--app-appraisals--id-tsx-Measure-598-14"><Measure
                label="Sick"
                value={`${evidence.sickDays}d`}
                hint={`${evidence.sickSpells} spell${evidence.sickSpells === 1 ? '' : 's'}`}
                tone={evidence.sickDays > 0 ? 'warn' : undefined}
              /></VisualScope>
              <VisualScope visualId="routes--app-appraisals--id-tsx-Measure-604-14"><Measure
                label="Stations"
                value={evidence.stationsTotal ? `${evidence.stationsSignedOff}/${evidence.stationsTotal}` : 'None'}
                hint={evidence.stationsTotal ? 'signed off' : 'nothing signed off yet'}
                tone={evidence.stationsTotal && evidence.stationsSignedOff === evidence.stationsTotal ? 'good' : undefined}
              /></VisualScope>
              <VisualScope visualId="routes--app-appraisals--id-tsx-Measure-610-14"><Measure
                label="Late / no-show"
                value={`${evidence.lateArrivals} / ${evidence.noShows}`}
                hint={evidence.lateMinutes ? `${evidence.lateMinutes} min late in total` : 'nothing recorded'}
                tone={evidence.lateArrivals + evidence.noShows > 0 ? 'warn' : undefined}
              /></VisualScope>
              <VisualScope visualId="routes--app-appraisals--id-tsx-Measure-616-14"><Measure
                label="Guest moments"
                value={`${evidence.praise + evidence.extraMile} / ${evidence.complaints}`}
                hint="praise / complaints"
                tone={evidence.complaints > evidence.praise ? 'warn' : undefined}
              /></VisualScope>
              <VisualScope visualId="routes--app-appraisals--id-tsx-Measure-622-14"><Measure
                label="Covered for others"
                value={String(evidence.swapsGiven)}
                hint="shifts picked up"
                tone={evidence.swapsGiven ? 'good' : undefined}
              /></VisualScope>
              <VisualScope visualId="routes--app-appraisals--id-tsx-Measure-628-14"><Measure label="Swaps given away" value={String(evidence.swapsTaken)} hint="requests raised" /></VisualScope>
              <VisualScope visualId="routes--app-appraisals--id-tsx-Measure-629-14"><Measure
                label="Certificate"
                value={evidence.certExpiryDate || 'Not recorded'}
                hint={
                  evidence.certDaysLeft === null
                    ? 'no expiry on file'
                    : evidence.certDaysLeft < 0
                      ? `${Math.abs(evidence.certDaysLeft)} days expired`
                      : `${evidence.certDaysLeft} days left`
                }
                tone={certTone}
              /></VisualScope>
              <VisualScope visualId="routes--app-appraisals--id-tsx-Measure-641-14"><Measure
                label="Last cycle goals"
                value={evidence.goalsTotal ? `${evidence.goalsMet}/${evidence.goalsTotal}` : 'None'}
                hint={evidence.goalsTotal ? 'met' : 'no goals were set'}
              /></VisualScope>
            </VisualElement>

            {evidence.protectedKind && (
              <VisualElement as="p" visualId="routes--app-appraisals--id-tsx-p-649-14" className="mt-3 rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                Context: {evidence.protectedKind.toLowerCase()} leave of {evidence.protectedDays} day
                {evidence.protectedDays === 1 ? '' : 's'} in this period. An entitlement, not absence to be held against
                them.
              </VisualElement>
            )}
          </VisualElement>

          <VisualElement as="section" visualId="routes--app-appraisals--id-tsx-section-657-10">
            <VisualElement as="h2" visualId="routes--app-appraisals--id-tsx-h2-658-12" className="mb-2 text-sm font-semibold">Self review</VisualElement>
            <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-659-12" className="rounded-xl border border-border bg-card p-3 text-sm">
              {appraisal.selfReview ? (
                <>
                  <VisualElement as="p" visualId="routes--app-appraisals--id-tsx-p-662-18" className="whitespace-pre-wrap">{appraisal.selfReview}</VisualElement>
                  <VisualElement as="p" visualId="routes--app-appraisals--id-tsx-p-663-18" className="mt-2 text-xs text-muted-foreground">
                    Submitted {niceDate(appraisal.selfSubmitted) || 'without a date'}
                  </VisualElement>
                </>
              ) : (
                <VisualElement as="p" visualId="routes--app-appraisals--id-tsx-p-668-16" className="text-muted-foreground">Not written yet.</VisualElement>
              )}
            </VisualElement>
          </VisualElement>

          <VisualScope visualId="routes--app-appraisals--id-tsx-FormSection-673-10"><FormSection title="Stations" status={`${data.stations.length} signed off`} defaultOpen={false}>
            <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-674-12" className="rounded-lg border border-border bg-card p-3 text-sm">
              {data.stations.length ? (
                <VisualElement as="ul" visualId="routes--app-appraisals--id-tsx-ul-676-16" className="mb-3 space-y-1.5">
                  {data.stations.map(s => (
                    <VisualElement as="li" visualId="routes--app-appraisals--id-tsx-li-678-20" visualInstance={s.id} key={s.id} className="flex items-center justify-between gap-2">
                      <VisualElement as="span" visualId="routes--app-appraisals--id-tsx-span-679-22">{s.station}</VisualElement>
                      <VisualElement as="span" visualId="routes--app-appraisals--id-tsx-span-680-22" className="text-xs text-muted-foreground">
                        {s.level} · {niceDate(s.assessedOn) || 'no date'}
                      </VisualElement>
                    </VisualElement>
                  ))}
                </VisualElement>
              ) : (
                <VisualElement as="p" visualId="routes--app-appraisals--id-tsx-p-687-16" className="mb-3 text-muted-foreground">Nothing signed off yet.</VisualElement>
              )}
              <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-689-14" className="flex flex-wrap items-end gap-2">
                <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-690-16" className="min-w-[12rem] flex-1">
                  <VisualElement as={Label} visualId="routes--app-appraisals--id-tsx-Label-691-18">Station</VisualElement>
                  <Select value={station} onValueChange={setStation}>
                    <SelectTrigger aria-label="Station">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STATIONS.map(s => (
                        <SelectItem key={s} value={s}>
                          {s}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </VisualElement>
                <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-705-16">
                  <VisualElement as={Label} visualId="routes--app-appraisals--id-tsx-Label-706-18">Level</VisualElement>
                  <Select value={level} onValueChange={setLevel}>
                    <SelectTrigger aria-label="Level" className="w-40">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STATION_LEVELS.map(l => (
                        <SelectItem key={l} value={l}>
                          {l}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </VisualElement>
                <VisualElement as={Button} visualId="routes--app-appraisals--id-tsx-Button-720-16" size="sm" onClick={() => addSignoff.mutate()} disabled={addSignoff.isPending}>
                  <Plus className="size-4" /> Sign off
                </VisualElement>
              </VisualElement>
            </VisualElement>
          </FormSection></VisualScope>

          <VisualScope visualId="routes--app-appraisals--id-tsx-FormSection-727-10"><FormSection title="Shift notes" status={`${data.shiftNotes.length} this period`} defaultOpen={false}>
            <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-728-12" className="rounded-lg border border-border bg-card p-3 text-sm">
              {data.shiftNotes.length ? (
                <VisualElement as="ul" visualId="routes--app-appraisals--id-tsx-ul-730-16" className="mb-3 space-y-1.5">
                  {data.shiftNotes.slice(0, 8).map(n => (
                    <VisualElement as="li" visualId="routes--app-appraisals--id-tsx-li-732-20" visualInstance={n.id} key={n.id} className="flex items-start justify-between gap-2">
                      <VisualElement as="span" visualId="routes--app-appraisals--id-tsx-span-733-22">
                        {n.kind}
                        {n.minutes ? ` · ${n.minutes} min` : ''}
                        {n.note ? ` · ${n.note}` : ''}
                      </VisualElement>
                      <VisualElement as="span" visualId="routes--app-appraisals--id-tsx-span-738-22" className="shrink-0 text-xs text-muted-foreground">{niceDate(n.date)}</VisualElement>
                    </VisualElement>
                  ))}
                </VisualElement>
              ) : (
                <VisualElement as="p" visualId="routes--app-appraisals--id-tsx-p-743-16" className="mb-3 text-muted-foreground">Nothing logged for this period.</VisualElement>
              )}
              <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-745-14" className="flex flex-wrap items-end gap-2">
                <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-746-16">
                  <VisualElement as={Label} visualId="routes--app-appraisals--id-tsx-Label-747-18">Kind</VisualElement>
                  <Select value={noteKind} onValueChange={setNoteKind}>
                    <SelectTrigger aria-label="Kind" className="w-40">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SHIFT_NOTE_KINDS.map(k => (
                        <SelectItem key={k} value={k}>
                          {k}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </VisualElement>
                <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-761-16">
                  <VisualElement as={Label} visualId="routes--app-appraisals--id-tsx-Label-762-18">Date</VisualElement>
                  <VisualElement as={Input} autoComplete="off" aria-label="Date" visualId="routes--app-appraisals--id-tsx-Input-763-18" type="date" value={noteDate} onChange={e => setNoteDate(e.target.value)} className="w-40" />
                </VisualElement>
                {noteKind === 'Late arrival' && (
                  <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-766-18">
                    <VisualElement as={Label} visualId="routes--app-appraisals--id-tsx-Label-767-20">Minutes</VisualElement>
                    <VisualElement as={Input} type="number" autoComplete="off" aria-label="Minutes" visualId="routes--app-appraisals--id-tsx-Input-768-20"
                      value={noteMinutes}
                      onChange={e => setNoteMinutes(e.target.value)}
                      inputMode="numeric"
                      className="w-20"
                    />
                  </VisualElement>
                )}
                <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-776-16" className="min-w-[10rem] flex-1">
                  <VisualElement as={Label} visualId="routes--app-appraisals--id-tsx-Label-777-18">Note</VisualElement>
                  <VisualElement as={Input} type="text" autoComplete="off" aria-label="Note" visualId="routes--app-appraisals--id-tsx-Input-778-18" value={noteText} onChange={e => setNoteText(e.target.value)} placeholder="one line, factual" />
                </VisualElement>
                <VisualElement as={Button} visualId="routes--app-appraisals--id-tsx-Button-780-16" size="sm" onClick={() => addNote.mutate()} disabled={addNote.isPending}>
                  <Plus className="size-4" /> Log
                </VisualElement>
              </VisualElement>
            </VisualElement>
          </FormSection></VisualScope>
        </VisualElement>
      </VisualElement>

      <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-789-6" className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 backdrop-blur print:hidden">
        <VisualElement as="div" visualId="routes--app-appraisals--id-tsx-div-790-8" className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-3">
          <VisualElement as="span" visualId="routes--app-appraisals--id-tsx-span-791-10" className="mr-auto hidden text-xs text-muted-foreground sm:block">
            {busy
              ? 'Saving…'
              : save.isSuccess
                ? 'All changes saved'
                : isCheckIn
                  ? 'Check-in answers save as you go'
                  : 'Ratings save as you go · press Save for the written parts'}
          </VisualElement>
          {!isCheckIn && (
            <VisualElement as={Button} visualId="routes--app-appraisals--id-tsx-Button-801-12" className="flex-1 sm:flex-none" variant="outline" onClick={() => save.mutate(undefined)} disabled={busy}>
              {busy ? 'Saving…' : 'Save draft'}
            </VisualElement>
          )}
          <VisualElement as={Button} visualId="routes--app-appraisals--id-tsx-Button-805-10"
            className="flex-1 sm:flex-none"
            onClick={() => save.mutate('Discussed')}
            disabled={busy || appraisal.status === 'Acknowledged'}
          >
            Mark as discussed
          </VisualElement>
        </VisualElement>
      </VisualElement>
    </VisualElement>
  );
}
