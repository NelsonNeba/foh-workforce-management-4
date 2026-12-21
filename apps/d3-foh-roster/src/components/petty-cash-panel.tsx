import { VisualElement, VisualScope } from './visual-content';
import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient, queryOptions } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  LockOpen,
  Paperclip,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import { Dialog, DialogContent, DialogTitle } from '@project/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@project/components/ui/popover';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@project/components/ui/dropdown-menu';
import { ConfirmButton, MonthNav, Stat } from './bits';
import { cn } from '@project/components/lib/utils';
import { useUpload } from 'zitejs/upload';
import { monthEnd } from '../lib/rota';
import {
  BRANCHES,
  HEADS,
  byHead,
  cashPosition,
  ledger,
  money,
  needsReceipt,
  toCsv,
  UNCATEGORISED,
  type Branch,
  type CashEntry,
  type Head,
} from '../lib/petty-cash';
import { exportPettyCashExcel, monthName } from '../lib/petty-cash-export';
import {
  addCashReceipt,
  deleteCashEntry,
  downloadPettyCashPdf,
  getPettyCash,
  removeCashReceipt,
  saveCashEntry,
  setCashLock,
  setCashOpening,
} from '../lib/petty-cash.functions';

const cashQuery = (ym: string) =>
  queryOptions({
    queryKey: ['petty-cash', ym],
    queryFn: () => getPettyCash({ data: { from: ym + '-01', to: monthEnd(ym), ym } }),
  });

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const dayLabel = (iso: string) => {
  const [, month, day] = iso.split('-');
  return day.padStart(2, '0') + ' ' + MONTH_SHORT[Number(month) - 1];
};

/** Rows imported from the spreadsheet carry a note; it is the only way to tell them from rows keyed in here. */
const isImported = (entry: CashEntry) => !!entry.note?.startsWith('Imported');

type Direction = 'in' | 'out';

/**
 * Petty cash for a month: what came in, what went out, what is left, and which lines are still missing a receipt.
 * The ledger arithmetic lives in lib/petty-cash.ts so the running balance can be tested without a browser.
 */
