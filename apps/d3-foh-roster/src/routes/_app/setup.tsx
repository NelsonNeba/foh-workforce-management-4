import { VisualElement, VisualScope } from '../../components/visual-content';
import { createFileRoute } from '@tanstack/react-router';
import { queryOptions, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { CheckCircle2, Trash2, XCircle } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@project/components/ui/tabs';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { Switch } from '@project/components/ui/switch';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@project/components/ui/alert-dialog';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { cn } from '@project/components/lib/utils';
import { RouteError, PageHeader, PageSkeleton } from '../../components/bits';
import { CodesTab, StaffTab } from '../../components/setup-parts';
import { monthQuery, useMonthRota, useRosterMutation } from '../../lib/queries';
import { addDays, monthDays, todayIso, unclassifiedRuns, type Rota } from '../../lib/rota';
import { failingRuns } from '../../lib/automation-log';
import { automationHealthQuery } from '../../lib/queries';
import { addAdmin, listAdmins, removeAdmin, saveSettings } from '../../lib/roster.functions';
import { LIEU_TYPES } from '../../lib/types';

export const Route = createFileRoute('/_app/setup')({
  validateSearch: (s: Record<string, unknown>): { person?: string } =>
    typeof s.person === 'string' ? { person: s.person } : {},
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.query(monthQuery(todayIso().slice(0, 7))),
      context.queryClient.query(automationHealthQuery),
      context.queryClient.query(adminsQuery),
    ]),
  head: () => ({ meta: [{ title: 'Setup · D3 FOH' }] }),
  pendingComponent: PageSkeleton,
  errorComponent: RouteError,
  component: SetupPage,
});

function SetupPage() {
  const { person } = Route.useSearch();
  const ym = todayIso().slice(0, 7);
  const { rota } = useMonthRota(ym);
  return (
    <VisualElement as="div" visualId="routes--app-setup-tsx-div-42-4">
      <VisualScope visualId="routes--app-setup-tsx-PageHeader-43-6"><PageHeader title="Setup" subtitle="Staff, shift codes, rules, coverage targets and data health." /></VisualScope>
      <VisualElement as="div" visualId="routes--app-setup-tsx-div-44-6" className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <Tabs defaultValue="staff">
          <TabsList className="mb-4 h-auto max-w-full flex-wrap rounded-full border border-border bg-card p-1 sm:h-9 sm:flex-nowrap">
            <TabsTrigger
              value="staff"
              className="min-h-11 rounded-full px-3 text-xs font-normal data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:min-h-8"
            >
              Staff
            </TabsTrigger>
            <TabsTrigger
              value="codes"
              className="min-h-11 rounded-full px-3 text-xs font-normal data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:min-h-8"
            >
              Shift codes
            </TabsTrigger>
            <TabsTrigger
              value="rules"
              className="min-h-11 rounded-full px-3 text-xs font-normal data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:min-h-8"
            >
              Rules & targets
            </TabsTrigger>
            <TabsTrigger
              value="access"
              className="min-h-11 rounded-full px-3 text-xs font-normal data-[state=active]:bg-primary data-[state=active]:text-primary-foreground sm:min-h-8"
            >
              Manager access
            </TabsTrigger>
          </TabsList>
          <TabsContent value="staff" className="mt-0">
            <VisualScope visualId="routes--app-setup-tsx-StaffTab-73-12" key={person} visualInstance={person}><StaffTab key={person} rota={rota} person={person} /></VisualScope>
          </TabsContent>
          <TabsContent value="codes" className="mt-0">
            <VisualScope visualId="routes--app-setup-tsx-CodesTab-76-12"><CodesTab rota={rota} /></VisualScope>
          </TabsContent>
          <TabsContent value="rules" className="mt-0">
            <VisualScope visualId="routes--app-setup-tsx-RulesTab-79-12"><RulesTab rota={rota} /></VisualScope>
          </TabsContent>
          <TabsContent value="access" className="mt-0">
            <VisualScope visualId="routes--app-setup-tsx-AccessTab-82-12"><AccessTab /></VisualScope>
          </TabsContent>
        </Tabs>
        <VisualScope visualId="routes--app-setup-tsx-Checklist-85-8"><Checklist rota={rota} days={monthDays(ym)} /></VisualScope>
      </VisualElement>
    </VisualElement>
  );
}

