import { VisualElement, VisualScope } from './visual-content';
import { useNavigate } from '@tanstack/react-router';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@project/components/ui/button';
import { Input } from '@project/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@project/components/ui/dropdown-menu';
import { Skeleton } from '@project/components/ui/skeleton';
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
import { addDays, monthLabel, shiftYm, shortDate, type Rota } from '../lib/rota';
import { DEPT_GROUP_FILTERS, GROUP_FILTERS, type DeptGroupFilter, type GroupFilter } from '../lib/types';

/**
 * A destructive action that asks first. The app's rule: reversible actions get Undo (the schedule has one),
 * irreversible ones confirm. Before this, cancelling a leave request was a single unconfirmed tap while
 * clearing a roster cell was undoable - the same act, two different conventions.
 */
export function ConfirmButton({
  children,
  title,
  description = 'This cannot be undone.',
  confirmLabel = 'Delete',
  onConfirm,
  className,
  variant = 'ghost',
  disabled,
  ariaLabel,
  confirmClassName,
}: {
  children: ReactNode;
  title: string;
  description?: string;
  confirmLabel?: string;
  onConfirm: () => void;
  className?: string;
  variant?: 'ghost' | 'outline' | 'default' | 'destructive';
  disabled?: boolean;
  ariaLabel?: string;
  confirmClassName?: string;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <VisualElement as={Button} visualId="components-bits-tsx-Button-71-8" variant={variant} disabled={disabled} aria-label={ariaLabel} title={title} className={className}>
          {children}
        </VisualElement>
      </AlertDialogTrigger>
      <AlertDialogContent className="rounded-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-11 rounded-full sm:h-9">Keep it</AlertDialogCancel>
          <AlertDialogAction
            className={cn(
              'h-11 rounded-full sm:h-9',
              confirmClassName ?? 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
            )}
            onClick={onConfirm}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Shared error screen for data routes. Without one, a failed read (a dropped request, a
 * FORBIDDEN from an expired session) replaces the page with the router's generic screen
 * and offers no way back - the visitor has to guess that reloading helps.
 */
export function RouteError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <VisualElement as="div" visualId="components-bits-tsx-div-104-4" className="flex min-h-[60vh] flex-col items-center justify-center gap-2 p-8 text-center">
      <AlertTriangle className="h-6 w-6 text-warning" />
      <VisualElement as="p" visualId="components-bits-tsx-p-106-6" className="text-sm font-semibold text-foreground">This page couldn't load</VisualElement>
      <VisualElement as="p" visualId="components-bits-tsx-p-107-6" className="max-w-md text-xs text-muted-foreground">{error.message}</VisualElement>
      <VisualElement as={Button} visualId="components-bits-tsx-Button-108-6" variant="outline" className="mt-1 rounded-full" onClick={reset}>
        Try again
      </VisualElement>
    </VisualElement>
  );
}

export type SortDir = 'asc' | 'desc';
export type SortState<K extends string = string> = { key: K; dir: SortDir } | null;

export function nextSort<K extends string>(current: SortState<K>, key: K, defaultDir: SortDir = 'desc'): SortState<K> {
  if (!current || current.key !== key) return { key, dir: defaultDir };
  if (current.dir === defaultDir) return { key, dir: defaultDir === 'desc' ? 'asc' : 'desc' };
  return null;
}

export function SortableHeader<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  defaultDir = 'desc',
  align = 'center',
  title,
  className,
}: {
  label: ReactNode;
  sortKey: K;
  sort: SortState<K>;
  onSort: (next: SortState<K>) => void;
  defaultDir?: SortDir;
  align?: 'left' | 'center' | 'right';
  title?: string;
  className?: string;
}) {
  const active = sort?.key === sortKey;
  const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <VisualElement as="th" visualId="components-bits-tsx-th-146-4"
      title={title}
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn(
        'px-2 py-2 font-semibold select-none',
        align === 'left' && 'text-left',
        align === 'center' && 'text-center',
        align === 'right' && 'text-right',
        className,
      )}
    >
      <VisualElement as="button" visualId="components-bits-tsx-button-157-6"
        type="button"
        onClick={() => onSort(nextSort(sort, sortKey, defaultDir))}
        className={cn(
          'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 transition-colors hover:bg-background/80 hover:text-foreground active:opacity-70',
          active && 'font-semibold text-primary',
        )}
      >
        <VisualElement as="span" visualId="components-bits-tsx-span-165-8">{label}</VisualElement>
        <Icon className={cn('h-3 w-3 shrink-0', active ? 'text-primary' : 'opacity-45')} />
      </VisualElement>
    </VisualElement>
  );
}

