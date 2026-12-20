import { VisualElement, VisualScope } from './visual-content';
import { Pill } from './bits';
import { dow, shortDate, todayIso, type Rota } from '../lib/rota';
import type { Staff } from '../lib/types';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map(p => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

/**
 * F4: the month at a glance, so three people off the same weekend is visible before it is approved
 * rather than after. Reads the rota's own classifier, so what counts as away is whatever Kind says.
 */
export function TeamLeaveStrip({ rota, days }: { rota: Rota; days: string[] }) {
  const staff = rota.staff.filter(s => s.active);
  const byDay = new Map(days.map(d => [d, staff.filter(s => ['Vacation', 'Sick'].includes(rota.kind(rota.get(s.id, d))))]));
  const busiest = Math.max(0, ...[...byDay.values()].map(list => list.length));
  const lead = (dow(days[0]) + 6) % 7;

  return (
    <VisualElement as="section" visualId="components-team-leave-tsx-section-25-4" className="rounded-lg border border-border bg-card p-4">
      <VisualElement as="div" visualId="components-team-leave-tsx-div-26-6" className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
        <VisualElement as="h2" visualId="components-team-leave-tsx-h2-27-8" className="text-xs font-semibold">Team leave at a glance</VisualElement>
        <VisualElement as="p" visualId="components-team-leave-tsx-p-28-8" className="text-xs text-muted-foreground">
          {busiest === 0
            ? 'Nobody is off this month.'
            : `Busiest day: ${busiest} away${busiest >= 3 ? ' - check cover' : ''}.`}
        </VisualElement>
      </VisualElement>
      <VisualElement as="div" visualId="components-team-leave-tsx-div-34-6" className="grid grid-cols-7 gap-0.5 text-[10px] text-muted-foreground sm:gap-1">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => (
          <VisualElement as="div" visualId="components-team-leave-tsx-div-36-10" visualInstance={d} key={d} className="text-center">
            {d}
          </VisualElement>
        ))}
      </VisualElement>
      <VisualElement as="div" visualId="components-team-leave-tsx-div-41-6" className="mt-1 grid grid-cols-7 gap-0.5 sm:gap-1">
        {Array.from({ length: lead }, (_, i) => (
          <VisualElement as="div" visualId="components-team-leave-tsx-div-43-10" visualInstance={`pad${i}`} key={`pad${i}`} />
        ))}
        {days.map(d => {
          const away = byDay.get(d) ?? [];
          const heavy = away.length >= 3;
          return (
            <VisualElement as="div" visualId="components-team-leave-tsx-div-49-12" visualInstance={d}
              key={d}
              className={`min-h-[52px] rounded-md border p-1 ${heavy ? 'border-warning-border bg-warning-subtle dark:bg-warning/30' : 'border-border bg-background'}`}
              title={away.length ? `${shortDate(d)}: ${away.map(s => s.name).join(', ')}` : shortDate(d)}
            >
              <VisualElement as="div" visualId="components-team-leave-tsx-div-54-14" className="font-mono text-[10px] text-muted-foreground">{Number(d.slice(8, 10))}</VisualElement>
              <VisualElement as="div" visualId="components-team-leave-tsx-div-55-14" className="flex flex-wrap gap-0.5">
                {away.slice(0, 4).map(s => (
                  <VisualElement as="span" visualId="components-team-leave-tsx-span-57-18" visualInstance={s.id} key={s.id} className="rounded-lg bg-foreground/10 px-1 text-[10px] font-semibold leading-4">
                    {initials(s.name)}
                  </VisualElement>
                ))}
                {away.length > 4 && <VisualElement as="span" visualId="components-team-leave-tsx-span-61-36" className="text-[10px] text-muted-foreground">+{away.length - 4}</VisualElement>}
              </VisualElement>
            </VisualElement>
          );
        })}
      </VisualElement>
    </VisualElement>
  );
}

/**
 * F5: certificates the rota can't see. Expired or expiring within 30 days, nearest first.
 * Surfaced, not enforced: whether an expired certificate stops a shift is a policy call.
 */
export function CertWatch({ staff }: { staff: Staff[] }) {
  const today = todayIso();
  const diff = (iso: string) =>
    Math.round((new Date(`${iso}T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) / 86_400_000);
  const rows = staff
    .filter(s => s.active && /^\d{4}-\d{2}-\d{2}$/.test(s.certExpiryDate))
    .map(s => ({ s, days: diff(s.certExpiryDate) }))
    .filter(x => x.days <= 30)
    .sort((a, b) => a.days - b.days);

  return (
    <VisualElement as="section" visualId="components-team-leave-tsx-section-86-4" className="overflow-auto rounded-lg border border-border bg-card">
      <VisualElement as="h2" visualId="components-team-leave-tsx-h2-87-6" className="border-b border-border px-4 py-2.5 text-xs font-semibold">
        Certificates - expired or expiring within 30 days
      </VisualElement>
      {rows.length === 0 ? (
        <VisualElement as="p" visualId="components-team-leave-tsx-p-91-8" className="px-4 py-3 text-xs text-muted-foreground">
          None. {staff.filter(s => s.active && !s.certExpiryDate).length} staff have no certificate date on file, so they
          can't appear here either.
        </VisualElement>
      ) : (
        <VisualElement as="table" visualId="components-team-leave-tsx-table-96-8" className="w-full text-xs">
          <VisualElement as="thead" visualId="components-team-leave-tsx-thead-97-10" className="border-b border-border text-left text-[10px] uppercase tracking-wide text-muted-foreground">
            <VisualElement as="tr" visualId="components-team-leave-tsx-tr-98-12">
              <VisualElement as="th" visualId="components-team-leave-tsx-th-99-14" className="px-4 py-2 font-semibold">Staff</VisualElement>
              <VisualElement as="th" visualId="components-team-leave-tsx-th-100-14" className="px-4 py-2 font-semibold">Department</VisualElement>
              <VisualElement as="th" visualId="components-team-leave-tsx-th-101-14" className="px-4 py-2 font-semibold">Expires</VisualElement>
              <VisualElement as="th" visualId="components-team-leave-tsx-th-102-14" className="px-4 py-2 text-right font-semibold">Status</VisualElement>
            </VisualElement>
          </VisualElement>
          <VisualElement as="tbody" visualId="components-team-leave-tsx-tbody-105-10">
            {rows.map(({ s, days }) => (
              <VisualElement as="tr" visualId="components-team-leave-tsx-tr-107-14" visualInstance={s.id} key={s.id} className="border-b border-border/60 last:border-0">
                <VisualElement as="td" visualId="components-team-leave-tsx-td-108-16" className="px-4 py-2">{s.name}</VisualElement>
                <VisualElement as="td" visualId="components-team-leave-tsx-td-109-16" className="px-4 py-2 text-muted-foreground">{s.department}</VisualElement>
                <VisualElement as="td" visualId="components-team-leave-tsx-td-110-16" className="px-4 py-2 font-mono">{s.certExpiryDate}</VisualElement>
                <VisualElement as="td" visualId="components-team-leave-tsx-td-111-16" className="px-4 py-2 text-right">
                  <VisualScope visualId="components-team-leave-tsx-Pill-112-18"><Pill tone={days < 0 ? 'bad' : days <= 14 ? 'warn' : 'muted'}>
                    {days < 0 ? `${-days} days ago` : days === 0 ? 'today' : `in ${days} days`}
                  </Pill></VisualScope>
                </VisualElement>
              </VisualElement>
            ))}
          </VisualElement>
        </VisualElement>
      )}
    </VisualElement>
  );
}