const RULES: [string, string][] = [
  ['minRestHours', 'Minimum rest between shifts (hours)'],
  ['maxConsecutiveDays', 'Maximum consecutive working days'],
  ['minManagersPerDay', 'Minimum managers on duty per day'],
  ['phLieuRate', 'PH lieu days earned per PH worked'],
  ['phLieuAlert', 'Flag lieu balance above (days)'],
];
const COVER = ['Floor', 'Coffee', 'Bar', 'Total'];

function RulesTab({ rota }: { rota: Rota }) {
  const st = rota.settings;
  const [v, setV] = useState<Record<string, string>>(() => {
    const o: Record<string, string> = {};
    for (const [k] of RULES) o[k] = String(st[k as keyof typeof st]);
    o.utcOffset = String(st.utcOffset);
    o.swapPostingEnabled = st.swapPostingEnabled ? '1' : '0';
    for (const c of COVER)
      for (const p of ['weekday', 'weekend'] as const) o[`cover.${c}.${p}`] = String(st.cover[c]?.[p] ?? 0);
    return o;
  });
  // The UTC offset is the one value that may legitimately be negative.
  const invalid = Object.entries(v).some(
    ([k, x]) => x === '' || !Number.isFinite(Number(x)) || (k !== 'utcOffset' && Number(x) < 0),
  );
  const save = useRosterMutation(
    () => saveSettings({ data: { values: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Number(x)])) } }),
    'Rules saved',
  );
  const field = (k: string, label?: string) => (
    <VisualElement as={Input} autoComplete="off" visualId="routes--app-setup-tsx-Input-120-4"
      type="number"
      step="0.5"
      value={v[k]}
      onChange={e => setV({ ...v, [k]: e.target.value })}
      className="h-11 w-24 rounded-full text-center font-mono sm:h-9"
      aria-label={label ?? k}
    />
  );
  return (
    <VisualElement as="div" visualId="routes--app-setup-tsx-div-129-4" className="space-y-6 rounded-lg border border-border bg-card p-4 sm:p-6">
      <VisualElement as="div" visualId="routes--app-setup-tsx-div-130-6" className="grid gap-3 sm:grid-cols-2">
        {RULES.map(([k, label]) => (
          <VisualElement as="div" visualId="routes--app-setup-tsx-div-132-10" visualInstance={k} key={k} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3.5">
            <VisualElement as={Label} visualId="routes--app-setup-tsx-Label-133-12" className="text-sm font-normal">{label}</VisualElement>
            {field(k, label)}
          </VisualElement>
        ))}
        <VisualElement as="div" visualId="routes--app-setup-tsx-div-137-8" className="flex items-center justify-between gap-3 rounded-lg border border-border p-3.5 sm:col-span-2">
          <VisualElement as="div" visualId="routes--app-setup-tsx-div-138-10">
            <VisualElement as={Label} visualId="routes--app-setup-tsx-Label-139-12" className="text-sm font-normal">Venue UTC offset (hours, Dubai = 4)</VisualElement>
            <VisualElement as="p" visualId="routes--app-setup-tsx-p-140-12" className="text-xs text-muted-foreground">
              Decides when "today" turns over - for the server and for every browser.
            </VisualElement>
          </VisualElement>
          <VisualElement as={Input} autoComplete="off" aria-label="Venue UTC offset (hours, Dubai = 4)" visualId="routes--app-setup-tsx-Input-144-10"
            type="number"
            step="0.5"
            min={-12}
            max={14}
            value={v.utcOffset}
            onChange={e => setV({ ...v, utcOffset: e.target.value })}
            className="h-11 w-24 rounded-full text-center font-mono sm:h-9"
          />
        </VisualElement>
        <VisualElement as="div" visualId="routes--app-setup-tsx-div-154-8" className="flex items-center justify-between gap-3 rounded-lg border border-border p-3.5 sm:col-span-2">
          <VisualElement as="div" visualId="routes--app-setup-tsx-div-155-10">
            <VisualElement as={Label} visualId="routes--app-setup-tsx-Label-156-12" className="text-sm font-normal">Staff may post shifts to the Open Shift board</VisualElement>
            <VisualElement as="p" visualId="routes--app-setup-tsx-p-157-12" className="text-xs text-muted-foreground">
              Off: "Post as Open Shift" is disabled and the server refuses new board posts. Direct 1-to-1 swaps stay
              available, and offers already on the board can still be claimed.
            </VisualElement>
          </VisualElement>
          <Switch
            checked={v.swapPostingEnabled === '1'}
            onCheckedChange={c => setV({ ...v, swapPostingEnabled: c ? '1' : '0' })}
            aria-label="Allow staff to post shifts to the Open Shift board"
          />
        </VisualElement>
      </VisualElement>
      <VisualElement as="div" visualId="routes--app-setup-tsx-div-169-6">
        <VisualElement as="h3" visualId="routes--app-setup-tsx-h3-170-8" className="mb-3 text-sm font-semibold">Minimum daily cover</VisualElement>
        <VisualElement as="div" visualId="routes--app-setup-tsx-div-171-8" className="-mx-1 overflow-x-auto px-1">
        <VisualElement as="table" visualId="routes--app-setup-tsx-table-172-8" className="min-w-[20rem] text-sm">
          <VisualElement as="thead" visualId="routes--app-setup-tsx-thead-173-10" className="text-xs text-muted-foreground">
            <VisualElement as="tr" visualId="routes--app-setup-tsx-tr-174-12">
              <VisualElement as="th" visualId="routes--app-setup-tsx-th-175-14" className="pr-6 text-left font-semibold">Department</VisualElement>
              <VisualElement as="th" visualId="routes--app-setup-tsx-th-176-14" className="px-2 font-semibold">Weekday</VisualElement>
              <VisualElement as="th" visualId="routes--app-setup-tsx-th-177-14" className="px-2 font-semibold">Sat–Sun</VisualElement>
            </VisualElement>
          </VisualElement>
          <VisualElement as="tbody" visualId="routes--app-setup-tsx-tbody-180-10">
            {COVER.map(c => (
              <VisualElement as="tr" visualId="routes--app-setup-tsx-tr-182-14" visualInstance={c} key={c}>
                <VisualElement as="td" visualId="routes--app-setup-tsx-td-183-16" className="py-1.5 pr-6 font-semibold">{c === 'Total' ? 'Total (all departments)' : c}</VisualElement>
                <VisualElement as="td" visualId="routes--app-setup-tsx-td-184-16" className="px-2">{field(`cover.${c}.weekday`, `${c} weekday cover`)}</VisualElement>
                <VisualElement as="td" visualId="routes--app-setup-tsx-td-185-16" className="px-2">{field(`cover.${c}.weekend`, `${c} weekend cover`)}</VisualElement>
              </VisualElement>
            ))}
          </VisualElement>
        </VisualElement>
        </VisualElement>
      </VisualElement>
      {invalid && <VisualElement as="p" role="alert" visualId="routes--app-setup-tsx-p-192-18" className="text-xs text-destructive">Every value must be a number of 0 or more.</VisualElement>}
      <VisualElement as={Button} visualId="routes--app-setup-tsx-Button-193-6"
        className="h-11 rounded-full px-6 text-sm font-normal sm:h-9"
        disabled={invalid || save.isPending}
        title={invalid ? 'Every value must be a number of 0 or more' : undefined}
        onClick={() => save.mutate(undefined)}
      >
        {save.isPending ? 'Saving…' : 'Save rules'}
      </VisualElement>
    </VisualElement>
  );
}

