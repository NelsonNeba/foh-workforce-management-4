import { VisualElement, VisualScope } from '../../components/visual-content';
import { createFileRoute, Link, useBlocker } from '@tanstack/react-router';
import { useState, useMemo, useEffect, useRef } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@project/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@project/components/ui/alert-dialog';
import { Settings, Maximize, Minimize, Undo2, Redo2 } from 'lucide-react';
import { toast } from 'sonner';
import { RouteMonthNav, PageSkeleton, RouteError } from '../../components/bits';
import { draftIssues, buildDraft, type Issue, type Opts } from '../../lib/draft';
import { DraftPreview, DraftPicker } from '../../components/draft-preview';
import { absenceOn, addDays, mondayOf, monthDays, shortDate, sortStaff, todayIso, weeksTouching } from '../../lib/rota';
import { z } from 'zod';
import { monthQuery, useMonthRota, useRosterMutation } from '../../lib/queries';
import { saveEntries } from '../../lib/roster.functions';

type ApplyPayload = { entries: { staffId: string; date: string; code: string }[] };

export const Route = createFileRoute('/_app/auto-schedule')({
  validateSearch: z.object({ month: z.string().optional() }),
  loaderDeps: ({ search }) => ({ ym: search.month ?? todayIso().slice(0, 7) }),
  loader: ({ context, deps }) => context.queryClient.query(monthQuery(deps.ym)),
  head: () => ({ meta: [{ title: 'Auto-schedule · D3 FOH' }] }),
  pendingComponent: PageSkeleton,
  errorComponent: RouteError,
  component: AutoSchedulePage,
});

function AutoSchedulePage() {
  const { month } = Route.useSearch();
  const ym = month ?? todayIso().slice(0, 7);
  return <VisualScope visualId="routes--app-auto-schedule-tsx-Editor-29-9" key={ym} visualInstance={ym}><Editor key={ym} ym={ym} /></VisualScope>;
}
const pill =
  'inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full px-2 text-xs font-semibold hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground disabled:opacity-40 sm:px-3 [@media(pointer:fine)_and_(min-width:640px)]:min-h-9';
const row = 'flex flex-wrap items-center gap-1';
const sheet =
  'max-h-[85dvh] overflow-auto text-sm max-sm:inset-x-0 max-sm:bottom-0 max-sm:top-auto max-sm:w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none';