export function PettyCashPanel({ date }: { date: string }) {
  const client = useQueryClient();
  const [ym, setYm] = useState(() => date.slice(0, 7));
  const query = useQuery(cashQuery(ym));
  const [editing, setEditing] = useState<{ entry: CashEntry | null; direction: Direction } | null>(null);
  const [headFilter, setHeadFilter] = useState<string | null>(null);

  const entries = (query.data?.entries ?? []) as CashEntry[];
  const opening = query.data?.opening.amount ?? null;
  const locked = query.data?.opening.locked ?? false;
  const previous = query.data?.previous ?? null;
  const rows = useMemo(() => ledger(entries, opening), [entries, opening]);
  const position = useMemo(() => cashPosition(opening, entries), [entries, opening]);
  const heads = useMemo(() => byHead(entries), [entries]);
  const missing = useMemo(() => needsReceipt(entries), [entries]);
  const shown = useMemo(
    () => (headFilter ? rows.filter(row => (row.head ?? UNCATEGORISED) === headFilter) : rows),
    [rows, headFilter],
  );

  const refresh = () => client.invalidateQueries({ queryKey: ['petty-cash'] });

  const setOpening = useMutation({
    mutationFn: (amount: number | null) => setCashOpening({ data: { ym, amount } }),
    onSuccess: () => {
      refresh();
      toast.success('Opening balance saved');
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteCashEntry({ data: { id } }),
    onSuccess: () => {
      refresh();
      toast.success('Entry deleted');
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const lock = useMutation({
    mutationFn: (next: boolean) => setCashLock({ data: { ym, locked: next } }),
    onSuccess: (_result, next) => {
      refresh();
      toast.success(next ? monthName(ym) + ' locked' : monthName(ym) + ' reopened');
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const pdf = useMutation({
    mutationFn: () => downloadPettyCashPdf({ data: { ym } }),
    onSuccess: ({ url }) => {
      const opened = window.open(url, '_blank', 'noopener');
      if (!opened) window.location.href = url;
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const exportCsv = () => {
    const blob = new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'petty-cash-' + ym + '.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-149-4" className="space-y-3">
      <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-150-6" className="flex flex-wrap items-center justify-between gap-2">
        <VisualScope visualId="components-petty-cash-panel-tsx-MonthNav-151-8"><MonthNav ym={ym} onChange={setYm} /></VisualScope>
        <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-152-8" className="flex items-center gap-1.5">
          <VisualElement as={Button} visualId="components-petty-cash-panel-tsx-Button-153-10"
            variant="ghost"
            size="sm"
            className={cn('h-11 gap-1 px-2 text-xs sm:h-9', locked ? 'text-warning' : 'text-muted-foreground')}
            onClick={() => lock.mutate(!locked)}
            disabled={lock.isPending}
            title={locked ? 'Reopen this month for edits' : 'Close the books: refuse every write'}
            aria-pressed={locked}
          >
            {locked ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}
            {locked ? 'Locked' : 'Lock'}
          </VisualElement>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <VisualElement as={Button} visualId="components-petty-cash-panel-tsx-Button-167-14" variant="outline" size="sm" className="gap-1 px-2.5 text-xs" disabled={!rows.length}>
                <Download className="h-3.5 w-3.5" /> Export <ChevronDown className="h-3 w-3 opacity-60" />
              </VisualElement>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onSelect={() => exportPettyCashExcel(entries, opening, ym)}>
                <FileSpreadsheet className="mr-2 h-3.5 w-3.5" /> Excel (.xlsx)
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => pdf.mutate()} disabled={pdf.isPending}>
                <FileText className="mr-2 h-3.5 w-3.5" /> {pdf.isPending ? 'Preparing PDF…' : 'PDF statement'}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={exportCsv}>
                <Download className="mr-2 h-3.5 w-3.5" /> CSV
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <VisualElement as={Button} visualId="components-petty-cash-panel-tsx-Button-183-10"
            size="sm"
            className="gap-1 px-2.5 text-xs"
            onClick={() => setEditing({ entry: null, direction: 'in' })}
            disabled={locked}
            title={locked ? 'This month is locked' : 'Money added to the box'}
          >
            <ArrowDownLeft className="h-3.5 w-3.5" /> Cash in
          </VisualElement>
          <VisualElement as={Button} visualId="components-petty-cash-panel-tsx-Button-192-10"
            variant="outline"
            size="sm"
            className="gap-1 px-2.5 text-xs"
            onClick={() => setEditing({ entry: null, direction: 'out' })}
            disabled={locked}
            title={locked ? 'This month is locked' : 'Money spent from the box'}
          >
            <ArrowUpRight className="h-3.5 w-3.5" /> Cash out
          </VisualElement>
        </VisualElement>
      </VisualElement>

      {locked && (
        <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-206-8" className="rounded-lg border border-warning-border/70 bg-warning-subtle px-3 py-2 text-xs text-warning">
          {monthName(ym)} is locked. The ledger and its receipts are read-only until you reopen it.
        </VisualElement>
      )}

      <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-211-6" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-212-8" className="rounded-lg border border-border bg-card px-3 py-2">
          <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-213-10" className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Opening</VisualElement>
          {opening === null ? (
            <VisualScope visualId="components-petty-cash-panel-tsx-OpeningEditor-215-12"><OpeningEditor
              onSave={amount => setOpening.mutate(amount)}
              pending={setOpening.isPending}
              locked={locked}
              previous={previous}
            /></VisualScope>
          ) : (
            <VisualElement as="button" visualId="components-petty-cash-panel-tsx-button-222-12"
              type="button"
              className="mt-0.5 font-mono text-lg font-semibold tabular-nums underline decoration-dotted underline-offset-4 disabled:no-underline"
              onClick={() => setOpening.mutate(null)}
              disabled={locked}
              title={locked ? 'This month is locked' : 'Clear the opening balance'}
            >
              {money(opening)}
            </VisualElement>
          )}
        </VisualElement>
        <VisualScope visualId="components-petty-cash-panel-tsx-Stat-233-8"><Stat label="Cash in" value={money(position.in)} /></VisualScope>
        <VisualScope visualId="components-petty-cash-panel-tsx-Stat-234-8"><Stat label="Cash out" value={money(position.out)} /></VisualScope>
        <VisualScope visualId="components-petty-cash-panel-tsx-Stat-235-8"><Stat
          label="Closing"
          value={position.closing === null ? '—' : money(position.closing)}
          hint={position.closing === null ? 'Set the opening to see this' : undefined}
          tone={position.closing !== null && position.closing < 0 ? 'bad' : undefined}
        /></VisualScope>
      </VisualElement>

      <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-243-6" className="flex flex-wrap items-center gap-1.5">
        {headFilter && (
          <VisualElement as="button" visualId="components-petty-cash-panel-tsx-button-245-10"
            type="button"
            onClick={() => setHeadFilter(null)}
            className="rounded-full border border-primary bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary active:opacity-70"
          >
            {headFilter} ×
          </VisualElement>
        )}
        {heads.map(head => (
          <VisualElement as="button" visualId="components-petty-cash-panel-tsx-button-254-10" visualInstance={head.head}
            type="button"
            key={head.head}
            onClick={() => setHeadFilter(current => (current === head.head ? null : head.head))}
            aria-pressed={headFilter === head.head}
            className={cn(
              'rounded-full border px-2 py-0.5 text-[11px] tabular-nums transition-colors active:opacity-70',
              head.head === UNCATEGORISED
                ? 'border-warning/40 bg-warning/10 text-warning'
                : 'border-border bg-card text-muted-foreground hover:border-foreground/30',
              headFilter === head.head && 'ring-1 ring-foreground/40',
            )}
            title={'Show the ' + head.count + ' entries under ' + head.head}
          >
            {head.head} <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-268-24" className="font-semibold text-foreground">{money(head.out)}</VisualElement>
          </VisualElement>
        ))}
        {missing.length > 0 && (
          <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-272-10"
            className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[11px] font-semibold text-warning"
            title={missing.map(e => e.purpose).slice(0, 8).join(' · ')}
          >
            {missing.length} missing receipt{missing.length === 1 ? '' : 's'}
          </VisualElement>
        )}
        {headFilter && (
          <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-280-10" className="text-[11px] text-muted-foreground">
            {shown.length} of {rows.length} rows
          </VisualElement>
        )}
      </VisualElement>

      {/* Phones get cards: nine columns cannot be read at 360px, they can only be scrolled. */}
      <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-287-6" className="space-y-1.5 sm:hidden">
        {shown.map(row => (
          <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-289-10" visualInstance={row.id} key={row.id} className="rounded-lg border border-border bg-card px-3 py-2">
            <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-290-12" className="flex items-start justify-between gap-2">
              <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-291-14" className="min-w-0">
                <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-292-16" className="truncate text-xs font-semibold">{row.purpose}</VisualElement>
                <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-293-16" className="mt-0.5 text-[10px] text-muted-foreground">
                  {dayLabel(row.date)} · {row.head ?? 'Uncategorised'}
                  {row.branch ? ' · ' + row.branch : ''}
                  {isImported(row) && <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-296-38" className="ml-1 text-[9px] uppercase tracking-wider">imported</VisualElement>}
                </VisualElement>
              </VisualElement>
              <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-299-14" className="shrink-0 text-right">
                <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-300-16" className={cn('font-mono text-sm font-semibold tabular-nums', row.in > 0 && 'text-success')}>
                  {row.in > 0 ? '+' + money(row.in) : '−' + money(row.out)}
                </VisualElement>
                <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-303-16" className="text-[10px] tabular-nums text-muted-foreground">
                  {row.balance === null ? '—' : money(row.balance)}
                </VisualElement>
              </VisualElement>
            </VisualElement>
            <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-308-12" className="mt-1.5 flex items-center justify-between">
              <VisualScope visualId="components-petty-cash-panel-tsx-Receipts-309-14"><Receipts entry={row} onChanged={refresh} disabled={locked} /></VisualScope>
              {!locked && (
                <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-311-16" className="flex items-center gap-1">
                  <VisualElement as={Button} visualId="components-petty-cash-panel-tsx-Button-312-18"
                    variant="ghost"
                    size="icon"
                    className="w-7"
                    aria-label={'Edit ' + row.purpose}
                    onClick={() => setEditing({ entry: row, direction: row.in > 0 ? 'in' : 'out' })}
                  >
                    <Pencil className="h-3 w-3" />
                  </VisualElement>
                  <VisualScope visualId="components-petty-cash-panel-tsx-ConfirmButton-321-18"><ConfirmButton
                    title={'Delete “' + row.purpose + '”?'}
                    description={'This removes the entry and its ' + row.receipts.length + ' receipt(s).'}
                    variant="ghost"
                    ariaLabel={'Delete ' + row.purpose}
                    className="h-11 w-11 rounded-full p-0 sm:h-9 sm:w-9"
                    onConfirm={() => remove.mutate(row.id)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </ConfirmButton></VisualScope>
                </VisualElement>
              )}
            </VisualElement>
          </VisualElement>
        ))}
      </VisualElement>

      <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-338-6" className="hidden overflow-x-auto rounded-lg border border-border bg-card sm:block">
        <VisualElement as="table" visualId="components-petty-cash-panel-tsx-table-339-8" className="w-full table-fixed border-collapse text-[11px] tabular-nums">
          <VisualElement as="thead" visualId="components-petty-cash-panel-tsx-thead-340-10">
            <VisualElement as="tr" visualId="components-petty-cash-panel-tsx-tr-341-12" className="border-b border-border text-left text-[10px] uppercase tracking-wider text-muted-foreground">
              <VisualElement as="th" visualId="components-petty-cash-panel-tsx-th-342-14" className="w-[62px] px-2 py-1.5 font-semibold">Date</VisualElement>
              <VisualElement as="th" visualId="components-petty-cash-panel-tsx-th-343-14" className="px-2 py-1.5 font-semibold">Purpose</VisualElement>
              <VisualElement as="th" visualId="components-petty-cash-panel-tsx-th-344-14" className="w-[92px] px-2 py-1.5 font-semibold">Head</VisualElement>
              <VisualElement as="th" visualId="components-petty-cash-panel-tsx-th-345-14" className="w-[54px] px-2 py-1.5 font-semibold">Br.</VisualElement>
              <VisualElement as="th" visualId="components-petty-cash-panel-tsx-th-346-14" className="w-[68px] px-2 py-1.5 text-right font-semibold">In</VisualElement>
              <VisualElement as="th" visualId="components-petty-cash-panel-tsx-th-347-14" className="w-[68px] px-2 py-1.5 text-right font-semibold">Out</VisualElement>
              <VisualElement as="th" visualId="components-petty-cash-panel-tsx-th-348-14" className="w-[74px] px-2 py-1.5 text-right font-semibold">Balance</VisualElement>
              <VisualElement as="th" visualId="components-petty-cash-panel-tsx-th-349-14" className="w-[64px] px-2 py-1.5 text-center font-semibold">Docs</VisualElement>
              <VisualElement as="th" visualId="components-petty-cash-panel-tsx-th-350-14" className="w-[52px] px-1 py-1.5" />
            </VisualElement>
          </VisualElement>
          <VisualElement as="tbody" visualId="components-petty-cash-panel-tsx-tbody-353-10">
            {query.isLoading && (
              <VisualElement as="tr" visualId="components-petty-cash-panel-tsx-tr-355-14">
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-356-16" colSpan={9} className="px-2 py-6 text-center text-muted-foreground">Loading the ledger…</VisualElement>
              </VisualElement>
            )}
            {!query.isLoading && !shown.length && (
              <VisualElement as="tr" visualId="components-petty-cash-panel-tsx-tr-360-14">
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-361-16" colSpan={9} className="px-2 py-8 text-center text-muted-foreground">
                  {rows.length
                    ? 'No rows under ' + headFilter + '.'
                    : 'Nothing recorded in ' + monthName(ym) + '. Add the first entry, or set an opening balance.'}
                </VisualElement>
              </VisualElement>
            )}
            {shown.map(row => (
              <VisualElement as="tr" visualId="components-petty-cash-panel-tsx-tr-369-14" visualInstance={row.id} key={row.id} className="group h-8 border-b border-border/60 last:border-0 hover:bg-muted/40">
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-370-16" className="whitespace-nowrap px-2 text-muted-foreground">{dayLabel(row.date)}</VisualElement>
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-371-16" className="truncate px-2" title={row.purpose + (row.note ? ' - ' + row.note : '')}>
                  {row.purpose}
                  {row.paidTo && <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-373-33" className="ml-1 text-muted-foreground">· {row.paidTo}</VisualElement>}
                  {isImported(row) && (
                    <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-375-20" className="ml-1 text-[9px] uppercase tracking-wider text-muted-foreground" title={row.note ?? ''}>
                      imp
                    </VisualElement>
                  )}
                </VisualElement>
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-380-16" className="truncate px-2 text-muted-foreground">
                  {row.head ?? <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-381-31" className="text-warning">Uncategorised</VisualElement>}
                </VisualElement>
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-383-16" className="px-2 text-muted-foreground">{row.branch ?? '—'}</VisualElement>
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-384-16" className="px-2 text-right text-success">{row.in > 0 ? money(row.in) : ''}</VisualElement>
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-385-16" className="px-2 text-right">{row.out > 0 ? money(row.out) : ''}</VisualElement>
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-386-16" className={cn('px-2 text-right font-semibold', row.balance !== null && row.balance < 0 && 'text-danger')}>
                  {row.balance === null ? '—' : money(row.balance)}
                </VisualElement>
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-389-16" className="px-1 text-center">
                  <VisualScope visualId="components-petty-cash-panel-tsx-Receipts-390-18"><Receipts entry={row} onChanged={refresh} disabled={locked} /></VisualScope>
                </VisualElement>
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-392-16" className="px-1">
                  {!locked && (
                    <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-394-20" className="flex items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <VisualElement as={Button} visualId="components-petty-cash-panel-tsx-Button-395-22"
                        variant="ghost"
                        size="icon"
                        className="w-6"
                        aria-label={'Edit ' + row.purpose}
                        onClick={() => setEditing({ entry: row, direction: row.in > 0 ? 'in' : 'out' })}
                      >
                        <Pencil className="h-3 w-3" />
                      </VisualElement>
                      <VisualScope visualId="components-petty-cash-panel-tsx-ConfirmButton-404-22"><ConfirmButton
                        title={'Delete “' + row.purpose + '”?'}
                        description={'This removes the entry and its ' + row.receipts.length + ' receipt(s).'}
                        variant="ghost"
                        ariaLabel={'Delete ' + row.purpose}
                        className="h-11 w-11 rounded-full p-0 sm:h-9 sm:w-9"
                        onConfirm={() => remove.mutate(row.id)}
                      >
                        <Trash2 className="h-3 w-3" />
                      </ConfirmButton></VisualScope>
                    </VisualElement>
                  )}
                </VisualElement>
              </VisualElement>
            ))}
          </VisualElement>
          {shown.length > 0 && (
            <VisualElement as="tfoot" visualId="components-petty-cash-panel-tsx-tfoot-421-12">
              <VisualElement as="tr" visualId="components-petty-cash-panel-tsx-tr-422-14" className="border-t border-border text-[11px] font-semibold">
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-423-16" className="px-2 py-1.5" colSpan={4}>
                  {headFilter ? shown.length + ' of ' + position.entries : position.entries} entr
                  {(headFilter ? shown.length : position.entries) === 1 ? 'y' : 'ies'}
                </VisualElement>
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-427-16" className="px-2 text-right text-success">{money(position.in)}</VisualElement>
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-428-16" className="px-2 text-right">{money(position.out)}</VisualElement>
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-429-16" className="px-2 text-right">{position.closing === null ? '—' : money(position.closing)}</VisualElement>
                <VisualElement as="td" visualId="components-petty-cash-panel-tsx-td-430-16" colSpan={2} />
              </VisualElement>
            </VisualElement>
          )}
        </VisualElement>
      </VisualElement>

      {editing && (
        <VisualScope visualId="components-petty-cash-panel-tsx-EntryDialog-438-8"><EntryDialog
          entry={editing.entry}
          direction={editing.direction}
          defaultDate={date}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        /></VisualScope>
      )}
    </VisualElement>
  );
}

function OpeningEditor({
  onSave,
  pending,
  locked,
  previous,
}: {
  onSave: (amount: number) => void;
  pending: boolean;
  locked: boolean;
  previous: { ym: string; closing: number | null } | null;
}) {
  const [value, setValue] = useState('');
  const parsed = Number(value.replace(/,/g, ''));
  const carry = previous?.closing ?? null;

  return (
    <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-469-4" className="mt-0.5 space-y-1">
      <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-470-6" className="flex items-center gap-1">
        <VisualElement as={Input} type="text" autoComplete="off" visualId="components-petty-cash-panel-tsx-Input-471-8"
          className="h-11 w-24 px-2 text-xs tabular-nums sm:h-9 sm:w-20"
          inputMode="decimal"
          placeholder="0.00"
          value={value}
          onChange={event => setValue(event.target.value)}
          aria-label="Opening balance for this month"
          disabled={locked}
        />
        <VisualElement as={Button} visualId="components-petty-cash-panel-tsx-Button-480-8"
          size="sm"
          className="px-2 text-[11px]"
          disabled={locked || pending || !value || Number.isNaN(parsed)}
          onClick={() => onSave(parsed)}
        >
          Set
        </VisualElement>
      </VisualElement>
      {carry !== null && (
        <VisualElement as="button" visualId="components-petty-cash-panel-tsx-button-490-8"
          type="button"
          className="text-[10px] text-primary underline decoration-dotted underline-offset-2 disabled:opacity-50"
          disabled={locked || pending}
          onClick={() => onSave(carry)}
          title={'Opening = ' + (previous ? monthName(previous.ym) : 'last month') + ' closing'}
        >
          Carry forward {money(carry)} from {previous ? monthName(previous.ym) : 'last month'}
        </VisualElement>
      )}
    </VisualElement>
  );
}

/**
 * Receipts live in an attachments field, so a write replaces the whole list: the server reads the current files and
 * appends, and this popover only hands it one file at a time.
 */
function Receipts({ entry, onChanged, disabled }: { entry: CashEntry; onChanged: () => void; disabled?: boolean }) {
  const client = useQueryClient();
  const { upload, isUploading } = useUpload();
  const picker = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);

  const attach = useMutation({
    mutationFn: async (file: File) => {
      const { url } = await upload(file);
      await addCashReceipt({ data: { id: entry.id, url, filename: file.name } });
    },
    onSuccess: () => {
      onChanged();
      client.invalidateQueries({ queryKey: ['petty-cash'] });
      toast.success('Receipt attached');
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const drop = useMutation({
    mutationFn: (url: string) => removeCashReceipt({ data: { id: entry.id, url } }),
    onSuccess: () => {
      onChanged();
      toast.success('Receipt removed');
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const count = entry.receipts.length;
  const needs = entry.out > 0 && count === 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <VisualElement as="button" visualId="components-petty-cash-panel-tsx-button-542-8"
          type="button"
          className={cn(
            'inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-md border px-1 text-[10px] font-semibold sm:h-8 sm:min-w-[26px]',
            needs
              ? 'border-warning/50 bg-warning/10 text-warning'
              : count
                ? 'border-border bg-muted text-foreground'
                : 'border-border text-muted-foreground',
          )}
          aria-label={count ? count + ' receipts' : 'No receipt attached'}
          title={needs ? 'Money went out without a receipt' : undefined}
        >
          <Paperclip className="h-3 w-3" />
          {count > 0 ? count : ''}
        </VisualElement>
      </PopoverTrigger>
      <PopoverContent className="w-[min(20rem,calc(100vw-1rem))] space-y-2 p-2" align="end">
        <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-560-8" className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Receipts</VisualElement>
        {count === 0 && <VisualElement as="p" visualId="components-petty-cash-panel-tsx-p-561-24" className="text-xs text-muted-foreground">None attached yet.</VisualElement>}
        <VisualElement as="ul" visualId="components-petty-cash-panel-tsx-ul-562-8" className="space-y-1">
          {entry.receipts.map(receipt => (
            <VisualElement as="li" visualId="components-petty-cash-panel-tsx-li-564-12" visualInstance={receipt.url} key={receipt.url} className="flex items-center gap-1">
              <VisualElement as="a" visualId="components-petty-cash-panel-tsx-a-565-14"
                href={receipt.url}
                target="_blank"
                rel="noreferrer"
                className="flex-1 truncate text-xs text-primary underline-offset-2 hover:underline"
                title={receipt.filename || receipt.url}
              >
                {receipt.filename || 'receipt'}
              </VisualElement>
              {!disabled && (
                <VisualElement as={Button} visualId="components-petty-cash-panel-tsx-Button-575-16"
                  variant="ghost"
                  size="icon"
                  className="w-6 shrink-0 text-muted-foreground"
                  aria-label={'Remove ' + (receipt.filename || 'receipt')}
                  disabled={drop.isPending}
                  onClick={() => drop.mutate(receipt.url)}
                >
                  <X className="h-3 w-3" />
                </VisualElement>
              )}
            </VisualElement>
          ))}
        </VisualElement>
        {!disabled && (
          <>
            <VisualElement as="input" visualId="components-petty-cash-panel-tsx-input-591-12"
              ref={picker}
              type="file"
              accept="image/*,application/pdf"
              multiple
              className="hidden"
              onChange={event => {
                const files = Array.from(event.target.files ?? []);
                for (const file of files) attach.mutate(file);
                event.target.value = '';
              }}
            />
            <VisualElement as={Button} visualId="components-petty-cash-panel-tsx-Button-603-12"
              variant="outline"
              size="sm"
              className="w-full gap-1.5 text-[11px]"
              disabled={isUploading || attach.isPending}
              onClick={() => picker.current?.click()}
            >
              <Paperclip className="h-3 w-3" />
              {isUploading || attach.isPending ? 'Uploading…' : 'Add a photo or PDF'}
            </VisualElement>
          </>
        )}
        {disabled && <VisualElement as="p" visualId="components-petty-cash-panel-tsx-p-615-21" className="text-[10px] text-muted-foreground">This month is locked.</VisualElement>}
      </PopoverContent>
    </Popover>
  );
}

function EntryDialog({
  entry,
  direction,
  defaultDate,
  onClose,
  onSaved,
}: {
  entry: CashEntry | null;
  direction: Direction;
  defaultDate: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { upload } = useUpload();
  const [dir, setDir] = useState<Direction>(direction);
  const [date, setDate] = useState(entry?.date ?? defaultDate);
  const [purpose, setPurpose] = useState(entry?.purpose ?? '');
  const [head, setHead] = useState(entry?.head ?? '');
  const [branch, setBranch] = useState(entry?.branch ?? '');
  const [paidTo, setPaidTo] = useState(entry?.paidTo ?? '');
  const [payIn, setPayIn] = useState(entry && entry.in > 0 ? String(entry.in) : '');
  const [payOut, setPayOut] = useState(entry && entry.out > 0 ? String(entry.out) : '');
  const [note, setNote] = useState(entry?.note ?? '');
  const [files, setFiles] = useState<File[]>([]);
  const picker = useRef<HTMLInputElement>(null);

  const amount = (value: string) => {
    const parsed = Number(value.replace(/,/g, ''));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };

  const save = useMutation({
    mutationFn: async () => {
      const result = await saveCashEntry({
        data: {
          id: entry?.id,
          date,
          purpose: purpose.trim(),
          // The selects only offer the lists, so the cast is narrowing what the DOM can hand back.
          head: head ? (head as Head) : null,
          branch: branch ? (branch as Branch) : null,
          paidTo: paidTo.trim() || null,
          payIn: amount(payIn),
          payOut: amount(payOut),
          note: note.trim() || null,
        },
      });
      // The entry has to exist before a receipt can point at it, so files upload after the row is saved.
      for (const file of files) {
        const { url } = await upload(file);
        await addCashReceipt({ data: { id: result.id, url, filename: file.name } });
      }
      return result;
    },
    onSuccess: () => {
      toast.success(entry ? 'Entry updated' : dir === 'in' ? 'Cash in recorded' : 'Cash out recorded');
      onSaved();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const isIn = dir === 'in';

  return (
    <Dialog open onOpenChange={next => !next && onClose()}>
      <DialogContent className="w-[min(30rem,calc(100vw-1rem))] gap-3">
        <DialogTitle className="text-sm font-semibold">
          {entry ? 'Edit entry' : isIn ? 'Cash in - money added to the box' : 'Cash out - money spent from the box'}
        </DialogTitle>
        <VisualElement as="form" visualId="components-petty-cash-panel-tsx-form-690-8"
          className="space-y-2"
          onSubmit={event => {
            event.preventDefault();
            save.mutate();
          }}
        >
          {!entry && (
            <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-698-12" className="grid grid-cols-2 gap-1 rounded-lg border border-border p-0.5">
              <VisualElement as="button" visualId="components-petty-cash-panel-tsx-button-699-14"
                type="button"
                onClick={() => setDir('in')}
                aria-pressed={isIn}
                className={cn(
                  'flex h-11 items-center justify-center gap-1 rounded-md text-xs font-semibold sm:h-8',
                  isIn ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted',
                )}
              >
                <ArrowDownLeft className="h-3.5 w-3.5" /> Cash in
              </VisualElement>
              <VisualElement as="button" visualId="components-petty-cash-panel-tsx-button-710-14"
                type="button"
                onClick={() => setDir('out')}
                aria-pressed={!isIn}
                className={cn(
                  'flex h-11 items-center justify-center gap-1 rounded-md text-xs font-semibold sm:h-8',
                  !isIn ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted',
                )}
              >
                <ArrowUpRight className="h-3.5 w-3.5" /> Cash out
              </VisualElement>
            </VisualElement>
          )}

          <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-724-10" className="grid grid-cols-2 gap-2">
            <VisualElement as="label" visualId="components-petty-cash-panel-tsx-label-725-12" className="space-y-1">
              <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-726-14" className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Date</VisualElement>
              <VisualElement as={Input} autoComplete="off" aria-label="Date" visualId="components-petty-cash-panel-tsx-Input-727-14" type="date" className="h-11 text-xs sm:h-9" value={date} onChange={event => setDate(event.target.value)} required />
            </VisualElement>
            <VisualElement as="label" visualId="components-petty-cash-panel-tsx-label-729-12" className="space-y-1">
              <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-730-14" className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Amount{isIn ? ' in' : ' out'}
              </VisualElement>
              <VisualElement as={Input} type="text" autoComplete="off" aria-label="Amount" visualId="components-petty-cash-panel-tsx-Input-733-14"
                className="h-11 text-xs font-semibold tabular-nums sm:h-9"
                inputMode="decimal"
                placeholder="0.00"
                value={isIn ? payIn : payOut}
                onChange={event => (isIn ? setPayIn(event.target.value) : setPayOut(event.target.value))}
                autoFocus
              />
            </VisualElement>
          </VisualElement>

          <VisualElement as="label" visualId="components-petty-cash-panel-tsx-label-744-10" className="block space-y-1">
            <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-745-12" className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {isIn ? 'Where it came from' : 'Purpose'}
            </VisualElement>
            <VisualElement as={Input} type="text" autoComplete="off" visualId="components-petty-cash-panel-tsx-Input-748-12"
              className="h-11 text-xs sm:h-9"
              placeholder={isIn ? 'Tips · Pluto card top-up · cash added' : 'Paid ice · Kareem taxi · Bon cafe'}
              value={purpose}
              onChange={event => setPurpose(event.target.value)}
              required
            />
          </VisualElement>

          <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-757-10" className="grid grid-cols-2 gap-2">
            <VisualElement as="label" visualId="components-petty-cash-panel-tsx-label-758-12" className="space-y-1">
              <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-759-14" className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Head</VisualElement>
              <VisualElement as="select" visualId="components-petty-cash-panel-tsx-select-760-14"
                className="h-11 w-full rounded-md border border-input bg-background px-2 text-xs sm:h-9"
                value={head}
                onChange={event => setHead(event.target.value)}
              >
                <VisualElement as="option" visualId="components-petty-cash-panel-tsx-option-765-16" value="">Uncategorised</VisualElement>
                {HEADS.map(option => (
                  <VisualElement as="option" visualId="components-petty-cash-panel-tsx-option-767-18" visualInstance={option} key={option} value={option}>{option}</VisualElement>
                ))}
              </VisualElement>
            </VisualElement>
            <VisualElement as="label" visualId="components-petty-cash-panel-tsx-label-771-12" className="space-y-1">
              <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-772-14" className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Branch</VisualElement>
              <VisualElement as="select" visualId="components-petty-cash-panel-tsx-select-773-14"
                className="h-11 w-full rounded-md border border-input bg-background px-2 text-xs sm:h-9"
                value={branch}
                onChange={event => setBranch(event.target.value)}
              >
                <VisualElement as="option" visualId="components-petty-cash-panel-tsx-option-778-16" value="">—</VisualElement>
                {BRANCHES.map(option => (
                  <VisualElement as="option" visualId="components-petty-cash-panel-tsx-option-780-18" visualInstance={option} key={option} value={option}>{option}</VisualElement>
                ))}
              </VisualElement>
            </VisualElement>
          </VisualElement>

          <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-786-10" className="grid grid-cols-2 gap-2">
            <VisualElement as="label" visualId="components-petty-cash-panel-tsx-label-787-12" className="space-y-1">
              <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-788-14" className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Paid to</VisualElement>
              <VisualElement as={Input} type="text" autoComplete="off" aria-label="Paid to" visualId="components-petty-cash-panel-tsx-Input-789-14" className="h-11 text-xs sm:h-9" placeholder="Joey · supplier" value={paidTo} onChange={event => setPaidTo(event.target.value)} />
            </VisualElement>
            <VisualElement as="label" visualId="components-petty-cash-panel-tsx-label-791-12" className="space-y-1">
              <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-792-14" className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Note</VisualElement>
              <VisualElement as={Input} type="text" autoComplete="off" aria-label="Note" visualId="components-petty-cash-panel-tsx-Input-793-14" className="h-11 text-xs sm:h-9" placeholder="Optional" value={note} onChange={event => setNote(event.target.value)} />
            </VisualElement>
          </VisualElement>

          <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-797-10" className="space-y-1">
            <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-798-12" className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Receipts</VisualElement>
            <VisualElement as="input" visualId="components-petty-cash-panel-tsx-input-799-12"
              ref={picker}
              type="file"
              accept="image/*,application/pdf"
              multiple
              className="hidden"
              onChange={event => {
                setFiles(current => [...current, ...Array.from(event.target.files ?? [])]);
                event.target.value = '';
              }}
            />
            <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-810-12" className="flex flex-wrap items-center gap-1">
              <VisualElement as={Button} visualId="components-petty-cash-panel-tsx-Button-811-14" type="button" variant="outline" size="sm" className="gap-1.5 text-[11px]" onClick={() => picker.current?.click()}>
                <Paperclip className="h-3 w-3" /> Add files
              </VisualElement>
              {files.map((file, index) => (
                <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-815-16" visualInstance={file.name + index} key={file.name + index} className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[10px]">
                  {file.name.slice(0, 24)}
                  <VisualElement as="button" visualId="components-petty-cash-panel-tsx-button-817-18" type="button" aria-label={'Remove ' + file.name} onClick={() => setFiles(current => current.filter((_, i) => i !== index))}>
                    <X className="h-3 w-3" />
                  </VisualElement>
                </VisualElement>
              ))}
              {entry && entry.receipts.length > 0 && (
                <VisualElement as="span" visualId="components-petty-cash-panel-tsx-span-823-16" className="text-[10px] text-muted-foreground">{entry.receipts.length} already attached</VisualElement>
              )}
            </VisualElement>
          </VisualElement>

          <VisualElement as="div" visualId="components-petty-cash-panel-tsx-div-828-10" className="flex justify-end gap-2 pt-1">
            <VisualElement as={Button} visualId="components-petty-cash-panel-tsx-Button-829-12" type="button" variant="ghost" size="sm" className="text-xs" onClick={onClose}>
              Cancel
            </VisualElement>
            <VisualElement as={Button} visualId="components-petty-cash-panel-tsx-Button-832-12"
              type="submit"
              size="sm"
              className="text-xs"
              disabled={save.isPending || !purpose.trim() || (isIn ? !amount(payIn) : !amount(payOut))}
            >
              {save.isPending ? 'Saving…' : entry ? 'Save changes' : isIn ? 'Add cash in' : 'Add cash out'}
            </VisualElement>
          </VisualElement>
        </VisualElement>
      </DialogContent>
    </Dialog>
  );
}