export function PageHeader({
  title,
  subtitle,
  nav,
  actions,
  style,
  'data-foh-element': element,
}: {
  title: string;
  subtitle?: ReactNode;
  /** Time navigation (month / week / day stepper). Always this slot, never inside `actions`. */
  nav?: ReactNode;
  actions?: ReactNode;
  style?: React.CSSProperties;
  'data-foh-element'?: string;
}) {
  // Phone: the title is sr-only - the sticky phone header already shows the page name, so keeping a
  // visible h1 here printed the same words twice in the same 15px semibold. The row is just the time
  // stepper / actions now; the h1 stays in the tree for screen readers. Desktop keeps the 22/26px
  // title with its subtitle.
  return (
    <VisualElement as="div" visualId="components-bits-tsx-div-191-4" data-foh-element={element} style={style} className="mb-3 flex flex-col gap-1.5 sm:mb-5 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-3">
      <VisualElement as="div" visualId="components-bits-tsx-div-192-6" className="flex min-w-0 items-center gap-2 sm:flex-wrap sm:items-end sm:gap-x-3 sm:gap-y-2">
        <VisualElement as="div" visualId="components-bits-tsx-div-193-8" className="min-w-0 flex-1 sm:flex-none">
          <VisualElement as="h1" visualId="components-bits-tsx-h1-194-10" data-foh-element="page-title" className="sr-only truncate text-[15px] font-semibold leading-tight tracking-[-0.014em] text-foreground sm:not-sr-only sm:whitespace-normal sm:text-[22px] sm:leading-[1.15] sm:tracking-[-0.022em] lg:text-[26px]">
            {title}
          </VisualElement>
          {subtitle && (
            <VisualElement as="p" visualId="components-bits-tsx-p-198-12" className="mt-0.5 hidden text-xs font-normal leading-[1.4] tracking-[-0.016em] text-muted-foreground sm:block sm:text-sm">
              {subtitle}
            </VisualElement>
          )}
        </VisualElement>
        {nav && <VisualElement as="div" visualId="components-bits-tsx-div-203-16" className="shrink-0 print:hidden">{nav}</VisualElement>}
      </VisualElement>
      {actions && (
        <VisualElement as="div" visualId="components-bits-tsx-div-206-8" className="no-scrollbar -mx-0.5 flex items-center gap-1.5 overflow-x-auto px-0.5 print:hidden sm:flex-wrap sm:overflow-visible sm:gap-2">
          {actions}
        </VisualElement>
      )}
    </VisualElement>
  );
}

/** Week stepper for the weekly roster - the same pill as DayNav/MonthNav. */
export function WeekNav({ week, onChange, onPick }: { week: string; onChange: (w: string) => void; onPick?: () => void }) {
  return (
    <VisualElement as="div" visualId="components-bits-tsx-div-241-4" className="flex h-12 items-center rounded-full border border-border bg-card px-0.5 sm:h-9">
      <VisualElement as={Button} visualId="components-bits-tsx-Button-242-6"
        variant="ghost"
        size="icon"
        className="h-11 w-11 rounded-full sm:h-9 sm:w-9"
        onClick={() => onChange(addDays(week, -7))}
        aria-label="Previous week"
      >
        <ChevronLeft className="h-3.5 w-3.5" />
      </VisualElement>
      {onPick ? (
        <VisualElement as="button" visualId="components-bits-tsx-button-246-6"
          type="button"
          onClick={onPick}
          aria-haspopup="dialog"
          aria-label={`Change week, currently ${shortDate(week)}`}
          title="Change week"
          className="inline-flex h-11 min-w-[116px] items-center justify-center rounded-full px-2 text-xs font-semibold tracking-[-0.014em] transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9"
        >
          {shortDate(week)}
        </VisualElement>
      ) : (
        <VisualElement as="span" visualId="components-bits-tsx-span-246-6" className="min-w-[116px] text-center text-xs font-semibold tracking-[-0.014em]">{shortDate(week)}</VisualElement>
      )}
      <VisualElement as={Button} visualId="components-bits-tsx-Button-250-6"
        variant="ghost"
        size="icon"
        className="h-11 w-11 rounded-full sm:h-9 sm:w-9"
        onClick={() => onChange(addDays(week, 7))}
        aria-label="Next week"
      >
        <ChevronRight className="h-3.5 w-3.5" />
      </VisualElement>
    </VisualElement>
  );
}

