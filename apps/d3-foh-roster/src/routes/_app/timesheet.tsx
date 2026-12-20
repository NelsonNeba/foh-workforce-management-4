import { VisualElement, VisualScope } from '../../components/visual-content';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { cn } from '@project/components/lib/utils';
import { RouteError, PageHeader, PageSkeleton, ExportMenu, RouteMonthNav } from '../../components/bits';
import { exportBatchTimesheetsExcel, exportIndividualTimesheetExcel } from '../../lib/export-excel';
import { monthQuery, useMonthRota, visualLayoutQuery } from '../../lib/queries';
import { DOW, dow, monthDays, monthLabel, sortStaff, todayIso } from '../../lib/rota';
import { monthSummary, timesheetDay } from '../../lib/timesheet';
import { VENUE_NAME } from '../../lib/types';

export const Route = createFileRoute('/_app/timesheet')({
  validateSearch: z.object({ month: z.string().optional(), staff: z.string().optional() }),
  loaderDeps: ({ search }) => ({ ym: search.month ?? todayIso().slice(0, 7) }),
  loader: ({ context, deps }) => context.queryClient.query(monthQuery(deps.ym)),
  head: () => ({ meta: [{ title: 'Timesheet · D3 FOH' }] }),
  pendingComponent: PageSkeleton,
  errorComponent: RouteError,
  component: TimesheetPage,
});

