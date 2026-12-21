import { VisualElement, VisualScope } from './visual-content';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import { ResponsiveDialog, ResponsiveDialogContent, ResponsiveDialogFooter, ResponsiveDialogHeader, ResponsiveDialogTitle } from './responsive-dialog';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { LEAVE_DEFAULT_DAYS, workingDaysBetween } from '../lib/leave';
import { useRosterMutation } from '../lib/queries';
import { paintAbsence, saveAbsenceBlock } from '../lib/roster.functions';
import type { Staff } from '../lib/types';

/**
 * Maternity and parental blocks live here rather than in the staff dialog: a block is leave, and this is
 * the leave screen. The data still sits on the staff record, which is what auto-schedule, the timesheet,
 * coverage and the team overview read - only the editor moved.
 */

const spanDays = (from: string, to: string) => {
  if (!from) return 0;
  const end = to || from;
  const ms = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Math.max(1, Math.round(ms / 86400000) + 1);
};

const plusSixMonths = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 6);
  return d.toISOString().slice(0, 10);
};

export function AwayBlocks({ staff }: { staff: Staff[] }) {
  const [edit, setEdit] = useState<Staff | null>(null);
  const away = staff.filter(s => s.absenceKind && s.absenceFrom);
  const paint = useRosterMutation(
    (staffId: string) => paintAbsence({ data: { staffId } }),
    undefined,
    r => {
      toast.success(
        `Painted ${r.days} day${r.days === 1 ? '' : 's'}${r.overwritten.length ? `, replacing ${r.overwritten.length} shift${r.overwritten.length === 1 ? '' : 's'}` : ''}`,
      );
    },
  );

  return (
    <VisualElement as="section" visualId="components-away-blocks-tsx-section-46-4" className="mb-4 overflow-x-auto rounded-lg border border-border bg-card">
      <VisualElement as="header" visualId="components-away-blocks-tsx-header-47-6" className="flex flex-wrap items-start justify-between gap-2 border-b border-border px-3 py-2">
        <VisualElement as="div" visualId="components-away-blocks-tsx-div-48-8">
          <VisualElement as="h2" visualId="components-away-blocks-tsx-h2-49-10" className="text-xs font-semibold tracking-tight">Away on a block</VisualElement>
          <VisualElement as="p" visualId="components-away-blocks-tsx-p-50-10" className="mt-0.5 text-xs text-muted-foreground">
            Maternity, parental and bereavement leave. Auto-schedule never drafts anyone inside a block, and a block wins
            over the grid - press Paint to write it into the roster.
          </VisualElement>
        </VisualElement>
        <VisualElement as={Button} visualId="components-away-blocks-tsx-Button-55-8"
          variant="outline"
          size="sm"
          className="h-11 text-xs sm:h-9"
          onClick={() => setEdit(staff.find(s => !s.absenceKind) ?? staff[0] ?? null)}
          disabled={staff.length === 0}
        >
          Add a block
        </VisualElement>
      </VisualElement>

      {away.length === 0 ? (
        <VisualElement as="p" visualId="components-away-blocks-tsx-p-67-8" className="px-3 py-4 text-xs text-muted-foreground">Nobody is on a maternity or parental block.</VisualElement>
      ) : (
        <VisualElement as="table" visualId="components-away-blocks-tsx-table-69-8" className="w-full text-xs">
          <VisualElement as="thead" visualId="components-away-blocks-tsx-thead-70-10">
            <VisualElement as="tr" visualId="components-away-blocks-tsx-tr-71-12" className="border-b border-border text-[10px] uppercase tracking-wide text-muted-foreground">
              <VisualElement as="th" visualId="components-away-blocks-tsx-th-72-14" className="px-3 py-1.5 text-left font-semibold">Staff</VisualElement>
              <VisualElement as="th" visualId="components-away-blocks-tsx-th-73-14" className="px-2 py-1.5 text-left font-semibold">Kind</VisualElement>
              <VisualElement as="th" visualId="components-away-blocks-tsx-th-74-14" className="px-2 py-1.5 text-left font-semibold">Dates</VisualElement>
              <VisualElement as="th" visualId="components-away-blocks-tsx-th-75-14" className="px-2 py-1.5 text-right font-semibold">Days</VisualElement>
              <VisualElement as="th" visualId="components-away-blocks-tsx-th-76-14" className="px-2 py-1.5 text-right font-semibold">Actions</VisualElement>
            </VisualElement>
          </VisualElement>
          <VisualElement as="tbody" visualId="components-away-blocks-tsx-tbody-79-10">
            {away.map(s => (
              <VisualElement as="tr" visualId="components-away-blocks-tsx-tr-81-14" visualInstance={s.id} key={s.id} className="border-b border-dashed border-border last:border-0">
                <VisualElement as="td" visualId="components-away-blocks-tsx-td-82-16" className="px-3 py-1.5 font-semibold">{s.name}</VisualElement>
                <VisualElement as="td" visualId="components-away-blocks-tsx-td-83-16" className="px-2 py-1.5">{s.absenceKind}</VisualElement>
                <VisualElement as="td" visualId="components-away-blocks-tsx-td-84-16" className="px-2 py-1.5 font-mono tabular-nums text-muted-foreground">
                  {s.absenceFrom} → {s.absenceTo || s.absenceFrom}
                </VisualElement>
                <VisualElement as="td" visualId="components-away-blocks-tsx-td-87-16" className="px-2 py-1.5 text-right font-mono tabular-nums">{spanDays(s.absenceFrom, s.absenceTo)}</VisualElement>
                <VisualElement as="td" visualId="components-away-blocks-tsx-td-88-16" className="px-2 py-1.5 text-right">
                  <VisualElement as="div" visualId="components-away-blocks-tsx-div-89-18" className="inline-flex gap-1">
                    <VisualElement as={Button} visualId="components-away-blocks-tsx-Button-90-20" variant="ghost" size="sm" className="h-11 px-2 text-xs sm:h-9" onClick={() => setEdit(s)}>
                      Edit
                    </VisualElement>
                    <VisualElement as={Button} visualId="components-away-blocks-tsx-Button-93-20" variant="ghost" size="sm" className="h-11 px-2 text-xs sm:h-9" onClick={() => paint.mutate(s.id)}>
                      Paint
                    </VisualElement>
                  </VisualElement>
                </VisualElement>
              </VisualElement>
            ))}
          </VisualElement>
        </VisualElement>
      )}

      {edit && <VisualScope visualId="components-away-blocks-tsx-BlockDialog-104-15"><BlockDialog person={edit} staff={staff} onClose={() => setEdit(null)} /></VisualScope>}
    </VisualElement>
  );
}