/** Day stepper for the day-scoped pages - the same pill as MonthNav, so time nav reads once. */
export function DayNav({ date, onChange, onPick }: { date: string; onChange: (d: string) => void; onPick?: () => void }) {
  return (
    <VisualElement as="div" visualId="components-bits-tsx-div-217-4" className="flex h-12 items-center rounded-full border border-border bg-card px-0.5 sm:h-9">
      <VisualElement as={Button} visualId="components-bits-tsx-Button-218-6"
        variant="ghost"
        size="icon"
        className="h-11 w-11 rounded-full sm:h-9 sm:w-9"
        onClick={() => onChange(addDays(date, -1))}
        aria-label="Previous day"
      >
        <ChevronLeft className="h-3.5 w-3.5" />
      </VisualElement>
      {onPick ? (
        <VisualElement as="button" visualId="components-bits-tsx-button-227-5"
          type="button"
          onClick={onPick}
          aria-haspopup="dialog"
          aria-label={`Change date, currently ${shortDate(date)}`}
          title="Change date"
          className="inline-flex h-11 min-w-[116px] items-center justify-center rounded-full px-2 text-xs font-semibold tracking-[-0.014em] transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9"
        >
          {shortDate(date)}
        </VisualElement>
      ) : (
        <VisualElement as="span" visualId="components-bits-tsx-span-227-6" className="min-w-[116px] text-center text-xs font-semibold tracking-[-0.014em]">{shortDate(date)}</VisualElement>
      )}
      <VisualElement as={Button} visualId="components-bits-tsx-Button-228-6"
        variant="ghost"
        size="icon"
        className="h-11 w-11 rounded-full sm:h-9 sm:w-9"
        onClick={() => onChange(addDays(date, 1))}
        aria-label="Next day"
      >
        <ChevronRight className="h-3.5 w-3.5" />
      </VisualElement>
    </VisualElement>
  );
}

export function MonthNav({ ym, onChange, full }: { ym: string; onChange: (ym: string) => void; full?: boolean }) {
  return (
    <VisualElement as="div" visualId="components-bits-tsx-div-243-4" className={cn('flex h-12 items-center rounded-full border border-border bg-card px-0.5 sm:h-9', full && 'w-full')}>
      <VisualElement as={Button} visualId="components-bits-tsx-Button-244-6"
        variant="ghost"
        size="icon"
        className="h-11 w-11 rounded-full sm:h-9 sm:w-9"
        onClick={() => onChange(shiftYm(ym, -1))}
        aria-label="Previous month"
      >
        <ChevronLeft className="h-3.5 w-3.5" />
      </VisualElement>
      <VisualElement as="span" visualId="components-bits-tsx-span-253-6"
        className={cn(
          'text-center text-xs font-semibold tracking-[-0.014em]',
          full ? 'flex-1' : 'min-w-[116px] sm:min-w-[126px]',
        )}
      >
        {monthLabel(ym)}
      </VisualElement>
      <VisualElement as={Button} visualId="components-bits-tsx-Button-261-6"
        variant="ghost"
        size="icon"
        className="h-11 w-11 rounded-full sm:h-9 sm:w-9"
        onClick={() => onChange(shiftYm(ym, 1))}
        aria-label="Next month"
      >
        <ChevronRight className="h-3.5 w-3.5" />
      </VisualElement>
    </VisualElement>
  );
}

/** Month navigation bound to the `month` search param of the current route. */
export function RouteMonthNav({ ym, full }: { ym: string; full?: boolean }) {
  const navigate = useNavigate();
  return (
    <VisualScope visualId="components-bits-tsx-MonthNav-278-4"><MonthNav
      full={full}
      ym={ym}
      onChange={m => navigate({ to: '.', search: (s: Record<string, unknown>) => ({ ...s, month: m }) })}
    /></VisualScope>
  );
}

/** One segmented control for every filter in the app; each option announces its pressed state. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  gap,
  ariaLabel,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  gap?: boolean;
  ariaLabel?: string;
}) {
  return (
    <VisualElement as="div" visualId="components-bits-tsx-div-299-4"
      role="group"
      aria-label={ariaLabel}
      className={cn(
        'no-scrollbar flex h-12 max-w-full shrink-0 items-center overflow-x-auto rounded-full border border-border bg-card p-0.5 sm:h-9',
        gap && 'gap-0.5',
      )}
    >
      {options.map(o => (
        <VisualElement as="button" visualId="components-bits-tsx-button-306-8" visualInstance={o.value}
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-11 whitespace-nowrap rounded-full px-1.5 text-xs font-normal tracking-[-0.014em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8 sm:px-3',
            value === o.value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </VisualElement>
      ))}
    </VisualElement>
  );
}

/** Picker tiles for a sheet. A sheet is a deliberate place, so every option gets a full-width target
 *  instead of a 60 px sliver inside a capsule whose scrollbar nobody can see. */