function TimesheetPage() {
  const search = Route.useSearch();
  const ym = search.month ?? todayIso().slice(0, 7);
  const navigate = useNavigate();
  const { rota } = useMonthRota(ym);
  const { data: visualLayout } = useQuery(visualLayoutQuery('timesheet'));
  const visualBlocks = visualLayout?.blocks ?? ['employee', 'timesheet', 'totals'];
  const days = monthDays(ym);
  // Include leavers who worked this month: deactivating someone must not erase their timesheet.
  const staff = sortStaff(rota.allStaff.filter(st => st.active || days.some(d => rota.get(st.id, d))));
  const s = staff.find(x => x.id === search.staff) ?? staff[0];
  if (!s) return <VisualElement as="p" visualId="routes--app-timesheet-tsx-p-34-17">No staff yet.</VisualElement>;
  // Every number in the footer comes from one place, shared with both exports.
  const sum = monthSummary(rota, s, days);

  return (
    <VisualElement as="div" visualId="routes--app-timesheet-tsx-div-39-4" className="flex flex-col">
      <style>{`@media print { @page { size: A4 portrait; margin: 8mm; } html, body { height: auto !important; overflow: visible !important; } }`}</style>
      <VisualScope visualId="routes--app-timesheet-tsx-PageHeader-41-6"><PageHeader
        data-foh-element="employee" style={{ order: visualBlocks.indexOf('employee') }}
        title="Timesheet"
        subtitle="One Life Kitchen and Café (d3)"
        nav={<VisualScope visualId="routes--app-timesheet-tsx-RouteMonthNav-45-13"><RouteMonthNav ym={ym} /></VisualScope>}
        actions={
          <>
            <Select value={s.id} onValueChange={v => navigate({ to: '.', search: { month: search.month, staff: v } })}>
              <SelectTrigger className="h-9 w-48 rounded-full text-xs font-normal" aria-label="Staff member">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {staff.map(x => (
                  <SelectItem key={x.id} value={x.id}>
                    {x.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <VisualScope visualId="routes--app-timesheet-tsx-ExportMenu-60-12"><ExportMenu
              items={[
                {
                  label: `This staff member - ${s.name.split(' ')[0]} (.xlsx)`,
                  onSelect: () => exportIndividualTimesheetExcel(rota, s, ym),
                },
                {
                  label: `All staff - ${staff.length} timesheets (.xlsx)`,
                  onSelect: () => exportBatchTimesheetsExcel(rota, ym),
                },
              ]}
            /></VisualScope>
          </>
        }
      /></VisualScope>
      <VisualElement as="div" visualId="routes--app-timesheet-tsx-div-75-6" className="mx-auto max-w-3xl overflow-x-auto rounded-lg border border-border bg-card p-4 sm:p-8 print:max-w-none print:overflow-visible print:rounded-none print:border-0 print:p-0 print:break-inside-avoid" data-foh-element="timesheet" style={{ order: visualBlocks.indexOf('timesheet') }}>
        <VisualElement as="div" visualId="routes--app-timesheet-tsx-div-76-8" className="mb-6 flex items-start justify-between border-b border-border pb-4 print:mb-2 print:pb-1.5">
          <VisualElement as="div" visualId="routes--app-timesheet-tsx-div-77-10">
            <VisualElement as="div" visualId="routes--app-timesheet-tsx-div-78-12" className="text-xs font-semibold uppercase tracking-widest text-muted-foreground print:text-[11px]">
              Employee Name:
            </VisualElement>
            <VisualElement as="div" visualId="routes--app-timesheet-tsx-div-81-12" className="text-[28px] font-semibold leading-tight tracking-[-0.02em] print:text-[18px]">{s.name}</VisualElement>
            <VisualElement as="div" visualId="routes--app-timesheet-tsx-div-82-12" className="text-sm text-muted-foreground print:text-[11px]">
              {s.role} · {s.department}
            </VisualElement>
          </VisualElement>
          <VisualElement as="div" visualId="routes--app-timesheet-tsx-div-86-10" className="text-right">
            {/* On screen the shell already shows the venue; on paper the shell is print:hidden, so this is the
                only copy - printed, never doubled up on screen. */}
            <VisualElement as="div" visualId="routes--app-timesheet-tsx-div-89-12" className="hidden text-xs font-semibold uppercase tracking-widest text-muted-foreground print:block print:text-[11px]">
              {VENUE_NAME}
            </VisualElement>
            <VisualElement as="div" visualId="routes--app-timesheet-tsx-div-92-12" className="text-xs font-semibold uppercase tracking-widest text-muted-foreground print:text-[11px]">
              Timesheet
            </VisualElement>
            <VisualElement as="div" visualId="routes--app-timesheet-tsx-div-95-12" className="text-lg font-semibold print:text-sm">{monthLabel(ym)}</VisualElement>
          </VisualElement>
        </VisualElement>
        <VisualElement as="table" visualId="routes--app-timesheet-tsx-table-98-8" className="hidden w-full text-sm sm:table print:table print:min-w-0 print:text-[10.5px] print:leading-[1.2]">
          <VisualElement as="thead" visualId="routes--app-timesheet-tsx-thead-99-10" className="text-left text-xs text-muted-foreground print:text-[9.5px]">
            <VisualElement as="tr" visualId="routes--app-timesheet-tsx-tr-100-12" className="border-b border-border">
              <VisualElement as="th" visualId="routes--app-timesheet-tsx-th-101-14" className="py-2 font-semibold print:py-0.5">Date</VisualElement>
              <VisualElement as="th" visualId="routes--app-timesheet-tsx-th-102-14" className="font-semibold print:py-0.5">Code</VisualElement>
              <VisualElement as="th" visualId="routes--app-timesheet-tsx-th-103-14" className="font-semibold print:py-0.5">Shift</VisualElement>
              <VisualElement as="th" visualId="routes--app-timesheet-tsx-th-104-14" className="text-right font-semibold print:py-0.5">Hours</VisualElement>
              <VisualElement as="th" visualId="routes--app-timesheet-tsx-th-105-14" className="text-right font-semibold print:py-0.5">Worked</VisualElement>
            </VisualElement>
          </VisualElement>
          <VisualElement as="tbody" visualId="routes--app-timesheet-tsx-tbody-108-10">
            {!days.some(d => rota.get(s.id, d)) && (
              <VisualElement as="tr" visualId="routes--app-timesheet-tsx-tr-110-14">
                <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-111-16" colSpan={5} className="py-6 text-center text-sm text-muted-foreground">
                  No shifts on the roster for {monthLabel(ym)} - nothing to invoice yet.
                </VisualElement>
              </VisualElement>
            )}
            {days.map(d => {
              const r = timesheetDay(rota, s.id, d, rota.settings.phPaidHours);
              return (
                <VisualElement as="tr" visualId="routes--app-timesheet-tsx-tr-119-16" visualInstance={d}
                  key={d}
                  className={cn(
                    'border-b border-dashed border-border print:break-inside-avoid',
                    r.ph && 'bg-warning-subtle dark:bg-warning/10',
                  )}
                >
                  <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-126-18" className="py-1.5 font-mono text-xs tabular-nums print:py-[1px] print:text-[11px]">
                    {DOW[dow(d)]} {Number(d.slice(8, 10))}
                  </VisualElement>
                  <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-129-18" className="font-mono text-xs print:py-[1px] print:text-[11px]">{r.code || '—'}</VisualElement>
                  <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-130-18" className="text-xs print:py-[1px] print:text-[11px]">{r.label}</VisualElement>
                  <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-131-18" className="text-right font-mono tabular-nums print:py-[1px]">{r.hours === null ? '' : r.hours}</VisualElement>
                  <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-132-18" className="text-right font-mono font-semibold tabular-nums print:py-[1px]">{r.worked}</VisualElement>
                </VisualElement>
              );
            })}
          </VisualElement>
          <VisualElement as="tfoot" visualId="routes--app-timesheet-tsx-tfoot-137-10" data-foh-element="totals" className="font-semibold print:text-[10.5px]">
            <VisualElement as="tr" visualId="routes--app-timesheet-tsx-tr-138-12">
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-139-14" colSpan={3} className="pt-3 print:pt-1">
                Totals
              </VisualElement>
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-142-14" className="pt-3 text-right font-mono tabular-nums print:pt-1">{sum.workedHours}</VisualElement>
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-143-14" className="pt-3 text-right font-mono tabular-nums print:pt-1">{sum.worked}</VisualElement>
            </VisualElement>
            <VisualElement as="tr" visualId="routes--app-timesheet-tsx-tr-145-12" className="text-sm font-normal text-muted-foreground print:text-[11px]">
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-146-14" colSpan={4} className="print:py-0.5">
                Public holidays - {sum.ph.phNotWorked} paid, not worked · {sum.ph.phWorked} worked
              </VisualElement>
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-149-14" className="text-right font-mono tabular-nums print:py-0.5">{sum.ph.phIdleHours}</VisualElement>
            </VisualElement>
            <VisualElement as="tr" visualId="routes--app-timesheet-tsx-tr-151-12" className="text-sm font-normal text-muted-foreground print:text-[11px]">
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-152-14" colSpan={4} className="print:py-0.5">
                PH lieu taken - {sum.ph.lieuDays} day(s), paid
              </VisualElement>
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-155-14" className="text-right font-mono tabular-nums print:py-0.5">{sum.ph.lieuHours}</VisualElement>
            </VisualElement>
            <VisualElement as="tr" visualId="routes--app-timesheet-tsx-tr-157-12" className="text-sm print:text-[11px]">
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-158-14" colSpan={4} className="font-semibold print:py-0.5">
                Total hours (on site + paid days off)
              </VisualElement>
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-161-14" className="text-right font-mono font-semibold tabular-nums print:py-0.5">{sum.paidHours}</VisualElement>
            </VisualElement>
            <VisualElement as="tr" visualId="routes--app-timesheet-tsx-tr-163-12" className="text-sm font-normal text-muted-foreground print:text-[11px]">
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-164-14" colSpan={4} className="print:py-0.5">
                Monthly cap ({s.weeklyCapDays} days/week, public holidays excluded)
              </VisualElement>
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-167-14" className="text-right font-mono tabular-nums print:py-0.5">{sum.cap}</VisualElement>
            </VisualElement>
            <VisualElement as="tr" visualId="routes--app-timesheet-tsx-tr-169-12" className={cn('text-sm print:text-[11px]', sum.worked > sum.cap ? 'text-destructive' : 'text-success')}>
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-170-14" colSpan={4} className="print:py-0.5">
                Difference vs cap
              </VisualElement>
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-173-14" className="text-right font-mono tabular-nums print:py-0.5">
                {sum.worked - sum.cap > 0 ? '+' : ''}
                {sum.worked - sum.cap}
              </VisualElement>
            </VisualElement>
            <VisualElement as="tr" visualId="routes--app-timesheet-tsx-tr-178-12" className="text-sm font-normal text-muted-foreground print:text-[11px]">
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-179-14" colSpan={4} className="print:py-0.5">
                Leave taken - {sum.leave.annual} annual · {sum.leave.sick} sick · {sum.leave.absence} absence ·{' '}
                {sum.leave.unauthorised} unauthorised
              </VisualElement>
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-183-14" className="text-right font-mono tabular-nums print:py-0.5">
                {sum.leave.annual + sum.leave.sick + sum.leave.absence + sum.leave.unauthorised}
              </VisualElement>
            </VisualElement>
            <VisualElement as="tr" visualId="routes--app-timesheet-tsx-tr-187-12" className="text-sm font-normal text-muted-foreground print:text-[11px]">
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-188-14" colSpan={4} className="print:py-0.5">
                PH lieu earned this month
              </VisualElement>
              <VisualElement as="td" visualId="routes--app-timesheet-tsx-td-191-14" className="text-right font-mono tabular-nums print:py-0.5">{sum.ph.lieuEarned}</VisualElement>
            </VisualElement>
          </VisualElement>
        </VisualElement>
        {/* Phones get cards: a five-column timesheet cannot be read at 360px without panning, and its
            totals live in the table footer. The cards carry the same days and the same totals. */}
        <div className="space-y-1.5 sm:hidden print:hidden">
          {!days.some(d => rota.get(s.id, d)) && (
            <div className="rounded-lg border border-border px-3 py-6 text-center text-sm text-muted-foreground">
              No shifts on the roster for {monthLabel(ym)} - nothing to invoice yet.
            </div>
          )}
          {days.map(d => {
            const r = timesheetDay(rota, s.id, d, rota.settings.phPaidHours);
            return (
              <div
                key={d}
                className={cn(
                  'flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2',
                  r.ph && 'border-warning-border bg-warning-subtle dark:bg-warning/10',
                )}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="font-mono font-semibold tabular-nums">{DOW[dow(d)]} {Number(d.slice(8, 10))}</span>
                    <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px]">{r.code || '—'}</span>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-muted-foreground">{r.label}</div>
                </div>
                <div className="shrink-0 text-right text-xs tabular-nums">
                  <div className="font-mono font-semibold">{r.worked}<span className="font-normal text-muted-foreground"> worked</span></div>
                  <div className="font-mono text-muted-foreground">{r.hours === null ? '—' : `${r.hours}h`}</div>
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-4 space-y-1 rounded-lg border border-border bg-muted/40 p-3 text-xs sm:hidden print:hidden">
          <div className="flex justify-between gap-2 font-semibold">
            <span>Total hours (on site + paid days off)</span>
            <span className="font-mono tabular-nums">{sum.paidHours}</span>
          </div>
          <div className="flex justify-between gap-2 text-muted-foreground">
            <span>Hours worked</span>
            <span className="font-mono tabular-nums">{sum.workedHours}</span>
          </div>
          <div className="flex justify-between gap-2 text-muted-foreground">
            <span>Days worked</span>
            <span className="font-mono tabular-nums">{sum.worked}</span>
          </div>
          <div className="flex justify-between gap-2 text-muted-foreground">
            <span>Public holidays - {sum.ph.phNotWorked} paid, not worked · {sum.ph.phWorked} worked</span>
            <span className="font-mono tabular-nums">{sum.ph.phIdleHours}</span>
          </div>
          <div className="flex justify-between gap-2 text-muted-foreground">
            <span>PH lieu taken - {sum.ph.lieuDays} day(s)</span>
            <span className="font-mono tabular-nums">{sum.ph.lieuHours}</span>
          </div>
          <div className="flex justify-between gap-2 text-muted-foreground">
            <span>Monthly cap ({s.weeklyCapDays} days/week, public holidays excluded)</span>
            <span className="font-mono tabular-nums">{sum.cap}</span>
          </div>
          <div className={cn('flex justify-between gap-2', sum.worked > sum.cap ? 'text-danger' : 'text-success')}>
            <span>Difference vs cap</span>
            <span className="font-mono tabular-nums">{sum.worked - sum.cap > 0 ? '+' : ''}{sum.worked - sum.cap}</span>
          </div>
          <div className="flex justify-between gap-2 text-muted-foreground">
            <span>Leave taken - {sum.leave.annual} annual · {sum.leave.sick} sick · {sum.leave.absence} absence · {sum.leave.unauthorised} unauthorised</span>
            <span className="font-mono tabular-nums">{sum.leave.annual + sum.leave.sick + sum.leave.absence + sum.leave.unauthorised}</span>
          </div>
          <div className="flex justify-between gap-2 text-muted-foreground">
            <span>PH lieu earned this month</span>
            <span className="font-mono tabular-nums">{sum.ph.lieuEarned}</span>
          </div>
        </div>
        <VisualElement as="div" visualId="routes--app-timesheet-tsx-div-195-8" className="mt-12 grid grid-cols-2 gap-12 text-xs text-muted-foreground print:mt-4 print:gap-8 print:text-[11px]">
          <VisualElement as="div" visualId="routes--app-timesheet-tsx-div-196-10" className="border-t border-border pt-2 print:pt-1">Employee signature</VisualElement>
          <VisualElement as="div" visualId="routes--app-timesheet-tsx-div-197-10" className="border-t border-border pt-2 print:pt-1">Manager signature</VisualElement>
        </VisualElement>
      </VisualElement>
    </VisualElement>
  );
}