type Edits = Map<string, string>;
function Editor({ ym }: { ym: string }) {
  const { data } = useMonthRota(ym);
  const mDays = monthDays(ym);
  const weekOptions = weeksTouching(mDays);
  const [o, setOState] = useState<Opts>({
    mode: 'month',
    weekStart: weekOptions[1] ?? weekOptions[0],
    rotation: 1,
    // Anchoring the rotation to a fixed date silently skewed every month generated after it;
    // the anchor belongs to the current week unless the manager picks another.
    patternStart: mondayOf(todayIso()),
    enforce: true,
  });
  /** staffId|date -> code. Manual edits on top of the generated draft. */
  const [edits, setEdits] = useState<Map<string, string>>(new Map());

  const [past, P] = useState<Edits[]>([]),
    [future, F] = useState<Edits[]>([]);
  const [panel, show] = useState(''),
    [full, expand] = useState(false),
    [week, preview] = useState(''),
    [pick, select] = useState('');
  const [pending, change] = useState<Opts | null>(null);
  const [focus, jump] = useState<(Issue & { serial: number }) | null>(null);
  const [kind, filter] = useState('');
  const [cursor, move] = useState(0);
  const [confirmReset, setConfirmReset] = useState<{ scope: 'all' } | { scope: 'one'; id: string } | null>(null);
  const serial = useRef(0);
  const weekStart = weekOptions.includes(o.weekStart) ? o.weekStart : weekOptions[0];
  const days = o.mode === 'month' ? mDays : Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const draft = useMemo(() => buildDraft(data, days, o, edits), [data, days.join(), o, edits]);

  const issues = useMemo(() => draftIssues(draft, days), [draft]);
  const list = issues.filter(i => !kind || i.kind === kind);
  const pos = Math.min(cursor, list.length - 1);
  const current = list[pos];
  const visible = week ? days.filter(d => mondayOf(d) === week) : days;
  const active = Array.from(draft.cells).filter(([, v]) => v.code);
  const affected = new Set(active.map(([k]) => k.split('|')[0])).size;
  const existing = data.entries.filter(e => e.code && days.includes(e.date));
  const adjusted = active.filter(([, v]) => v.swapped);
  function clear() {
    P([]);
    F([]);
    setEdits(new Map());
    jump(null);
    preview('');
    show('');
    change(null);
  }
  function record(next: Edits) {
    P([...past.slice(-99), edits]);
    F([]);
    setEdits(next);
  }
  function undo() {
    if (past.length) {
      F([edits, ...future]);
      setEdits(past[past.length - 1]);
      P(past.slice(0, -1));
    }
  }
  function redo() {
    if (future.length) {
      P([...past, edits]);
      setEdits(future[0]);
      F(future.slice(1));
    }
  }
  function setO(next: Opts) {
    if (edits.size) {
      change(next);
      show('Regenerate draft?');
    } else {
      clear();
      setOState(next);
    }
  }
  const compatible = new Map<string, string>();
  if (pending) {
    const scope = pending.mode === 'month' ? mDays : Array.from({ length: 7 }, (_, i) => addDays(pending.weekStart, i));
    const fresh = buildDraft(data, scope, pending);
    for (const [k, c] of edits) {
      const [id, d] = k.split('|');
      const s = fresh.withPattern.find(x => x.id === id);
      if (s && fresh.generated.has(k) && fresh.generated.get(k) !== c && !absenceOn(s, d) && (!c || fresh.sim.codes.has(c)))
        compatible.set(k, c);
    }
  }
  function locate(i: Issue) {
    if (week) preview(mondayOf(i.date));
    jump({ ...i, serial: ++serial.current });
    show('');
  }
  function review(k = '') {
    filter(k);
    move(0);
    show('Review issues');
  }
  const beforeByKey = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of data.entries) m.set(`${e.staffId}|${e.date}`, e.code ?? '');
    return m;
  }, [data.entries]);

  const applyPayload = (): ApplyPayload => ({
    entries: active.map(([k, v]) => {
      const [staffId, date] = k.split('|');
      return { staffId, date, code: v.code };
    }),
  });
  const undoApply = useRosterMutation(
    (payload: ApplyPayload) => saveEntries({ data: payload }),
    'Draft undone - the roster is back to how it was',
  );

  const publish = useRosterMutation(
    (payload: ApplyPayload) => saveEntries({ data: payload }),
    undefined,
    (_result, payload) => {
      clear();
      const restore: ApplyPayload = {
        entries: payload.entries.map(e => ({
          ...e,
          code: beforeByKey.get(`${e.staffId}|${e.date}`) ?? '',
        })),
      };
      toast.success('Draft applied - empty cells filled, nothing overwritten', {
        duration: 12000,
        action: { label: 'Undo', onClick: () => undoApply.mutate(restore) },
      });
    },
  );

  const busy = publish.isPending || undoApply.isPending;
  useBlocker({
    enableBeforeUnload: !!edits.size || busy,
    shouldBlockFn: () =>
      busy || (!!edits.size && !window.confirm(`Discard ${edits.size} manual edits and leave this draft?`)),
  });
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (panel || pick || busy || (e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable]')) return;
      if (e.key === 'Escape') expand(false);
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' || k === 'y') {
        e.preventDefault();
        if (k === 'y' || e.shiftKey) redo();
        else undo();
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  useEffect(() => {
    if (!full) return;
    const prior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prior;
    };
  }, [full]);
  const range = shortDate(days[0]) + ' – ' + shortDate(days[days.length - 1]);
  const stale = [...edits.keys()].some(k => !draft.cells.get(k)?.edited);
  const anchor = o.rotation === 2 && (
    <VisualElement as="label" visualId="routes--app-auto-schedule-tsx-label-202-4">
      A starts{' '}
      <VisualElement as="input" visualId="routes--app-auto-schedule-tsx-input-204-6"
        className="min-h-11 rounded-lg border bg-card px-2"
        type="date"
        value={o.patternStart}
        onChange={e => e.target.value && setO({ ...o, patternStart: mondayOf(e.target.value) })}
      />
    </VisualElement>
  );
  const patterns = (
    <VisualElement as="details" visualId="routes--app-auto-schedule-tsx-details-213-4">
      <VisualElement as="summary" visualId="routes--app-auto-schedule-tsx-summary-214-6">Staff patterns · {draft.withPattern.length}</VisualElement>
      {sortStaff(draft.withPattern).map(s => (
        <VisualElement as="p" visualId="routes--app-auto-schedule-tsx-p-216-8" visualInstance={s.id} key={s.id}>
          {s.name} · {patternSummary(s.patternA)}
          {o.rotation === 2 && s.patternB.some(Boolean) && ' · B: ' + patternSummary(s.patternB)}
        </VisualElement>
      ))}
    </VisualElement>
  );
  return (
    <VisualElement as="div" visualId="routes--app-auto-schedule-tsx-div-224-4" className={full ? 'fixed inset-0 z-[45] overflow-auto bg-background p-2' : 'min-w-0'}>
      <VisualElement as="fieldset" visualId="routes--app-auto-schedule-tsx-fieldset-225-6"
        disabled={busy}
        className="min-w-0 space-y-2 text-xs tabular-nums [&_summary]:cursor-pointer [&_summary]:py-3 [&_summary]:font-semibold"
      >
        <VisualElement as="div" visualId="routes--app-auto-schedule-tsx-div-229-8" className="flex flex-wrap items-center gap-1">
          <VisualElement as="h1" visualId="routes--app-auto-schedule-tsx-h1-230-10" className="sr-only mr-auto text-lg font-semibold sm:not-sr-only sm:text-[22px]">Auto-schedule</VisualElement>
          <VisualElement as="div" visualId="routes--app-auto-schedule-tsx-div-231-10" className="order-last w-full sm:order-none sm:w-auto">
            <VisualScope visualId="routes--app-auto-schedule-tsx-RouteMonthNav-232-12"><RouteMonthNav ym={ym} full /></VisualScope>
          </VisualElement>
          <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-234-10" className={pill} aria-label="Settings" title="Settings" onClick={() => show('Settings')}>
            <Settings size={16} />
          </VisualElement>
          <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-237-10" className={pill} aria-label={full ? 'Exit full screen' : 'Full screen'} title={full ? 'Exit full screen' : 'Full screen'} onClick={() => expand(!full)}>
            {full ? <Minimize size={16} /> : <Maximize size={16} />}
          </VisualElement>
        </VisualElement>
        <VisualElement as="div" visualId="routes--app-auto-schedule-tsx-div-241-8" className={row}>
          <VisualElement as="div" visualId="routes--app-auto-schedule-tsx-div-242-10" className="rounded-full border bg-card">
            {(['month', 'week'] as const).map(mode => (
              <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-244-14" visualInstance={mode}
                key={mode}
                className={pill + ' capitalize'}
                aria-pressed={o.mode === mode}
                onClick={() => mode !== o.mode && setO({ ...o, mode, weekStart })}
              >
                {mode}
              </VisualElement>
            ))}
          </VisualElement>
          {o.mode === 'week' && (
            <VisualElement as="select" visualId="routes--app-auto-schedule-tsx-select-255-12"
              aria-label="Generate week starting"
              className="min-h-11 rounded-lg border border-border bg-card px-2 sm:px-3"
              value={weekStart}
              onChange={e => setO({ ...o, weekStart: e.target.value })}
            >
              {weekOptions.map(w => (
                <VisualElement as="option" visualId="routes--app-auto-schedule-tsx-option-262-16" visualInstance={w} key={w} value={w}>
                  {shortDate(w)}
                </VisualElement>
              ))}
            </VisualElement>
          )}
          <VisualElement as="div" visualId="routes--app-auto-schedule-tsx-div-268-10" className="rounded-full border bg-card">
            {([1, 2] as const).map(rotation => (
              <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-270-14" visualInstance={rotation}
                className={pill}
                key={rotation}
                aria-pressed={o.rotation === rotation}
                onClick={() => rotation !== o.rotation && setO({ ...o, rotation })}
              >
                {rotation === 1 ? 'Pattern A' : 'A/B'}
              </VisualElement>
            ))}
          </VisualElement>
          {anchor}
          <VisualElement as="span" visualId="routes--app-auto-schedule-tsx-span-281-10" className="ml-auto text-muted-foreground">
            {o.enforce ? `Max ${data.settings.maxConsecutiveDays} days` : 'Run limit off'} · {data.settings.minRestHours}h
            rest
          </VisualElement>
        </VisualElement>
        <VisualElement as="div" visualId="routes--app-auto-schedule-tsx-div-286-8" className="flex flex-wrap items-center justify-between gap-1 rounded-lg border bg-card px-2">
          <VisualElement as="span" visualId="routes--app-auto-schedule-tsx-span-287-10">
            Fill <VisualElement as="b" visualId="routes--app-auto-schedule-tsx-b-288-17">{active.length}</VisualElement>
          </VisualElement>
          <VisualElement as="span" visualId="routes--app-auto-schedule-tsx-span-290-10">
            Existing <VisualElement as="b" visualId="routes--app-auto-schedule-tsx-b-291-21">{existing.length}</VisualElement>
          </VisualElement>
          <VisualElement as="span" visualId="routes--app-auto-schedule-tsx-span-293-10">
            Adjusted <VisualElement as="b" visualId="routes--app-auto-schedule-tsx-b-294-21">{adjusted.length}</VisualElement>
          </VisualElement>
          <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-296-10" className={pill} onClick={() => show('Draft details')}>
            Details ›
          </VisualElement>
        </VisualElement>
        <VisualElement as="div" visualId="routes--app-auto-schedule-tsx-div-300-8" className={row}>
          {issues.length ? (
            <>
              <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-303-14" className={pill + ' text-destructive'} onClick={() => review()}>
                {issues.length} issues
              </VisualElement>
              {['Coverage', 'Rest', 'Cap', 'Skills'].map(k => {
                const n = issues.filter(i => i.kind === k).length;
                return n ? (
                  <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-309-18" visualInstance={k} key={k} className={pill + ' bg-warning-subtle text-warning'} onClick={() => review(k)}>
                    {k} {n}
                  </VisualElement>
                ) : null;
              })}
            </>
          ) : (
            <VisualElement as="span" visualId="routes--app-auto-schedule-tsx-span-316-12">✓ All draft checks passed</VisualElement>
          )}
          {draft.noPattern.length + draft.unavailable.length + draft.rosteredWeeks.length > 0 && (
            <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-319-12" className={pill + ' text-warning'} onClick={() => show('Draft details')}>
              {draft.noPattern.length} missing patterns · {draft.unavailable.length} away · {draft.rosteredWeeks.length}{' '}
              weeks skipped
            </VisualElement>
          )}
          {o.mode === 'month' && (
            <VisualElement as="label" visualId="routes--app-auto-schedule-tsx-label-325-12" className="ml-auto">
              Preview{' '}
              <VisualElement as="select" visualId="routes--app-auto-schedule-tsx-select-327-14"
                className="min-h-11 rounded-lg border border-border bg-card px-2 sm:px-3"
                value={week}
                onChange={e => {
                  preview(e.target.value);
                  jump(null);
                }}
              >
                <VisualElement as="option" visualId="routes--app-auto-schedule-tsx-option-335-16" value="">Full month</VisualElement>
                {weekOptions.map(w => (
                  <VisualElement as="option" visualId="routes--app-auto-schedule-tsx-option-337-18" visualInstance={w} key={w} value={w}>
                    Week of {shortDate(w)}
                  </VisualElement>
                ))}
              </VisualElement>
            </VisualElement>
          )}
        </VisualElement>
        {!active.length && (
          <VisualElement as="p" visualId="routes--app-auto-schedule-tsx-p-346-10" role="status">Nothing to apply. Rostered weeks are skipped; check patterns and cleared shifts.</VisualElement>
        )}
        {stale && <VisualElement as="p" visualId="routes--app-auto-schedule-tsx-p-348-18" role="alert">The roster changed. Reset edits before applying.</VisualElement>}
        {focus && (
          <VisualElement as="div" visualId="routes--app-auto-schedule-tsx-div-350-10" className={row}>
            <VisualElement as="span" visualId="routes--app-auto-schedule-tsx-span-351-12">
              {shortDate(focus.date)} ·{' '}
              {issues.find(i => i.kind === focus.kind && i.date === focus.date && i.staffId === focus.staffId)?.reason ??
                'Resolved'}
            </VisualElement>
            <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-356-12" className={pill} onClick={() => show('Review issues')}>
              Review
            </VisualElement>
            <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-359-12" className={pill} onClick={() => jump(null)}>
              Dismiss
            </VisualElement>
          </VisualElement>
        )}
        <VisualScope visualId="routes--app-auto-schedule-tsx-DraftPreview-364-8"><DraftPreview
          draft={draft}
          days={visible}
          edits={edits}
          issues={issues}
          full={full}
          focus={focus}
          onPick={select}
          onReset={id => setConfirmReset({ scope: 'one', id })}
        /></VisualScope>
        <VisualElement as="div" visualId="routes--app-auto-schedule-tsx-div-377-8"
          className={
            'sticky z-20 flex flex-wrap items-center gap-1 border-t bg-background py-1 ' +
            (full ? 'bottom-0 pb-safe' : 'bottom-[calc(3.75rem+env(safe-area-inset-bottom))] lg:bottom-0')
          }
        >
          <VisualElement as="span" visualId="routes--app-auto-schedule-tsx-span-383-10">{edits.size} edits</VisualElement>
          <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-384-10" aria-label="Undo" title="Undo" className={pill} disabled={!past.length} onClick={undo}>
            <Undo2 size={16} />
          </VisualElement>
          <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-387-10" aria-label="Redo" title="Redo" className={pill} disabled={!future.length} onClick={redo}>
            <Redo2 size={16} />
          </VisualElement>
          {!!edits.size && (
            <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-391-12" className={pill} onClick={() => setConfirmReset({ scope: 'all' })}>
              Reset
            </VisualElement>
          )}
          <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-395-10" className={pill + ' text-warning'} onClick={() => review()}>
            {issues.length} issues
          </VisualElement>
          <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-398-10"
            className="ml-auto min-h-11 rounded-full bg-primary px-3 font-semibold text-primary-foreground disabled:opacity-50"
            disabled={!active.length || stale || busy}
            onClick={() => show('Apply full draft?')}
          >
            {busy ? 'Saving…' : `Apply all (${active.length})`}
          </VisualElement>
        </VisualElement>
      </VisualElement>
      {pick && draft.cells.has(pick) && (
        <VisualScope visualId="routes--app-auto-schedule-tsx-DraftPicker-408-8"><DraftPicker
          draft={draft}
          cellKey={pick}
          onClose={() => select('')}
          onChange={c => {
            const next = new Map(edits);
            if (c === null || c === draft.generated.get(pick)) next.delete(pick);
            else next.set(pick, c);
            if (next.get(pick) !== edits.get(pick)) record(next);
            select('');
          }}
        /></VisualScope>
      )}
      <Dialog
        open={!!panel}
        onOpenChange={v => {
          if (!v) {
            show('');
            change(null);
          }
        }}
      >
        <DialogContent className={sheet + ' [&_summary]:cursor-pointer [&_summary]:py-3'} aria-describedby={undefined}>
          <DialogTitle>{panel}</DialogTitle>
          {panel === 'Settings' && (
            <>
              <VisualElement as="label" visualId="routes--app-auto-schedule-tsx-label-434-14" className="py-3">
                <VisualElement as="input" visualId="routes--app-auto-schedule-tsx-input-435-16" type="checkbox" checked={o.enforce} onChange={() => setO({ ...o, enforce: !o.enforce })} /> Enforce
                maximum {data.settings.maxConsecutiveDays} consecutive days
              </VisualElement>
              {anchor}
              <VisualElement as="p" visualId="routes--app-auto-schedule-tsx-p-439-14">
                Minimum rest: {data.settings.minRestHours}h. Weeks run Monday–Sunday. A/B alternates from the anchor week;
                staff without B repeat A. Existing weeks are skipped in full. Filters only change the preview.
              </VisualElement>
              {patterns}
              <VisualElement as="p" visualId="routes--app-auto-schedule-tsx-p-444-14">Arrow keys move · Enter edits · Ctrl+Z / Y undo and redo · Esc closes</VisualElement>
            </>
          )}
          {panel === 'Draft details' && (
            <VisualElement as="div" visualId="routes--app-auto-schedule-tsx-div-448-12" className="divide-y text-xs [&_p]:py-1">
              {patterns}
              <VisualElement as="details" visualId="routes--app-auto-schedule-tsx-details-450-14">
                <VisualElement as="summary" visualId="routes--app-auto-schedule-tsx-summary-451-16">Missing patterns · {draft.noPattern.length}</VisualElement>
                {draft.noPattern.map(s => (
                  <Link key={s.id} className="block py-3 text-primary" to="/setup" search={{ person: s.id }}>
                    {s.name} · Edit in Setup →
                  </Link>
                ))}
              </VisualElement>
              <VisualElement as="details" visualId="routes--app-auto-schedule-tsx-details-458-14">
                <VisualElement as="summary" visualId="routes--app-auto-schedule-tsx-summary-459-16">Unavailable · {draft.unavailable.length}</VisualElement>
                {draft.unavailable.map(u => (
                  <VisualElement as="p" visualId="routes--app-auto-schedule-tsx-p-461-18" visualInstance={u.id} key={u.id}>
                    {u.name} · {u.kind} · {u.from} – {u.to}
                  </VisualElement>
                ))}
              </VisualElement>
              <VisualElement as="details" visualId="routes--app-auto-schedule-tsx-details-466-14">
                <VisualElement as="summary" visualId="routes--app-auto-schedule-tsx-summary-467-16">Skipped weeks · {draft.rosteredWeeks.length}</VisualElement>
                {draft.rosteredWeeks.map(w => (
                  <Link key={w} className="block py-3 text-primary" to="/schedule" search={{ view: 'week', week: w }}>
                    {w} →
                  </Link>
                ))}
              </VisualElement>
              {[
                ['Protected', existing.map(e => [e.staffId, e.date, e.code])],
                ['Adjusted', adjusted.map(([k, v]) => [...k.split('|'), v.code])],
              ].map(([label, rows]) =>
                typeof rows === 'string' ? null : (
                  <VisualElement as="details" visualId="routes--app-auto-schedule-tsx-details-479-18" visualInstance={String(label)} key={String(label)}>
                    <VisualElement as="summary" visualId="routes--app-auto-schedule-tsx-summary-480-20">
                      {String(label)} · {rows.length}
                    </VisualElement>
                    {rows.map(([id, d, c]) => (
                      <VisualElement as="p" visualId="routes--app-auto-schedule-tsx-p-484-22" visualInstance={id + d} key={id + d}>
                        {data.staff.find(s => s.id === id)?.name} · {d} · {c}
                      </VisualElement>
                    ))}
                  </VisualElement>
                ),
              )}
            </VisualElement>
          )}
          {panel === 'Review issues' && (
            <>
              <VisualElement as="div" visualId="routes--app-auto-schedule-tsx-div-495-14" className={row}>
                {['', 'Coverage', 'Rest', 'Cap', 'Skills'].map(k => (
                  <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-497-18" visualInstance={k} key={k} className={pill} aria-pressed={kind === k} onClick={() => review(k)}>
                    {k || 'All'}
                  </VisualElement>
                ))}
              </VisualElement>
              {current ? (
                <>
                  <VisualElement as="p" visualId="routes--app-auto-schedule-tsx-p-504-18">
                    {shortDate(current.date)} · {current.kind} · {current.reason}
                  </VisualElement>
                  <VisualElement as="div" visualId="routes--app-auto-schedule-tsx-div-507-18" className={row}>
                    <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-508-20" className={pill} onClick={() => move((pos + list.length - 1) % list.length)}>
                      ‹ Previous
                    </VisualElement>
                    {pos + 1}/{list.length}
                    <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-512-20" className={pill} onClick={() => move((pos + 1) % list.length)}>
                      Next ›
                    </VisualElement>
                    <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-515-20" className={pill + ' text-primary'} onClick={() => locate(current)}>
                      Show in grid →
                    </VisualElement>
                  </VisualElement>
                </>
              ) : (
                <VisualElement as="p" visualId="routes--app-auto-schedule-tsx-p-521-16">No matching issues.</VisualElement>
              )}
            </>
          )}
          {pending && (
            <>
              <VisualElement as="p" visualId="routes--app-auto-schedule-tsx-p-527-14">
                {edits.size} edits will be reset. {compatible.size} are still editable and can be kept. Review the new checks
                after regeneration.
              </VisualElement>
              <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-531-14"
                className={pill}
                onClick={() => {
                  change(null);
                  show('');
                }}
              >
                Keep editing
              </VisualElement>
              {!!compatible.size && (
                <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-541-16"
                  className={pill}
                  onClick={() => {
                    clear();
                    setOState(pending);
                    setEdits(compatible);
                  }}
                >
                  Keep compatible edits
                </VisualElement>
              )}
              <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-552-14"
                className={pill + ' text-destructive'}
                onClick={() => {
                  clear();
                  setOState(pending);
                }}
              >
                Regenerate without edits
              </VisualElement>
            </>
          )}
          {panel === 'Apply full draft?' && (
            <>
              <VisualElement as="p" visualId="routes--app-auto-schedule-tsx-p-565-14">{range} · All departments, regardless of preview filters.</VisualElement>
              <VisualElement as="dl" visualId="routes--app-auto-schedule-tsx-dl-566-14">
                {Object.entries({
                  'Staff affected': affected,
                  'Cells to fill': active.length,
                  'Existing cells protected': existing.length,
                  'Weeks skipped': draft.rosteredWeeks.length,
                  'Manual edits': edits.size,
                  'Left empty': draft.cells.size - active.length,
                  'Outstanding issues': issues.length,
                }).map(([k, v]) => (
                  <VisualElement as="div" visualId="routes--app-auto-schedule-tsx-div-576-18" visualInstance={k} key={k} className="flex justify-between border-b py-2">
                    <VisualElement as="dt" visualId="routes--app-auto-schedule-tsx-dt-577-20">{k}</VisualElement>
                    <VisualElement as="dd" visualId="routes--app-auto-schedule-tsx-dd-578-20">{v}</VisualElement>
                  </VisualElement>
                ))}
              </VisualElement>
              <VisualElement as="p" visualId="routes--app-auto-schedule-tsx-p-582-14">Existing shifts are excluded. Skipped weeks remain unchanged.</VisualElement>
              <VisualElement as="div" visualId="routes--app-auto-schedule-tsx-div-583-14" className={row}>
                <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-584-16" className={pill} onClick={() => show('')}>
                  Cancel
                </VisualElement>
                <VisualElement as="button" visualId="routes--app-auto-schedule-tsx-button-587-16"
                  className={pill + ' text-primary'}
                  disabled={busy || stale || !active.length}
                  onClick={() => {
                    show('');
                    publish.mutate(applyPayload());
                  }}
                >
                  Apply all {active.length} cells
                </VisualElement>
              </VisualElement>
            </>
          )}
        </DialogContent>
      </Dialog>
      <AlertDialog open={!!confirmReset} onOpenChange={o2 => !o2 && setConfirmReset(null)}>
        <AlertDialogContent className="rounded-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmReset?.scope === 'one' ? 'Reset this employee’s edits?' : 'Reset all edits?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmReset?.scope === 'one'
                ? 'Their manual shifts go back to the generated draft. Other staff are untouched.'
                : `All ${edits.size} manual edits go back to the generated draft.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11 rounded-full sm:h-9">Keep edits</AlertDialogCancel>
            <AlertDialogAction className="h-11 rounded-full sm:h-9" onClick={() => {
              if (!confirmReset) return;
              if (confirmReset.scope === 'all') record(new Map());
              else record(new Map([...edits].filter(([k]) => !k.startsWith(confirmReset.id + '|'))));
              setConfirmReset(null);
            }}>Reset</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </VisualElement>
  );
}
const PAT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** "07-18 Mon–Fri · Off Sat–Sun" - the rotation a reader can sanity-check at a glance. */
function patternSummary(pat: string[]): string {
  const out: string[] = [];
  let i = 0;
  while (i < 7) {
    let j = i;
    while (j + 1 < 7 && (pat[j + 1] ?? 'Off') === (pat[i] ?? 'Off')) j++;
    const label = (pat[i] || 'Off').replace(/:00/g, '');
    out.push(i === j ? `${label} ${PAT_DAYS[i]}` : `${label} ${PAT_DAYS[i]}–${PAT_DAYS[j]}`);
    i = j + 1;
  }
  return out.join(' · ');
}