export function OptionTiles<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  columns = 2,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  ariaLabel: string;
  columns?: 2 | 3;
}) {
  return (
    <VisualElement as="div" visualId="components-bits-tsx-div-339-4"
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn('grid gap-2', columns === 3 ? 'grid-cols-3' : 'grid-cols-2')}
    >
      {options.map(o => {
        const on = value === o.value;
        return (
          <VisualElement as="button" visualId="components-bits-tsx-button-347-10" visualInstance={o.value}
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              'flex h-12 items-center justify-center rounded-xl border text-sm font-semibold tracking-[-0.01em] transition-colors',
              on
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-foreground hover:bg-muted/60 active:bg-muted',
            )}
          >
            {o.label}
          </VisualElement>
        );
      })}
    </VisualElement>
  );
}

export function GroupTabs({ value, onChange }: { value: GroupFilter; onChange: (g: GroupFilter) => void }) {
  return <VisualScope visualId="components-bits-tsx-Segmented-369-9"><Segmented ariaLabel="Team" options={GROUP_FILTERS.map(g => ({ value: g, label: g }))} value={value} onChange={onChange} /></VisualScope>;
}

const DEPT_GROUP_LABELS: Record<DeptGroupFilter, string> = {
  All: 'All',
  Floor: 'Floor',
  Coffee: 'Coffee',
  Bar: 'Bar',
};

export function DeptGroupTabs({ value, onChange }: { value: DeptGroupFilter; onChange: (v: DeptGroupFilter) => void }) {
  return (
    <VisualScope visualId="components-bits-tsx-Segmented-381-4"><Segmented
      gap
      ariaLabel="Department"
      options={DEPT_GROUP_FILTERS.map(d => ({ value: d, label: DEPT_GROUP_LABELS[d] }))}
      value={value}
      onChange={onChange}
    /></VisualScope>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search staff…',
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <VisualElement as="div" visualId="components-bits-tsx-div-402-4" className={cn('relative w-full sm:w-52', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <VisualElement as={Input} type="text" autoComplete="off" visualId="components-bits-tsx-Input-404-6"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-11 rounded-full border-border bg-card pl-8 pr-11 text-xs tracking-[-0.014em] focus-visible:ring-2 focus-visible:ring-ring sm:h-9 sm:pr-7"
      />
      {value && (
        <VisualElement as="button" visualId="components-bits-tsx-button-411-8"
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted sm:right-2 sm:h-6 sm:w-6"
        >
          <X className="h-3 w-3" />
        </VisualElement>
      )}
    </VisualElement>
  );
}

/**
 * The filter/report bar that sits above a list or table: one border, one padding, one gap.
 * It existed as a hand-copied class string on each page, which is how those pages drifted apart.
 */
export function Toolbar({ children, className, style, 'data-foh-element': element }: { children: ReactNode; className?: string; style?: React.CSSProperties; 'data-foh-element'?: string }) {
  return (
    <VisualElement as="div" visualId="components-bits-tsx-div-430-4" data-foh-element={element} style={style} className={cn('mb-3.5 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-2', className)}>
      {children}
    </VisualElement>
  );
}

/** A row of Stat tiles: two across on a phone, four from sm up. */
export function StatRow({ children, className }: { children: ReactNode; className?: string }) {
  return <VisualElement as="div" visualId="components-bits-tsx-div-438-9" className={cn('mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4', className)}>{children}</VisualElement>;
}

export function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'good' | 'bad' | 'warn';
}) {
  return (
    <VisualElement as="div" visualId="components-bits-tsx-div-453-4" className="flex h-full min-w-0 flex-col rounded-lg border border-border bg-card px-4 py-3">
      <VisualElement as="div" visualId="components-bits-tsx-div-454-6" className="truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground" title={label}>
        {label}
      </VisualElement>
      <VisualElement as="div" visualId="components-bits-tsx-div-457-6"
        className={cn(
          'mt-1 font-mono text-xl font-semibold leading-tight tracking-[-0.02em] tabular-nums sm:text-2xl',
          tone === 'good' && 'text-success',
          tone === 'bad' && 'text-destructive',
          tone === 'warn' && 'text-warning',
        )}
      >
        {value}
      </VisualElement>
      {hint && <VisualElement as="div" visualId="components-bits-tsx-div-467-15" className="mt-0.5 truncate text-xs tracking-[-0.014em] text-muted-foreground">{hint}</VisualElement>}
    </VisualElement>
  );
}