function BlockDialog({ person, staff, onClose }: { person: Staff; staff: Staff[]; onClose: () => void }) {
  const [staffId, setStaffId] = useState(person.id);
  const [kind, setKind] = useState(person.absenceKind || 'Maternity');
  const [from, setFrom] = useState(person.absenceFrom || '');
  const [to, setTo] = useState(person.absenceTo || '');
  const [birth, setBirth] = useState(person.birthDate || '');
  const save = useRosterMutation(
    (v: { staffId: string; kind: string; from: string; to: string; birthDate: string }) => saveAbsenceBlock({ data: v }),
    'Absence block saved',
  );

  const parentalEnd = birth ? plusSixMonths(birth) : '';
  const parentalLate =
    kind === 'Parental' && parentalEnd !== '' && (from === '' || from > parentalEnd || (to !== '' && to > parentalEnd));
  const dating = from !== '' && to !== '' && to >= from;
  const working = dating ? workingDaysBetween(from, to) : 0;
  const overMaternity = dating && kind === 'Maternity' && spanDays(from, to) > LEAVE_DEFAULT_DAYS.Maternity;
  const overParental = dating && kind === 'Parental' && working > LEAVE_DEFAULT_DAYS.Parental;

  return (
    <ResponsiveDialog open onOpenChange={o => !o && onClose()}>
      <ResponsiveDialogContent className="rounded-lg sm:max-w-md">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Absence block · {person.name}</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <VisualElement as="div" visualId="components-away-blocks-tsx-div-134-8" className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          <VisualElement as="div" visualId="components-away-blocks-tsx-div-135-10" className="col-span-2">
            <VisualElement as={Label} visualId="components-away-blocks-tsx-Label-136-12" className="text-xs text-muted-foreground">Staff</VisualElement>
            <Select value={staffId} onValueChange={setStaffId}>
              <SelectTrigger aria-label="Staff" className="mt-1 h-11 sm:h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {staff.map(s => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </VisualElement>
          <VisualElement as="div" visualId="components-away-blocks-tsx-div-150-10">
            <VisualElement as={Label} visualId="components-away-blocks-tsx-Label-151-12" className="text-xs text-muted-foreground">Kind</VisualElement>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger aria-label="Kind" className="mt-1 h-11 sm:h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Maternity">Maternity</SelectItem>
                <SelectItem value="Parental">Parental</SelectItem>
                <SelectItem value="Bereavement">Bereavement</SelectItem>
              </SelectContent>
            </Select>
          </VisualElement>
          <VisualElement as="div" visualId="components-away-blocks-tsx-div-163-10">
            <VisualElement as={Label} visualId="components-away-blocks-tsx-Label-164-12" className="text-xs text-muted-foreground">Birth date (parental window)</VisualElement>
            <VisualElement as={Input} autoComplete="off" aria-label="Birth date (parental window)" visualId="components-away-blocks-tsx-Input-165-12" type="date" className="mt-1 h-11 sm:h-9" value={birth} onChange={e => setBirth(e.target.value)} />
          </VisualElement>
          <VisualElement as="div" visualId="components-away-blocks-tsx-div-167-10">
            <VisualElement as={Label} visualId="components-away-blocks-tsx-Label-168-12" className="text-xs text-muted-foreground">From</VisualElement>
            <VisualElement as={Input} autoComplete="off" aria-label="From" visualId="components-away-blocks-tsx-Input-169-12" type="date" className="mt-1 h-11 sm:h-9" value={from} onChange={e => setFrom(e.target.value)} />
          </VisualElement>
          <VisualElement as="div" visualId="components-away-blocks-tsx-div-171-10">
            <VisualElement as={Label} visualId="components-away-blocks-tsx-Label-172-12" className="text-xs text-muted-foreground">To (inclusive)</VisualElement>
            <VisualElement as={Input} autoComplete="off" aria-label="To (inclusive)" visualId="components-away-blocks-tsx-Input-173-12" type="date" className="mt-1 h-11 sm:h-9" value={to} onChange={e => setTo(e.target.value)} />
          </VisualElement>
          {kind === 'Parental' && parentalLate && (
            <VisualElement as="p" visualId="components-away-blocks-tsx-p-176-12" className="col-span-2 text-xs text-warning">
              Parental leave has to be taken within six months of the birth
              {birth ? ` - by ${parentalEnd}` : ' (no birth date on this record)'}.
            </VisualElement>
          )}
          {overMaternity && (
            <VisualElement as="p" visualId="components-away-blocks-tsx-p-182-12" className="col-span-2 text-xs text-warning">
              Maternity leave is {LEAVE_DEFAULT_DAYS.Maternity} days under Art. 30 - this block is {spanDays(from, to)}.
            </VisualElement>
          )}
          {overParental && (
            <VisualElement as="p" visualId="components-away-blocks-tsx-p-187-12" className="col-span-2 text-xs text-warning">
              Parental leave is {LEAVE_DEFAULT_DAYS.Parental} working days under Art. 32 - this block covers {working}.
            </VisualElement>
          )}
          {from === '' && (
            <VisualElement as="p" visualId="components-away-blocks-tsx-p-192-12" className="col-span-2 text-xs text-warning">
              A block with no start date does nothing: auto-schedule reads the dates, not the kind.
            </VisualElement>
          )}
          <VisualElement as="p" visualId="components-away-blocks-tsx-p-196-10" className="col-span-2 text-xs text-muted-foreground">
            {from ? `${spanDays(from, to)} day${spanDays(from, to) === 1 ? '' : 's'} from ${from}.` : 'Pick a start date.'}{' '}
            {to === '' && from !== '' ? 'No end date means one day.' : ''}
          </VisualElement>
        </VisualElement>
        <ResponsiveDialogFooter className="gap-2">
          <VisualElement as={Button} visualId="components-away-blocks-tsx-Button-202-10"
            variant="ghost"
            className="h-11 text-xs text-destructive sm:h-9"
            onClick={() => save.mutate({ staffId, kind: '', from: '', to: '', birthDate: birth })}
          >
            Remove block
          </VisualElement>
          <VisualElement as={Button} visualId="components-away-blocks-tsx-Button-209-10"
            className="h-11 text-xs sm:h-9"
            disabled={from === ''}
            onClick={() => save.mutate({ staffId, kind, from, to, birthDate: birth })}
          >
            Save block
          </VisualElement>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
