import { VisualElement, VisualScope } from './visual-content';
import { cloneElement, isValidElement, useMemo, useState } from 'react';
import { AlertTriangle, Award, Pencil, Plus, ShieldAlert, Trash2, UserCheck } from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { Switch } from '@project/components/ui/switch';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@project/components/ui/sheet';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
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
import { DeptGroupTabs, Pill, SearchInput, ShiftChip, SortableHeader, Stat, type SortState } from './bits';
import { useRosterMutation } from '../lib/queries';
import { groupMatches, hoursForCode, monthDays, personMonth, shortDate, sortStaff, todayIso, type Rota } from '../lib/rota';
import {
  deleteLeaveAdjustment,
  deleteShiftCode,
  deleteStaff,
  saveLeaveAdjustment,
  saveShiftCode,
  saveStaff,
} from '../lib/roster.functions';
import {
  CODE_KINDS,
  DEPARTMENTS,
  LEAVE_ADJUSTMENT_TYPES,
  SKILL_OPTIONS,
  type CodeKind,
  type DeptGroupFilter,
  type ShiftCode,
  type Staff,
} from '../lib/types';
import { summarizeAnnualLeave } from '../lib/leave';

const GROUP_OF: Record<string, string> = { Floor: 'Floor', Coffee: 'Coffee', Bar: 'Bar' };
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function ConfirmDelete({ what, onConfirm }: { what: string; onConfirm: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <VisualElement as={Button} visualId="components-setup-parts-tsx-Button-52-8" aria-label={`Delete ${what}`} size="icon" variant="ghost" className="h-9 w-9 rounded-full">
          <Trash2 className="h-3.5 w-3.5" />
        </VisualElement>
      </AlertDialogTrigger>
      <AlertDialogContent className="rounded-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {what}?</AlertDialogTitle>
          <AlertDialogDescription>This can't be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="rounded-full">Cancel</AlertDialogCancel>
          <AlertDialogAction className="rounded-full" onClick={onConfirm}>
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

type StaffSortKey = 'name' | 'role' | 'department' | 'filterGroup' | 'isManager' | 'weeklyCapDays' | 'skills' | 'leave';
type ActiveFilter = 'all' | 'active' | 'inactive';

export function StaffTab({ rota, person }: { rota: Rota; person?: string }) {
  const [edit, setEdit] = useState<Partial<Staff> | null>(() => rota.staff.find(s => s.id === person) ?? null);
  const [profileStaff, setProfileStaff] = useState<Staff | null>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<DeptGroupFilter>('All');
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>('all');
  const [skillFilter, setSkillFilter] = useState<string>('All');
  const [missingPatternOnly, setMissingPatternOnly] = useState(false);
  const [sort, setSort] = useState<SortState<StaffSortKey>>(null);

  const remove = useRosterMutation((id: string) => deleteStaff({ data: { id } }), 'Staff member removed');

  const allStaff = useMemo(() => sortStaff(rota.data.staff), [rota.data.staff]);
  const missingPatternCount = useMemo(() => allStaff.filter(s => s.active && !s.patternA.some(Boolean)).length, [allStaff]);

  // One accrual readout per person: credits accrue monthly, unused days carry over, and the
  // ledger's adjustment lines are what makes a balance explainable.
  const leaveByStaff = useMemo(() => {
    const today = todayIso();
    return new Map(
      allStaff.map(s => [
        s.id,
        summarizeAnnualLeave(
          s,
          rota.data.leaveRequests.filter(r => r.staffId === s.id),
          rota.data.leaveAdjustments.filter(a => a.staffId === s.id),
          today,
        ),
      ]),
    );
  }, [allStaff, rota.data.leaveRequests, rota.data.leaveAdjustments]);

  const list = useMemo(() => {
    const query = q.trim().toLowerCase();
    const filtered = allStaff.filter(s => {
      if (!groupMatches(s, filter)) return false;
      if (activeFilter === 'active' && !s.active) return false;
      if (activeFilter === 'inactive' && s.active) return false;
      if (skillFilter !== 'All' && !s.skills.includes(skillFilter)) return false;
      if (missingPatternOnly && s.patternA.some(Boolean)) return false;
      if (
        query &&
        !s.name.toLowerCase().includes(query) &&
        !s.role.toLowerCase().includes(query) &&
        !s.email.toLowerCase().includes(query) &&
        !s.phoneNotes.toLowerCase().includes(query) &&
        !s.skills.some(sk => sk.toLowerCase().includes(query))
      ) {
        return false;
      }
      return true;
    });

    if (!sort) return filtered;
    const mul = sort.dir === 'asc' ? 1 : -1;

    return [...filtered].sort((a, b) => {
      if (sort.key === 'name') return a.name.localeCompare(b.name) * mul;
      if (sort.key === 'role') return a.role.localeCompare(b.role) * mul;
      if (sort.key === 'department') return a.department.localeCompare(b.department) * mul;
      if (sort.key === 'filterGroup') return a.filterGroup.localeCompare(b.filterGroup) * mul;
      if (sort.key === 'isManager') return (Number(a.isManager) - Number(b.isManager)) * mul;
      if (sort.key === 'weeklyCapDays') return (a.weeklyCapDays - b.weeklyCapDays) * mul;
      if (sort.key === 'leave') {
        return ((leaveByStaff.get(a.id)?.available ?? 0) - (leaveByStaff.get(b.id)?.available ?? 0)) * mul;
      }
      return (a.skills.length - b.skills.length) * mul;
    });
  }, [allStaff, filter, activeFilter, skillFilter, missingPatternOnly, q, sort, leaveByStaff]);

  const hasFilters =
    filter !== 'All' ||
    activeFilter !== 'all' ||
    skillFilter !== 'All' ||
    missingPatternOnly ||
    q.trim() !== '' ||
    sort !== null;

  return (
    <VisualElement as="div" visualId="components-setup-parts-tsx-div-154-4" className="rounded-lg border border-border bg-card">
      <VisualElement as="div" visualId="components-setup-parts-tsx-div-155-6" className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3">
        <VisualElement as="div" visualId="components-setup-parts-tsx-div-156-8" className="flex flex-wrap items-center gap-2">
          <VisualScope visualId="components-setup-parts-tsx-DeptGroupTabs-157-10"><DeptGroupTabs value={filter} onChange={setFilter} /></VisualScope>
          <VisualElement as="div" visualId="components-setup-parts-tsx-div-158-10" className="flex h-9 items-center rounded-full border border-border bg-card p-0.5">
            {(['all', 'active', 'inactive'] as const).map(st => (
              <VisualElement as="button" visualId="components-setup-parts-tsx-button-160-14" visualInstance={st}
                key={st}
                type="button"
                aria-pressed={activeFilter === st}
                onClick={() => setActiveFilter(st)}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-normal capitalize transition-colors active:opacity-70',
                  activeFilter === st ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {st}
              </VisualElement>
            ))}
          </VisualElement>
          <Select value={skillFilter} onValueChange={setSkillFilter}>
            <SelectTrigger className="h-9 w-48 rounded-full text-xs" aria-label="All skills">
              <SelectValue placeholder="All skills" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="All">All skills & certs</SelectItem>
              {SKILL_OPTIONS.map(sk => (
                <SelectItem key={sk} value={sk}>
                  {sk}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <VisualElement as={Button} visualId="components-setup-parts-tsx-Button-187-10"
            type="button"
            variant={missingPatternOnly ? 'default' : 'outline'}
            onClick={() => setMissingPatternOnly(v => !v)}
            className={cn(
              'h-9 rounded-full px-3.5 text-xs font-normal',
              !missingPatternOnly && missingPatternCount > 0
                ? 'border-warning-border text-warning hover:bg-warning-subtle'
                : !missingPatternOnly && 'border-primary text-accent hover:bg-primary/5',
            )}
          >
            <AlertTriangle className="mr-1.5 h-3.5 w-3.5" />
            No pattern ({missingPatternCount})
          </VisualElement>
          <VisualScope visualId="components-setup-parts-tsx-SearchInput-201-10"><SearchInput value={q} onChange={setQ} placeholder="Search name, role, skill…" /></VisualScope>
          {hasFilters && (
            <VisualElement as={Button} visualId="components-setup-parts-tsx-Button-203-12"
              type="button"
              variant="ghost"
              onClick={() => {
                setFilter('All');
                setActiveFilter('all');
                setSkillFilter('All');
                setMissingPatternOnly(false);
                setQ('');
                setSort(null);
              }}
              className="h-9 rounded-full px-3 text-xs font-normal text-accent hover:bg-primary/5"
            >
              Reset ({list.length}/{allStaff.length})
            </VisualElement>
          )}
        </VisualElement>
        <VisualElement as={Button} visualId="components-setup-parts-tsx-Button-220-8" className="h-9 rounded-full px-4 text-xs font-normal" onClick={() => setEdit({})}>
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          Add staff
        </VisualElement>
      </VisualElement>

      <VisualElement as="div" visualId="components-setup-parts-tsx-div-226-6" className="overflow-auto">
        <VisualElement as="table" visualId="components-setup-parts-tsx-table-227-8" className="w-full text-xs">
          <VisualElement as="thead" visualId="components-setup-parts-tsx-thead-228-10" className="bg-muted text-left text-xs text-muted-foreground">
            <VisualElement as="tr" visualId="components-setup-parts-tsx-tr-229-12">
              <VisualScope visualId="components-setup-parts-tsx-SortableHeader-230-14"><SortableHeader
                label="Name"
                sortKey="name"
                sort={sort}
                onSort={setSort}
                defaultDir="asc"
                align="left"
                className="px-3"
              /></VisualScope>
              <VisualScope visualId="components-setup-parts-tsx-SortableHeader-239-14"><SortableHeader label="Role" sortKey="role" sort={sort} onSort={setSort} defaultDir="asc" align="left" /></VisualScope>
              <VisualScope visualId="components-setup-parts-tsx-SortableHeader-240-14"><SortableHeader
                label="Department"
                sortKey="department"
                sort={sort}
                onSort={setSort}
                defaultDir="asc"
                align="left"
              /></VisualScope>
              <VisualScope visualId="components-setup-parts-tsx-SortableHeader-248-14"><SortableHeader label="Mgr" sortKey="isManager" sort={sort} onSort={setSort} align="left" /></VisualScope>
              <VisualScope visualId="components-setup-parts-tsx-SortableHeader-249-14"><SortableHeader label="Cap" sortKey="weeklyCapDays" sort={sort} onSort={setSort} align="left" /></VisualScope>
              <VisualScope visualId="components-setup-parts-tsx-SortableHeader-250-14"><SortableHeader label="Skills & Certs" sortKey="skills" sort={sort} onSort={setSort} align="left" /></VisualScope>
              <VisualScope visualId="components-setup-parts-tsx-SortableHeader-251-14"><SortableHeader label="Leave Left" sortKey="leave" sort={sort} onSort={setSort} align="left" /></VisualScope>
              <VisualElement as="th" visualId="components-setup-parts-tsx-th-252-14" className="px-2 py-2 font-semibold">Cert Expiry</VisualElement>
              <VisualElement as="th" visualId="components-setup-parts-tsx-th-253-14" />
            </VisualElement>
          </VisualElement>
          <VisualElement as="tbody" visualId="components-setup-parts-tsx-tbody-256-10">
            {list.length === 0 ? (
              <VisualElement as="tr" visualId="components-setup-parts-tsx-tr-258-14">
                <VisualElement as="td" visualId="components-setup-parts-tsx-td-259-16" colSpan={9} className="px-6 py-8 text-center text-xs text-muted-foreground">
                  No staff match the current filters.
                </VisualElement>
              </VisualElement>
            ) : (
              list.map(s => {
                const leave = leaveByStaff.get(s.id);
                const rem = leave?.available ?? 0;
                return (
                  <VisualElement as="tr" visualId="components-setup-parts-tsx-tr-268-18" visualInstance={s.id} key={s.id} className={`border-t border-border hover:bg-muted/20 ${s.active ? '' : 'opacity-50'}`}>
                    <VisualElement as="td" visualId="components-setup-parts-tsx-td-269-20" className="px-3 py-1.5 font-semibold">
                      <VisualElement as="button" visualId="components-setup-parts-tsx-button-270-22"
                        type="button"
                        onClick={() => setProfileStaff(s)}
                        className="text-left font-semibold text-foreground hover:text-primary hover:underline"
                      >
                        {s.name}
                      </VisualElement>
                      {!s.active && (
                        <VisualElement as="span" visualId="components-setup-parts-tsx-span-278-24" className="ml-1.5 rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">
                          Inactive
                        </VisualElement>
                      )}
                      {s.notes && <VisualElement as="div" visualId="components-setup-parts-tsx-div-282-34" className="text-xs font-normal text-muted-foreground">{s.notes}</VisualElement>}
                    </VisualElement>
                    <VisualElement as="td" visualId="components-setup-parts-tsx-td-284-20">{s.role}</VisualElement>
                    <VisualElement as="td" visualId="components-setup-parts-tsx-td-285-20">{s.department}</VisualElement>
                    <VisualElement as="td" visualId="components-setup-parts-tsx-td-286-20">{s.isManager ? 'Y' : ''}</VisualElement>
                    <VisualElement as="td" visualId="components-setup-parts-tsx-td-287-20" className="font-mono tabular-nums">{s.weeklyCapDays}</VisualElement>
                    <VisualElement as="td" visualId="components-setup-parts-tsx-td-288-20">
                      <VisualElement as="div" visualId="components-setup-parts-tsx-div-289-22" className="flex flex-wrap gap-1">
                        {s.skills.length > 0 ? (
                          s.skills.map(sk => (
                            <VisualElement as="span" visualId="components-setup-parts-tsx-span-292-28" visualInstance={sk}
                              key={sk}
                              className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-accent"
                            >
                              {sk}
                            </VisualElement>
                          ))
                        ) : (
                          <VisualElement as="span" visualId="components-setup-parts-tsx-span-300-26" className="text-muted-foreground">—</VisualElement>
                        )}
                      </VisualElement>
                    </VisualElement>
                    <VisualElement as="td" visualId="components-setup-parts-tsx-td-304-20" className="font-mono tabular-nums">
                      <VisualElement as="span" visualId="components-setup-parts-tsx-span-305-22"
                        className={cn(rem < 5 && 'font-semibold text-warning', rem < 0 && 'text-destructive')}
                        title={
                          leave
                            ? `${leave.accruedThisYear.toFixed(1)}d accrued this year · ${leave.takenThisYear}d taken · ${leave.pendingThisYear}d pending · ${leave.carriedIn.toFixed(1)}d carried in`
                            : undefined
                        }
                      >
                        {rem.toFixed(1)}d
                      </VisualElement>
                      <VisualElement as="span" visualId="components-setup-parts-tsx-span-315-22" className="text-xs text-muted-foreground">/{s.annualLeaveAllowance}</VisualElement>
                    </VisualElement>
                    <VisualElement as="td" visualId="components-setup-parts-tsx-td-317-20" className="font-mono text-xs text-muted-foreground">{s.certExpiryDate || '—'}</VisualElement>
                    <VisualElement as="td" visualId="components-setup-parts-tsx-td-318-20" className="whitespace-nowrap pr-2 text-right">
                      <VisualElement as={Button} visualId="components-setup-parts-tsx-Button-319-22"
                        aria-label="View profile"
                        size="icon"
                        variant="ghost"
                        title="View profile"
                        className="h-9 w-9 rounded-full"
                        onClick={() => setProfileStaff(s)}
                      >
                        <UserCheck className="h-3.5 w-3.5" />
                      </VisualElement>
                      <VisualElement as={Button} visualId="components-setup-parts-tsx-Button-329-22"
                        aria-label="Edit staff"
                        size="icon"
                        variant="ghost"
                        title="Edit staff"
                        className="h-9 w-9 rounded-full"
                        onClick={() => setEdit(s)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </VisualElement>
                      <VisualScope visualId="components-setup-parts-tsx-ConfirmDelete-339-22"><ConfirmDelete what={s.name} onConfirm={() => remove.mutate(s.id)} /></VisualScope>
                    </VisualElement>
                  </VisualElement>
                );
              })
            )}
          </VisualElement>
        </VisualElement>
      </VisualElement>
      {edit && <VisualScope visualId="components-setup-parts-tsx-StaffDialog-348-15"><StaffDialog initial={edit} rota={rota} onClose={() => setEdit(null)} /></VisualScope>}
      {profileStaff && (
        <VisualScope visualId="components-setup-parts-tsx-StaffProfileDrawer-350-8"><StaffProfileDrawer
          staff={profileStaff}
          rota={rota}
          onClose={() => setProfileStaff(null)}
          onEdit={() => {
            const target = profileStaff;
            setProfileStaff(null);
            setEdit(target);
          }}
        /></VisualScope>
      )}
    </VisualElement>
  );
}

function StaffProfileDrawer({
  staff,
  rota,
  onClose,
  onEdit,
}: {
  staff: Staff;
  rota: Rota;
  onClose: () => void;
  onEdit: () => void;
}) {
  const ym = todayIso().slice(0, 7);
  const monthSummary = useMemo(() => personMonth(rota, staff, monthDays(ym)), [rota, staff, ym]);
  const lieuBal = useMemo(() => rota.lieu(staff.id), [rota, staff.id]);
  const staffLeaves = useMemo(
    () => rota.data.leaveRequests.filter(l => l.staffId === staff.id),
    [rota.data.leaveRequests, staff.id],
  );
  const staffAdjustments = useMemo(
    () => rota.data.leaveAdjustments.filter(a => a.staffId === staff.id),
    [rota.data.leaveAdjustments, staff.id],
  );
  const leave = summarizeAnnualLeave(staff, staffLeaves, staffAdjustments, todayIso());

  return (
    <Sheet open onOpenChange={o => !o && onClose()}>
      <SheetContent
        side="right"
        className="w-full max-w-md overflow-y-auto border-l border-border bg-background p-5 text-foreground"
      >
        <SheetHeader className="border-b border-border pb-3 text-left">
          <VisualElement as="div" visualId="components-setup-parts-tsx-div-396-10" className="flex items-start justify-between gap-2">
            <VisualElement as="div" visualId="components-setup-parts-tsx-div-397-12">
              <VisualElement as="div" visualId="components-setup-parts-tsx-div-398-14" className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                {staff.department} · {staff.filterGroup}
              </VisualElement>
              <SheetTitle className="mt-0.5 text-xl font-semibold">{staff.name}</SheetTitle>
              <VisualElement as="p" visualId="components-setup-parts-tsx-p-402-14" className="text-xs text-muted-foreground">{staff.role || 'FOH Team Member'}</VisualElement>
            </VisualElement>
            <VisualElement as={Button} visualId="components-setup-parts-tsx-Button-404-12" size="sm" variant="outline" className="h-11 sm:h-9 rounded-full px-3 text-xs" onClick={onEdit}>
              <Pencil className="mr-1 h-3 w-3" /> Edit
            </VisualElement>
          </VisualElement>
        </SheetHeader>

        <VisualElement as="div" visualId="components-setup-parts-tsx-div-410-8" className="mt-4 space-y-4 text-xs">
          <VisualElement as="div" visualId="components-setup-parts-tsx-div-411-10" className="grid grid-cols-3 gap-2">
            <VisualScope visualId="components-setup-parts-tsx-Stat-412-12"><Stat label="Worked (mo)" value={`${monthSummary.days}d`} hint={`${monthSummary.paidHours}h paid`} /></VisualScope>
            <VisualScope visualId="components-setup-parts-tsx-Stat-413-12"><Stat
              label="Leave available"
              value={leave.available.toFixed(1)}
              hint={`${leave.accruedThisYear.toFixed(1)} accrued · ${leave.takenThisYear}d taken · ${leave.pendingThisYear}d pend`}
              tone={leave.available <= 0 ? 'bad' : undefined}
            /></VisualScope>
            <VisualScope visualId="components-setup-parts-tsx-Stat-419-12"><Stat label="PH Lieu" value={lieuBal.balance.toFixed(1)} hint="days balance" /></VisualScope>
          </VisualElement>

          <VisualScope visualId="components-setup-parts-tsx-LeaveLedger-422-10"><LeaveLedger staff={staff} rota={rota} /></VisualScope>

          <VisualElement as="section" visualId="components-setup-parts-tsx-section-424-10" className="rounded-lg border border-border bg-card p-3.5 space-y-2">
            <VisualElement as="div" visualId="components-setup-parts-tsx-div-425-12" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Award className="h-3.5 w-3.5 text-accent" /> Skills & Certifications
            </VisualElement>
            <VisualElement as="div" visualId="components-setup-parts-tsx-div-428-12" className="flex flex-wrap gap-1.5">
              {staff.skills.length > 0 ? (
                staff.skills.map(sk => (
                  <VisualElement as="span" visualId="components-setup-parts-tsx-span-431-18" visualInstance={sk} key={sk} className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-accent">
                    {sk}
                  </VisualElement>
                ))
              ) : (
                <VisualElement as="span" visualId="components-setup-parts-tsx-span-436-16" className="text-muted-foreground">No competencies tagged yet.</VisualElement>
              )}
            </VisualElement>
            <VisualElement as="div" visualId="components-setup-parts-tsx-div-439-12" className="grid grid-cols-2 gap-2 border-t border-border pt-2 text-xs">
              <VisualElement as="div" visualId="components-setup-parts-tsx-div-440-14">
                <VisualElement as="span" visualId="components-setup-parts-tsx-span-441-16" className="text-muted-foreground">Cert expiry:</VisualElement>{' '}
                <VisualElement as="span" visualId="components-setup-parts-tsx-span-442-16" className="font-mono font-semibold">{staff.certExpiryDate || 'Not set'}</VisualElement>
              </VisualElement>
              <VisualElement as="div" visualId="components-setup-parts-tsx-div-444-14">
                <VisualElement as="span" visualId="components-setup-parts-tsx-span-445-16" className="text-muted-foreground">Hire date:</VisualElement>{' '}
                <VisualElement as="span" visualId="components-setup-parts-tsx-span-446-16" className="font-mono font-semibold">{staff.hireDate || 'Not set'}</VisualElement>
              </VisualElement>
            </VisualElement>
          </VisualElement>

          <VisualElement as="section" visualId="components-setup-parts-tsx-section-451-10" className="rounded-lg border border-border bg-card p-3.5 space-y-1.5">
            <VisualElement as="div" visualId="components-setup-parts-tsx-div-452-12" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <ShieldAlert className="h-3.5 w-3.5 text-accent" /> Contact & Profile Details
            </VisualElement>
            <VisualElement as="div" visualId="components-setup-parts-tsx-div-455-12">
              <VisualElement as="span" visualId="components-setup-parts-tsx-span-456-14" className="text-muted-foreground">Email:</VisualElement> <VisualElement as="span" visualId="components-setup-parts-tsx-span-456-68" className="font-mono">{staff.email || '—'}</VisualElement>
            </VisualElement>
            <VisualElement as="div" visualId="components-setup-parts-tsx-div-458-12">
              <VisualElement as="span" visualId="components-setup-parts-tsx-span-459-14" className="text-muted-foreground">Phone:</VisualElement> <VisualElement as="span" visualId="components-setup-parts-tsx-span-459-68">{staff.phoneNotes || '—'}</VisualElement>
            </VisualElement>
            <VisualElement as="div" visualId="components-setup-parts-tsx-div-461-12">
              <VisualElement as="span" visualId="components-setup-parts-tsx-span-462-14" className="text-muted-foreground">Emergency contact:</VisualElement>{' '}
              <VisualElement as="span" visualId="components-setup-parts-tsx-span-463-14" className="font-semibold">{staff.emergencyContact || '—'}</VisualElement>
            </VisualElement>
            <VisualElement as="div" visualId="components-setup-parts-tsx-div-465-12">
              <VisualElement as="span" visualId="components-setup-parts-tsx-span-466-14" className="text-muted-foreground">Weekly cap:</VisualElement>{' '}
              <VisualElement as="span" visualId="components-setup-parts-tsx-span-467-14" className="font-mono">{staff.weeklyCapDays} days</VisualElement> ·{' '}
              <VisualElement as="span" visualId="components-setup-parts-tsx-span-468-14" className="text-muted-foreground">Rate:</VisualElement>{' '}
              <VisualElement as="span" visualId="components-setup-parts-tsx-span-469-14" className="font-mono">{staff.hourlyRate !== null ? `$${staff.hourlyRate}/h` : '—'}</VisualElement>
            </VisualElement>
            {staff.notes && <VisualElement as="div" visualId="components-setup-parts-tsx-div-471-28" className="pt-1 text-muted-foreground">Notes: {staff.notes}</VisualElement>}
          </VisualElement>

          <VisualElement as="section" visualId="components-setup-parts-tsx-section-474-10" className="rounded-lg border border-border bg-card p-3.5 space-y-2">
            <VisualElement as="div" visualId="components-setup-parts-tsx-div-475-12" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Leave History ({staffLeaves.length})
            </VisualElement>
            {staffLeaves.length === 0 ? (
              <VisualElement as="p" visualId="components-setup-parts-tsx-p-479-14" className="text-muted-foreground">No leave requests on record.</VisualElement>
            ) : (
              <VisualElement as="div" visualId="components-setup-parts-tsx-div-481-14" className="divide-y divide-border">
                {staffLeaves.map(lr => (
                  <VisualElement as="div" visualId="components-setup-parts-tsx-div-483-18" visualInstance={lr.id} key={lr.id} className="flex items-center justify-between gap-2 py-1.5">
                    <VisualElement as="div" visualId="components-setup-parts-tsx-div-484-20">
                      <VisualElement as="div" visualId="components-setup-parts-tsx-div-485-22" className="font-semibold">
                        {lr.leaveType} · {lr.totalDays}d
                      </VisualElement>
                      <VisualElement as="div" visualId="components-setup-parts-tsx-div-488-22" className="text-xs text-muted-foreground">
                        {shortDate(lr.fromDate)} → {shortDate(lr.toDate)}
                      </VisualElement>
                    </VisualElement>
                    <VisualScope visualId="components-setup-parts-tsx-Pill-492-20"><Pill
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
                  </VisualElement>
                ))}
              </VisualElement>
            )}
          </VisualElement>
        </VisualElement>
      </SheetContent>
    </Sheet>
  );
}

function StaffDialog({ initial, rota, onClose }: { initial: Partial<Staff>; rota: Rota; onClose: () => void }) {
  const [s, setS] = useState({
    id: initial.id,
    name: initial.name ?? '',
    role: initial.role ?? '',
    department: initial.department ?? 'Floor',
    filterGroup: initial.filterGroup ?? 'Floor',
    isManager: initial.isManager ?? false,
    weeklyCapDays: initial.weeklyCapDays ?? 5,
    hourlyRate: initial.hourlyRate ?? null,
    phoneNotes: initial.phoneNotes ?? '',
    notes: initial.notes ?? '',
    email: initial.email ?? '',
    sortOrder: initial.sortOrder ?? rota.data.staff.length,
    active: initial.active ?? true,
    annualLeaveAllowance: initial.annualLeaveAllowance ?? 30,
    emergencyContact: initial.emergencyContact ?? '',
    skills: initial.skills ?? ([] as string[]),
    certExpiryDate: initial.certExpiryDate ?? '',
    hireDate: initial.hireDate ?? '',
    absenceKind: initial.absenceKind ?? '',
    absenceFrom: initial.absenceFrom ?? '',
    absenceTo: initial.absenceTo ?? '',
    birthDate: initial.birthDate ?? '',
    dateOfBirth: initial.dateOfBirth ?? '',
    leftOn: initial.leftOn ?? '',
    patternA: initial.patternA?.length ? initial.patternA : Array(7).fill(''),
    patternB: initial.patternB?.length ? initial.patternB : Array(7).fill(''),
  });
  const save = useRosterMutation(() => saveStaff({ data: s }), 'Staff saved');
  const emailOk = !s.email || /^\S+@\S+\.\S+$/.test(s.email);
  const setPat = (k: 'patternA' | 'patternB', i: number, v: string) =>
    setS({ ...s, [k]: s[k].map((x, j) => (j === i ? (v === '_' ? '' : v) : x)) });
  const toggleSkill = (sk: string) =>
    setS(prev => ({
      ...prev,
      skills: prev.skills.includes(sk) ? prev.skills.filter(x => x !== sk) : [...prev.skills, sk],
    }));

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto rounded-lg">
        <DialogHeader>
          <DialogTitle>{s.id ? `Edit ${s.name}` : 'Add staff member'}</DialogTitle>
        </DialogHeader>
        <VisualElement as="div" visualId="components-setup-parts-tsx-div-561-8" className="grid grid-cols-2 gap-3 text-xs">
          <VisualScope visualId="components-setup-parts-tsx-F-562-10"><F label="Name">
            <VisualElement as={Input} type="text" autoComplete="off" visualId="components-setup-parts-tsx-Input-563-12" value={s.name} onChange={e => setS({ ...s, name: e.target.value })} />
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-565-10"><F label="Role">
            <VisualElement as={Input} type="text" autoComplete="off" aria-label="e.g. Coffee - PIC" visualId="components-setup-parts-tsx-Input-566-12" value={s.role} onChange={e => setS({ ...s, role: e.target.value })} placeholder="e.g. Coffee - PIC" />
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-568-10"><F label="Department">
            <Select
              value={s.department}
              onValueChange={v => setS({ ...s, department: v, filterGroup: GROUP_OF[v] ?? s.filterGroup })}
            >
              <SelectTrigger aria-label="Department">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DEPARTMENTS.map(d => (
                  <SelectItem key={d} value={d}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-585-10"><F label="Weekly cap (days)">
            <VisualElement as={Input} autoComplete="off" visualId="components-setup-parts-tsx-Input-586-12"
              type="number"
              min={1}
              max={7}
              value={s.weeklyCapDays}
              onChange={e => setS({ ...s, weeklyCapDays: Number(e.target.value) || 5 })}
            />
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-594-10"><F label="Annual leave allowance (days)">
            <VisualElement as={Input} autoComplete="off" visualId="components-setup-parts-tsx-Input-595-12"
              type="number"
              step="0.5"
              min={0}
              max={365}
              value={s.annualLeaveAllowance}
              onChange={e => setS({ ...s, annualLeaveAllowance: Number(e.target.value) || 0 })}
            />
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-604-10"><F label="Hourly rate (optional)">
            <VisualElement as={Input} autoComplete="off" visualId="components-setup-parts-tsx-Input-605-12"
              type="number"
              value={s.hourlyRate ?? ''}
              onChange={e => setS({ ...s, hourlyRate: e.target.value ? Number(e.target.value) : null })}
            />
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-611-10"><F label="Phone / contact">
            <VisualElement as={Input} type="text" autoComplete="off" visualId="components-setup-parts-tsx-Input-612-12" value={s.phoneNotes} onChange={e => setS({ ...s, phoneNotes: e.target.value })} />
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-614-10"><F label="Emergency contact">
            <VisualElement as={Input} type="text" autoComplete="off" aria-label="Name & phone" visualId="components-setup-parts-tsx-Input-615-12"
              value={s.emergencyContact}
              onChange={e => setS({ ...s, emergencyContact: e.target.value })}
              placeholder="Name & phone"
            />
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-621-10"><F label="Login email (self-service)">
            <VisualElement as={Input} type="text" autoComplete="off" visualId="components-setup-parts-tsx-Input-622-12" value={s.email} onChange={e => setS({ ...s, email: e.target.value })} />
            {!emailOk && <VisualElement as="p" role="alert" visualId="components-setup-parts-tsx-p-623-25" className="text-xs text-destructive">Enter a valid email.</VisualElement>}
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-625-10"><F label="Hire date">
            <VisualElement as="input" visualId="components-setup-parts-tsx-input-626-12"
              type="date"
              value={s.hireDate}
              onChange={e => setS({ ...s, hireDate: e.target.value })}
              className="h-9 w-full rounded-full border border-border bg-background px-2.5 text-xs"
            />
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-633-10"><F label="Date of birth (team overview)">
            <VisualElement as="input" visualId="components-setup-parts-tsx-input-634-12"
              type="date"
              value={s.dateOfBirth}
              onChange={e => setS({ ...s, dateOfBirth: e.target.value })}
              className="h-9 w-full rounded-full border border-border bg-background px-2.5 text-xs"
            />
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-641-10"><F label="Left on (set when they leave)">
            <VisualElement as="input" visualId="components-setup-parts-tsx-input-642-12"
              type="date"
              value={s.leftOn}
              onChange={e => setS({ ...s, leftOn: e.target.value })}
              className="h-9 w-full rounded-full border border-border bg-background px-2.5 text-xs"
            />
            {s.leftOn !== '' && (
              <VisualElement as="p" visualId="components-setup-parts-tsx-p-649-14" className="text-xs text-muted-foreground">
                Leaving on this date: they drop out of headcount, drafting and the team overview.
              </VisualElement>
            )}
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-654-10"><F label="Certification expiry date">
            <VisualElement as="input" visualId="components-setup-parts-tsx-input-655-12"
              type="date"
              value={s.certExpiryDate}
              onChange={e => setS({ ...s, certExpiryDate: e.target.value })}
              className="h-9 w-full rounded-full border border-border bg-background px-2.5 text-xs"
            />
          </F></VisualScope>
          {s.absenceKind && s.absenceFrom && (
            <VisualElement as="p" visualId="components-setup-parts-tsx-p-663-12" className="col-span-2 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
              {s.absenceKind} leave from {s.absenceFrom} to {s.absenceTo || s.absenceFrom} - managed in Absence Log.
            </VisualElement>
          )}
          <VisualScope visualId="components-setup-parts-tsx-F-667-10"><F label="Notes">
            <VisualElement as={Input} type="text" autoComplete="off" visualId="components-setup-parts-tsx-Input-668-12" value={s.notes} onChange={e => setS({ ...s, notes: e.target.value })} />
          </F></VisualScope>
          <VisualElement as="div" visualId="components-setup-parts-tsx-div-670-10" className="flex items-center gap-2">
            <Switch checked={s.isManager} onCheckedChange={v => setS({ ...s, isManager: v })} />
            <VisualElement as={Label} visualId="components-setup-parts-tsx-Label-672-12">Manager (counts as MOD)</VisualElement>
          </VisualElement>
          <VisualElement as="div" visualId="components-setup-parts-tsx-div-674-10" className="flex items-center gap-2">
            <Switch checked={s.active} onCheckedChange={v => setS({ ...s, active: v })} />
            <VisualElement as={Label} visualId="components-setup-parts-tsx-Label-676-12">Active on roster</VisualElement>
          </VisualElement>
        </VisualElement>

        <VisualElement as="div" visualId="components-setup-parts-tsx-div-680-8" className="mt-2">
          <VisualElement as={Label} visualId="components-setup-parts-tsx-Label-681-10" className="text-xs font-semibold">Skills & Certifications</VisualElement>
          <VisualElement as="div" visualId="components-setup-parts-tsx-div-682-10" className="mt-1.5 flex flex-wrap gap-1.5">
            {SKILL_OPTIONS.map(sk => {
              const active = s.skills.includes(sk);
              return (
                <VisualElement as="button" visualId="components-setup-parts-tsx-button-686-16" visualInstance={sk}
                  key={sk}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleSkill(sk)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs transition-colors active:opacity-70',
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground',
                  )}
                >
                  {sk}
                </VisualElement>
              );
            })}
          </VisualElement>
        </VisualElement>

        {(['patternA', 'patternB'] as const).map(k => (
          <VisualElement as="div" visualId="components-setup-parts-tsx-div-706-10" visualInstance={k} key={k} className="mt-2">
            <VisualElement as={Label} visualId="components-setup-parts-tsx-Label-707-12" className="text-xs">
              {k === 'patternA' ? 'Weekly pattern A' : 'Weekly pattern B (optional, alternates every other week)'}
            </VisualElement>
            <VisualElement as="div" visualId="components-setup-parts-tsx-div-710-12" className="mt-1 grid grid-cols-7 gap-1">
              {WEEK.map((w, i) => (
                <VisualElement as="div" visualId="components-setup-parts-tsx-div-712-16" visualInstance={w} key={w}>
                  <VisualElement as="div" visualId="components-setup-parts-tsx-div-713-18" className="text-center text-xs text-muted-foreground">{w}</VisualElement>
                  <Select value={s[k][i] || '_'} onValueChange={v => setPat(k, i, v)}>
                    <SelectTrigger className="h-9 px-1 text-xs" aria-label={`${k === 'patternA' ? 'Weekly pattern A' : 'Weekly pattern B'} ${w}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="_">—</SelectItem>
                      {rota.data.codes.map(c => (
                        <SelectItem key={c.id} value={c.code}>
                          {c.code}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </VisualElement>
              ))}
            </VisualElement>
          </VisualElement>
        ))}
        <DialogFooter>
          <VisualElement as={Button} visualId="components-setup-parts-tsx-Button-733-10" variant="outline" className="h-9 rounded-full" onClick={onClose}>
            Cancel
          </VisualElement>
          <VisualElement as={Button} visualId="components-setup-parts-tsx-Button-736-10"
            className="h-9 rounded-full"
            disabled={!s.name.trim() || !emailOk || save.isPending}
            title={!s.name.trim() ? 'Enter a staff name' : !emailOk ? 'Enter a valid email or leave it blank' : undefined}
            onClick={() => save.mutate(undefined, { onSuccess: onClose })}
          >
            Save
          </VisualElement>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function F({ label, children }: { label: string; children: React.ReactNode }) {
  // The label is visual only; give the control the same name for assistive tech.
  const child =
    isValidElement(children) && !(children.props as { 'aria-label'?: string })['aria-label']
      ? cloneElement(children as React.ReactElement<{ 'aria-label'?: string }>, { 'aria-label': label })
      : children;
  return (
    <VisualElement as="div" visualId="components-setup-parts-tsx-div-752-4" className="space-y-1">
      <VisualElement as={Label} visualId="components-setup-parts-tsx-Label-753-6" className="text-xs">{label}</VisualElement>
      {child}
    </VisualElement>
  );
}

type CodeSortKey = 'code' | 'label' | 'startTime' | 'breakMinutes' | 'paidHours' | 'isWorkingShift';
type CodeTypeFilter = 'all' | 'working' | 'nonWorking';

/** Opening balances, corrections, carry-overs and settlements - the lines behind a balance. */
function LeaveLedger({ staff, rota }: { staff: Staff; rota: Rota }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(todayIso());
  const [type, setType] = useState<(typeof LEAVE_ADJUSTMENT_TYPES)[number]>('Correction');
  const [days, setDays] = useState('');
  const [note, setNote] = useState('');
  const save = useRosterMutation(
    () => saveLeaveAdjustment({ data: { staffId: staff.id, date, type, days: Number(days), note } }),
    'Leave ledger line added',
  );
  const remove = useRosterMutation((id: string) => deleteLeaveAdjustment({ data: { id } }), 'Leave ledger line removed');
  const rows = rota.data.leaveAdjustments.filter(a => a.staffId === staff.id).sort((a, b) => b.date.localeCompare(a.date));
  const valid = Number.isFinite(Number(days)) && Number(days) !== 0;
  return (
    <VisualElement as="section" visualId="components-setup-parts-tsx-section-777-4" className="rounded-lg border border-border bg-card p-3.5">
      <VisualElement as="div" visualId="components-setup-parts-tsx-div-778-6" className="mb-2 flex items-center justify-between gap-2">
        <VisualElement as="div" visualId="components-setup-parts-tsx-div-779-8" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Leave ledger ({rows.length})
        </VisualElement>
        <VisualElement as={Button} visualId="components-setup-parts-tsx-Button-782-8"
          variant="outline"
          className="h-11 sm:h-9 rounded-full border-primary px-3 text-xs font-normal text-accent hover:bg-primary/5"
          onClick={() => setOpen(o => !o)}
        >
          <Plus className="mr-1 h-3 w-3" /> {open ? 'Close' : 'Add line'}
        </VisualElement>
      </VisualElement>
      {open && (
        <VisualElement as="div" visualId="components-setup-parts-tsx-div-791-8" className="mb-2 space-y-2 rounded-lg bg-muted/60 p-2">
          <VisualElement as="div" visualId="components-setup-parts-tsx-div-792-10" className="grid grid-cols-3 gap-2">
            <VisualElement as={Input} autoComplete="off" visualId="components-setup-parts-tsx-Input-793-12"
              type="date"
              value={date}
              onChange={e => setDate(e.target.value)}
              className="h-9 rounded-lg text-xs"
              aria-label="Adjustment date"
            />
            <Select value={type} onValueChange={v => setType(v as typeof type)}>
              <SelectTrigger className="h-9 rounded-lg text-xs" aria-label="Adjustment type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LEAVE_ADJUSTMENT_TYPES.map(t => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <VisualElement as={Input} autoComplete="off" visualId="components-setup-parts-tsx-Input-812-12"
              type="number"
              step="0.5"
              placeholder="Days"
              value={days}
              onChange={e => setDays(e.target.value)}
              className="h-9 rounded-lg text-xs"
              aria-label="Days, negative to deduct"
              title="Positive to add days, negative to deduct"
            />
          </VisualElement>
          <VisualElement as={Input} type="text" autoComplete="off" aria-label="Note (why)" visualId="components-setup-parts-tsx-Input-823-10"
            placeholder="Note (why)"
            value={note}
            onChange={e => setNote(e.target.value)}
            className="h-9 rounded-lg text-xs"
          />
          <VisualElement as={Button} visualId="components-setup-parts-tsx-Button-829-10"
            className="h-11 sm:h-9 w-full rounded-full text-xs font-normal"
            disabled={!valid || save.isPending}
            title={!valid ? 'Enter a non-zero number of days' : undefined}
            onClick={() =>
              save.mutate(undefined, {
                onSuccess: () => {
                  setDays('');
                  setNote('');
                  setOpen(false);
                },
              })
            }
          >
            Add ledger line
          </VisualElement>
        </VisualElement>
      )}
      {rows.length === 0 ? (
        <VisualElement as="p" visualId="components-setup-parts-tsx-p-848-8" className="text-xs text-muted-foreground">
          No adjustments yet. Until one is added the balance is simply accrual minus approved leave.
        </VisualElement>
      ) : (
        <VisualElement as="ul" visualId="components-setup-parts-tsx-ul-852-8" className="divide-y divide-border text-xs">
          {rows.map(a => (
            <VisualElement as="li" visualId="components-setup-parts-tsx-li-854-12" visualInstance={a.id} key={a.id} className="flex items-center justify-between gap-2 py-1">
              <VisualElement as="span" visualId="components-setup-parts-tsx-span-855-14" className="min-w-0 flex-1 truncate">
                <VisualElement as="span" visualId="components-setup-parts-tsx-span-856-16" className="font-mono">{a.date}</VisualElement> · {a.type} ·{' '}
                <VisualElement as="span" visualId="components-setup-parts-tsx-span-857-16" className={cn('font-semibold tabular-nums', a.days < 0 ? 'text-destructive' : 'text-success')}>
                  {a.days > 0 ? '+' : ''}
                  {a.days}d
                </VisualElement>
                {a.note && <VisualElement as="span" visualId="components-setup-parts-tsx-span-861-27" className="text-muted-foreground"> - {a.note}</VisualElement>}
              </VisualElement>
              <VisualElement as="button" visualId="components-setup-parts-tsx-button-863-14"
                type="button"
                aria-label={`Remove ${a.description || a.type} line`}
                className="shrink-0 text-muted-foreground hover:text-destructive"
                onClick={() => remove.mutate(a.id)}
              >
                <Trash2 className="h-3 w-3" />
              </VisualElement>
            </VisualElement>
          ))}
        </VisualElement>
      )}
    </VisualElement>
  );
}

export function CodesTab({ rota }: { rota: Rota }) {
  const [edit, setEdit] = useState<Partial<ShiftCode> | null>(null);
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState<CodeTypeFilter>('all');
  const [sort, setSort] = useState<SortState<CodeSortKey>>(null);
  const remove = useRosterMutation((id: string) => deleteShiftCode({ data: { id } }), 'Code removed');

  const list = useMemo(() => {
    const query = q.trim().toLowerCase();
    const filtered = rota.data.codes.filter(c => {
      if (typeFilter === 'working' && !c.isWorkingShift) return false;
      if (typeFilter === 'nonWorking' && c.isWorkingShift) return false;
      if (query && !c.code.toLowerCase().includes(query) && !c.label.toLowerCase().includes(query)) return false;
      return true;
    });
    if (!sort) return filtered;
    const mul = sort.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sort.key === 'code') return a.code.localeCompare(b.code) * mul;
      if (sort.key === 'label') return a.label.localeCompare(b.label) * mul;
      if (sort.key === 'startTime') return a.startTime.localeCompare(b.startTime) * mul;
      if (sort.key === 'breakMinutes') return (a.breakMinutes - b.breakMinutes) * mul;
      if (sort.key === 'paidHours') return (a.paidHours - b.paidHours) * mul;
      return (Number(a.isWorkingShift) - Number(b.isWorkingShift)) * mul;
    });
  }, [rota.data.codes, q, typeFilter, sort]);

  return (
    <VisualElement as="div" visualId="components-setup-parts-tsx-div-907-4" className="rounded-lg border border-border bg-card">
      <VisualElement as="div" visualId="components-setup-parts-tsx-div-908-6" className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3">
        <VisualElement as="div" visualId="components-setup-parts-tsx-div-909-8" className="flex flex-wrap items-center gap-2">
          <VisualElement as="div" visualId="components-setup-parts-tsx-div-910-10" className="flex h-9 items-center rounded-full border border-border bg-card p-0.5">
            {(
              [
                ['all', 'All'],
                ['working', 'Working shifts'],
                ['nonWorking', 'Off / Status'],
              ] as const
            ).map(([k, lbl]) => (
              <VisualElement as="button" visualId="components-setup-parts-tsx-button-918-14" visualInstance={k}
                key={k}
                type="button"
                aria-pressed={typeFilter === k}
                onClick={() => setTypeFilter(k)}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-normal transition-colors active:opacity-70',
                  typeFilter === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {lbl}
              </VisualElement>
            ))}
          </VisualElement>
          <VisualScope visualId="components-setup-parts-tsx-SearchInput-932-10"><SearchInput value={q} onChange={setQ} placeholder="Search code or label…" /></VisualScope>
        </VisualElement>
        <VisualElement as={Button} visualId="components-setup-parts-tsx-Button-934-8" className="h-9 rounded-full px-4 text-xs font-normal" onClick={() => setEdit({})}>
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          Add code
        </VisualElement>
      </VisualElement>
      <VisualElement as="div" visualId="components-setup-parts-tsx-div-939-6" className="overflow-auto">
        <VisualElement as="table" visualId="components-setup-parts-tsx-table-940-8" className="w-full text-xs">
          <VisualElement as="thead" visualId="components-setup-parts-tsx-thead-941-10" className="bg-muted text-left text-xs text-muted-foreground">
            <VisualElement as="tr" visualId="components-setup-parts-tsx-tr-942-12">
              <VisualScope visualId="components-setup-parts-tsx-SortableHeader-943-14"><SortableHeader
                label="Code"
                sortKey="code"
                sort={sort}
                onSort={setSort}
                defaultDir="asc"
                align="left"
                className="px-3"
              /></VisualScope>
              <VisualScope visualId="components-setup-parts-tsx-SortableHeader-952-14"><SortableHeader label="Label" sortKey="label" sort={sort} onSort={setSort} defaultDir="asc" align="left" /></VisualScope>
              <VisualScope visualId="components-setup-parts-tsx-SortableHeader-953-14"><SortableHeader label="Start" sortKey="startTime" sort={sort} onSort={setSort} defaultDir="asc" align="left" /></VisualScope>
              <VisualElement as="th" visualId="components-setup-parts-tsx-th-954-14" className="px-2 py-2 font-semibold">End</VisualElement>
              <VisualScope visualId="components-setup-parts-tsx-SortableHeader-955-14"><SortableHeader label="Break" sortKey="breakMinutes" sort={sort} onSort={setSort} align="left" /></VisualScope>
              <VisualScope visualId="components-setup-parts-tsx-SortableHeader-956-14"><SortableHeader label="Worked hrs" sortKey="paidHours" sort={sort} onSort={setSort} align="left" /></VisualScope>
              <VisualScope visualId="components-setup-parts-tsx-SortableHeader-957-14"><SortableHeader label="Kind" sortKey="isWorkingShift" sort={sort} onSort={setSort} align="left" /></VisualScope>
              <VisualElement as="th" visualId="components-setup-parts-tsx-th-958-14" />
            </VisualElement>
          </VisualElement>
          <VisualElement as="tbody" visualId="components-setup-parts-tsx-tbody-961-10">
            {list.length === 0 ? (
              <VisualElement as="tr" visualId="components-setup-parts-tsx-tr-963-14">
                <VisualElement as="td" visualId="components-setup-parts-tsx-td-964-16" colSpan={8} className="px-6 py-8 text-center text-xs text-muted-foreground">
                  No shift codes match the current filters.
                </VisualElement>
              </VisualElement>
            ) : (
              list.map(c => (
                <VisualElement as="tr" visualId="components-setup-parts-tsx-tr-970-16" visualInstance={c.id} key={c.id} className="border-t border-border hover:bg-muted/20">
                  <VisualElement as="td" visualId="components-setup-parts-tsx-td-971-18" className="px-3 py-1.5">
                    <VisualScope visualId="components-setup-parts-tsx-ShiftChip-972-20"><ShiftChip code={c.code} rota={rota} /></VisualScope>
                  </VisualElement>
                  <VisualElement as="td" visualId="components-setup-parts-tsx-td-974-18">{c.label}</VisualElement>
                  <VisualElement as="td" visualId="components-setup-parts-tsx-td-975-18" className="font-mono tabular-nums">{c.startTime}</VisualElement>
                  <VisualElement as="td" visualId="components-setup-parts-tsx-td-976-18" className="font-mono tabular-nums">{c.endTime}</VisualElement>
                  <VisualElement as="td" visualId="components-setup-parts-tsx-td-977-18" className="font-mono tabular-nums">{c.breakMinutes}m</VisualElement>
                  <VisualElement as="td" visualId="components-setup-parts-tsx-td-978-18" className="font-mono tabular-nums">{hoursForCode(c)}</VisualElement>
                  <VisualElement as="td" visualId="components-setup-parts-tsx-td-979-18">{c.kind || (c.isWorkingShift ? 'Working' : 'Off')}</VisualElement>
                  <VisualElement as="td" visualId="components-setup-parts-tsx-td-980-18" className="whitespace-nowrap pr-2 text-right">
                    <VisualElement as={Button} visualId="components-setup-parts-tsx-Button-981-20"
                      aria-label="Edit"
                      size="icon"
                      variant="ghost"
                      className="h-9 w-9 rounded-full"
                      onClick={() => setEdit(c)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </VisualElement>
                    <VisualScope visualId="components-setup-parts-tsx-ConfirmDelete-990-20"><ConfirmDelete what={c.code} onConfirm={() => remove.mutate(c.id)} /></VisualScope>
                  </VisualElement>
                </VisualElement>
              ))
            )}
          </VisualElement>
        </VisualElement>
      </VisualElement>
      {edit && <VisualScope visualId="components-setup-parts-tsx-CodeDialog-998-15"><CodeDialog initial={edit} count={rota.data.codes.length} onClose={() => setEdit(null)} /></VisualScope>}
    </VisualElement>
  );
}

function CodeDialog({ initial, count, onClose }: { initial: Partial<ShiftCode>; count: number; onClose: () => void }) {
  const [c, setC] = useState({
    id: initial.id,
    code: initial.code ?? '',
    label: initial.label ?? 'Opening',
    startTime: initial.startTime ?? '',
    endTime: initial.endTime ?? '',
    breakMinutes: initial.breakMinutes ?? 60,
    paidHours: initial.paidHours ?? 10,
    colorHex: initial.colorHex ?? '#cfe8ff',
    isWorkingShift: initial.isWorkingShift ?? true,
    kind: initial.kind || (initial.isWorkingShift === false ? 'Off' : 'Working'),
    sortOrder: initial.sortOrder ?? count,
  });
  const save = useRosterMutation(() => saveShiftCode({ data: c }), 'Code saved');
  const timeOk = !c.isWorkingShift || (/^\d{2}:\d{2}$/.test(c.startTime) && /^\d{2}:\d{2}$/.test(c.endTime));
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="rounded-lg">
        <DialogHeader>
          <DialogTitle>{c.id ? 'Edit' : 'Add'} shift code</DialogTitle>
        </DialogHeader>
        <VisualElement as="div" visualId="components-setup-parts-tsx-div-1025-8" className="grid grid-cols-2 gap-3 text-xs">
          <VisualScope visualId="components-setup-parts-tsx-F-1026-10"><F label="Code">
            <VisualElement as={Input} type="text" autoComplete="off" aria-label="07:00-18:00" visualId="components-setup-parts-tsx-Input-1027-12" value={c.code} onChange={e => setC({ ...c, code: e.target.value })} placeholder="07:00-18:00" />
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-1029-10"><F label="Label">
            <VisualElement as={Input} type="text" autoComplete="off" aria-label="Opening / Mid / Closing" visualId="components-setup-parts-tsx-Input-1030-12"
              value={c.label}
              onChange={e => setC({ ...c, label: e.target.value })}
              placeholder="Opening / Mid / Closing"
            />
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-1036-10"><F label="Start (HH:MM)">
            <VisualElement as={Input} type="text" autoComplete="off" visualId="components-setup-parts-tsx-Input-1037-12" value={c.startTime} onChange={e => setC({ ...c, startTime: e.target.value })} />
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-1039-10"><F label="End (HH:MM)">
            <VisualElement as={Input} type="text" autoComplete="off" visualId="components-setup-parts-tsx-Input-1040-12" value={c.endTime} onChange={e => setC({ ...c, endTime: e.target.value })} />
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-1042-10"><F label="Break (min)">
            <VisualElement as={Input} autoComplete="off" visualId="components-setup-parts-tsx-Input-1043-12"
              type="number"
              value={c.breakMinutes}
              onChange={e => setC({ ...c, breakMinutes: Number(e.target.value) })}
            />
          </F></VisualScope>
          <VisualElement as="div" visualId="components-setup-parts-tsx-div-1049-10" className="space-y-1">
            <VisualElement as={Label} visualId="components-setup-parts-tsx-Label-1050-12" className="text-xs">Hours on site</VisualElement>
            <VisualElement as="div" visualId="components-setup-parts-tsx-div-1051-12" className="flex h-9 items-center rounded-full border border-border bg-muted px-3 font-mono text-xs">
              {c.kind === 'Working' || c.isWorkingShift ? `${hoursForCode({ ...c, isWorkingShift: true })}h` : '—'}
            </VisualElement>
            <VisualElement as="p" visualId="components-setup-parts-tsx-p-1054-12" className="text-xs text-muted-foreground">
              From the shift times, break included - 07:00–18:00 with an hour is 11h.
            </VisualElement>
          </VisualElement>
          <VisualScope visualId="components-setup-parts-tsx-F-1058-10"><F label="Colour">
            <VisualElement as="input" visualId="components-setup-parts-tsx-input-1059-12"
              type="color"
              value={c.colorHex}
              onChange={e => setC({ ...c, colorHex: e.target.value })}
              className="h-9 w-full rounded-lg border border-border"
            />
          </F></VisualScope>
          <VisualScope visualId="components-setup-parts-tsx-F-1066-10"><F label="Kind">
            <Select
              value={c.kind || (c.isWorkingShift ? 'Working' : 'Off')}
              onValueChange={v => setC({ ...c, kind: v as CodeKind, isWorkingShift: v === 'Working' })}
            >
              <SelectTrigger className="h-9 rounded-full text-sm font-normal" aria-label="Kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CODE_KINDS.map(k => (
                  <SelectItem key={k} value={k}>
                    {k}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </F></VisualScope>
        </VisualElement>
        {!timeOk && <VisualElement as="p" role="alert" visualId="components-setup-parts-tsx-p-1084-20" className="text-xs text-destructive">Working shifts need start and end times like 07:00.</VisualElement>}
        <DialogFooter>
          <VisualElement as={Button} visualId="components-setup-parts-tsx-Button-1086-10" variant="outline" className="h-9 rounded-full" onClick={onClose}>
            Cancel
          </VisualElement>
          <VisualElement as={Button} visualId="components-setup-parts-tsx-Button-1089-10"
            className="h-9 rounded-full"
            disabled={!c.code || !timeOk || save.isPending}
            title={
              !c.code ? 'Enter a shift code' : !timeOk ? 'Working shifts need start and end times like 07:00' : undefined
            }
            onClick={() => save.mutate(undefined, { onSuccess: onClose })}
          >
            Save
          </VisualElement>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