export function ShiftChip({ code, rota, className }: { code: string; rota: Rota; className?: string }) {
  const c = rota.codes.get(code);
  if (!code) return <VisualElement as="span" visualId="components-bits-tsx-span-474-20" className="text-muted-foreground">—</VisualElement>;
  return (
    <VisualElement as="span" visualId="components-bits-tsx-span-476-4"
      className={cn(
        'inline-block whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-xs font-semibold text-neutral-800',
        className,
      )}
      style={{ backgroundColor: c?.colorHex ?? 'hsl(var(--unassigned))' }}
    >
      {code}
    </VisualElement>
  );
}

/**
 * One export control per report page: the file formats live behind it, with Print / PDF last.
 * Replaces the row of look-alike "Export Excel" / "Print / PDF" buttons that sat side by side.
 */
export function ExportMenu({ items }: { items: { label: string; onSelect: () => void }[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <VisualElement as={Button} visualId="components-bits-tsx-Button-496-8"
          variant="outline"
          className="h-11 rounded-full border-primary bg-card px-3.5 text-xs font-normal text-primary hover:bg-primary/5 hover:text-primary print:hidden sm:h-9"
        >
          <Download className="mr-1.5 h-3.5 w-3.5" /> Export
          <ChevronDown className="ml-1 h-3 w-3 opacity-70" />
        </VisualElement>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {items.map(item => (
          <DropdownMenuItem key={item.label} onSelect={item.onSelect}>
            {item.label}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => window.print()}>Print / PDF</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function PageSkeleton() {
  return (
    <VisualElement as="div" visualId="components-bits-tsx-div-519-4" className="space-y-4">
      <Skeleton className="h-11 sm:h-9 w-64 rounded-full" />
      <VisualElement as="div" visualId="components-bits-tsx-div-521-6" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-20 rounded-lg" />
        ))}
      </VisualElement>
      <Skeleton className="h-80 rounded-lg" />
    </VisualElement>
  );
}

export function Pill({ children, tone }: { children: ReactNode; tone: 'good' | 'bad' | 'warn' | 'muted' }) {
  return (
    <VisualElement as="span" visualId="components-bits-tsx-span-533-4"
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold uppercase tracking-wide',
        tone === 'good' && 'bg-success-subtle text-success',
        tone === 'bad' && 'bg-danger-subtle text-danger',
        tone === 'warn' && 'bg-warning-subtle text-warning',
        tone === 'muted' && 'bg-muted text-muted-foreground',
      )}
    >
      {children}
    </VisualElement>
  );
}

/** All / Opening / Closing. The department split is gone; the roster still reads in two halves. */
export function SectionFilter({
  value,
  onChange,
}: {
  value: 'All' | 'Opening' | 'Closing';
  onChange: (v: 'All' | 'Opening' | 'Closing') => void;
}) {
  // 'All' as a value keeps the route param stable; the label reads 'Any' so it never repeats the Team
  // capsule's 'All' beside it.
  const options: ('All' | 'Opening' | 'Closing')[] = ['All', 'Opening', 'Closing'];
  const label = (o: 'All' | 'Opening' | 'Closing') => (o === 'All' ? 'Any' : o);
  return (
    <VisualElement as="div" visualId="components-bits-tsx-div-557-4"
      role="group"
      aria-label="Filter by part of day"
      className="flex h-12 shrink-0 items-center rounded-full border border-border bg-card p-0.5 sm:h-9"
    >
      {options.map(o => (
        <VisualElement as="button" visualId="components-bits-tsx-button-563-8" visualInstance={o}
          key={o}
          type="button"
          aria-pressed={value === o}
          onClick={() => onChange(o)}
          className={cn(
            'h-11 whitespace-nowrap rounded-full px-1.5 text-xs tracking-[-0.014em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-8 sm:px-3',
            value === o
              ? 'bg-primary font-normal text-primary-foreground'
              : 'font-normal text-muted-foreground hover:text-foreground',
          )}
        >
          {/* Phones get the short words so the Team and Staff-rows capsules fit side by side. */}
          <span className="sm:hidden">{o === 'All' ? 'Any' : o === 'Opening' ? 'Open' : 'Close'}</span>
          <span className="hidden sm:inline">{label(o)}</span>
        </VisualElement>
      ))}
    </VisualElement>
  );
}