const adminsQuery = queryOptions({ queryKey: ['admins'], queryFn: () => listAdmins() });

function AccessTab() {
  const qc = useQueryClient();
  const { data: admins } = useSuspenseQuery(adminsQuery);
  const isLoading = false;
  const [email, setEmail] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['admins'] });
  const add = useMutation({
    mutationFn: () => addAdmin({ data: { email, name: '' } }),
    onSuccess: async () => {
      await refresh();
      setEmail('');
      toast.success('Manager access granted');
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (id: string) => removeAdmin({ data: { id } }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });
  const valid = /^\S+@\S+\.\S+$/.test(email);
  const [revoke, setRevoke] = useState<string | null>(null);
  return (
    <VisualElement as="div" visualId="routes--app-setup-tsx-div-229-4" className="rounded-lg border border-border bg-card p-6">
      <VisualElement as="p" visualId="routes--app-setup-tsx-p-230-6" className="mb-4 text-sm text-muted-foreground">
        People listed here see the manager admin modules. Everyone else who signs in only sees their own shifts (matched by
        the login email on their staff profile).
      </VisualElement>
      <VisualElement as="div" visualId="routes--app-setup-tsx-div-234-6" className="mb-5 flex flex-wrap gap-2.5">
        <VisualElement as={Input} type="email" inputMode="email" autoComplete="email" aria-label="manager@example.com" visualId="routes--app-setup-tsx-Input-235-8"
          placeholder="manager@example.com"
          value={email}
          onChange={e => setEmail(e.target.value)}
          className="h-11 w-full rounded-full px-4 sm:h-9 sm:w-auto sm:max-w-xs"
        />
        <VisualElement as={Button} visualId="routes--app-setup-tsx-Button-241-8"
          className="h-11 rounded-full px-5 text-sm font-normal sm:h-9"
          disabled={!valid || add.isPending}
          title={!valid ? 'Enter a full email address' : undefined}
          onClick={() => add.mutate()}
        >
          Grant access
        </VisualElement>
      </VisualElement>
      {isLoading ? (
        <VisualElement as="p" visualId="routes--app-setup-tsx-p-251-8" className="text-sm text-muted-foreground">Loading…</VisualElement>
      ) : (
        <VisualElement as="ul" visualId="routes--app-setup-tsx-ul-253-8" className="divide-y divide-border rounded-lg border border-border">
          {admins.map(a => (
            <VisualElement as="li" visualId="routes--app-setup-tsx-li-255-12" visualInstance={a.id} key={a.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
              {a.email}
              <VisualElement as={Button} visualId="routes--app-setup-tsx-Button-257-14"
                aria-label={`Remove manager access for ${a.email}`}
                size="icon"
                variant="ghost"
                className="h-11 w-11 rounded-full sm:h-9 sm:w-9"
                onClick={() => setRevoke(a.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </VisualElement>
            </VisualElement>
          ))}
        </VisualElement>
      )}
      <AlertDialog open={!!revoke} onOpenChange={o2 => !o2 && setRevoke(null)}>
        <AlertDialogContent className="rounded-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove manager access?</AlertDialogTitle>
            <AlertDialogDescription>
              {admins.find(a => a.id === revoke)?.email ?? 'This person'} will no longer see the manager admin modules. Their own shifts stay.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11 rounded-full sm:h-9">Keep access</AlertDialogCancel>
            <AlertDialogAction className="h-11 rounded-full sm:h-9" onClick={() => { if (revoke) remove.mutate(revoke); setRevoke(null); }}>Remove access</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </VisualElement>
  );
}

function Checklist({ rota, days }: { rota: Rota; days: string[] }) {
  const { data } = rota;
  // Fetched separately from the roster: the log is not part of the roster payload.
  const { data: health } = useSuspenseQuery(automationHealthQuery);
  const ids = new Set(data.staff.map(s => s.id));
  const codes = new Set(data.codes.map(c => c.code));
  const monthEntries = data.entries.filter(e => e.date >= days[0] && e.date <= days[days.length - 1]);
  const names = data.staff.map(s => s.name.trim().toLowerCase());
  const checks: [string, number][] = [
    [
      'Staff in Setup but missing from the Schedule',
      rota.staff.filter(s => !monthEntries.some(e => e.staffId === s.id && e.code)).length,
    ],
    [
      'Schedule rows for people not in Setup',
      new Set(monthEntries.filter(e => !ids.has(e.staffId)).map(e => e.staffId)).size,
    ],
    [
      'Shift codes in the rota not in SHIFT CODES',
      new Set(monthEntries.filter(e => e.code && !codes.has(e.code)).map(e => e.code)).size,
    ],
    ['Duplicate staff names', names.length - new Set(names).size],
    ['Staff without a department', data.staff.filter(s => !s.department).length],
    [
      'PH log rows with unknown name, bad date or amount',
      data.lieu.filter(l => !ids.has(l.staffId) || !l.date || !Number.isFinite(l.amount) || l.amount === 0).length,
    ],
    ['Staff who took more PH lieu than they hold', rota.staff.filter(s => rota.lieu(s.id).balance < 0).length],
    ['Departments without a filter group', data.staff.filter(s => s.department && !s.filterGroup).length],
    [
      'Log rows with an unrecognised Type',
      data.lieu.filter(l => !(LIEU_TYPES as readonly string[]).includes(l.type)).length,
    ],
    ['Sick days on the Schedule not yet classified', unclassifiedRuns(rota, days).length],
    ['Automations whose last run failed to send', failingRuns(health).length],
    ['Staff with no email (alerts do not reach them)', rota.staff.filter(x => x.active && !x.email.trim()).length],
    [
      'Certificates expired or expiring within 30 days',
      rota.staff.filter(x => x.certExpiryDate && x.certExpiryDate <= addDays(days[days.length - 1], 30)).length,
    ],
  ];
  const ok = checks.filter(c => c[1] === 0).length;
  return (
    <VisualElement as="aside" visualId="routes--app-setup-tsx-aside-317-4" className="h-fit rounded-lg border border-border bg-card">
      <VisualElement as="div" visualId="routes--app-setup-tsx-div-318-6" className="border-b border-border px-5 py-3.5">
        <VisualElement as="div" visualId="routes--app-setup-tsx-div-319-8" className="text-sm font-semibold">Data integrity checklist</VisualElement>
        <VisualElement as="div" visualId="routes--app-setup-tsx-div-320-8" className={cn('text-xs', ok === checks.length ? 'text-success' : 'text-destructive')}>
          {ok} / {checks.length} OK · this month
        </VisualElement>
      </VisualElement>
      <VisualElement as="ul" visualId="routes--app-setup-tsx-ul-324-6" className="divide-y divide-border">
        {checks.map(([label, n]) => (
          <VisualElement as="li" visualId="routes--app-setup-tsx-li-326-10" visualInstance={label} key={label} className="flex items-start gap-2.5 px-5 py-2.5 text-xs">
            {n === 0 ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
            ) : (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            )}
            <VisualElement as="span" visualId="routes--app-setup-tsx-span-332-12" className="flex-1">{label}</VisualElement>
            <VisualElement as="span" visualId="routes--app-setup-tsx-span-333-12" className={cn('font-mono font-semibold tabular-nums', n ? 'text-destructive' : 'text-muted-foreground')}>
              {n}
            </VisualElement>
          </VisualElement>
        ))}
      </VisualElement>
    </VisualElement>
  );
}
