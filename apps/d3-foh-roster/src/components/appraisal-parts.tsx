import { VisualElement, VisualScope } from './visual-content';
import { useState, type ReactNode } from 'react';
import { Check, ChevronDown, FileDown, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@project/components/ui/button';
import { cn } from '@project/components/lib/utils';
import { downloadAppraisalPdf } from '../lib/roster.functions';

const STEPS = ['Self review', 'Manager review', 'Discussed', 'Acknowledged'] as const;

/** Where the appraisal is, as four steps rather than a paragraph to read. */
export function ReviewSteps({ status }: { status: string }) {
  const at = Math.max(0, STEPS.indexOf((status === 'Not started' ? 'Self review' : status) as (typeof STEPS)[number]));
  return (
    <VisualElement as="ol" visualId="components-appraisal-parts-tsx-ol-15-4" className="flex w-full items-center gap-1 sm:gap-2" aria-label="Appraisal progress">
      {STEPS.map((step, i) => {
        const done = i < at || status === 'Acknowledged';
        const current = i === at && status !== 'Acknowledged';
        return (
          <VisualElement as="li" visualId="components-appraisal-parts-tsx-li-20-10" visualInstance={step} key={step} className="flex flex-1 items-center gap-1 sm:gap-2">
            <VisualElement as="span" visualId="components-appraisal-parts-tsx-span-21-12"
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold',
                done && 'border-primary bg-primary text-primary-foreground',
                current && 'border-primary text-primary ring-4 ring-primary/15',
                !done && !current && 'border-border text-muted-foreground',
              )}
            >
              {done ? <Check className="size-3.5" /> : i + 1}
            </VisualElement>
            <VisualElement as="span" visualId="components-appraisal-parts-tsx-span-31-12" className={cn('hidden text-xs sm:inline', current ? 'font-semibold' : 'text-muted-foreground')}>
              {step}
            </VisualElement>
            {i < STEPS.length - 1 && <VisualElement as="span" visualId="components-appraisal-parts-tsx-span-34-37" className={cn('h-px flex-1', done ? 'bg-primary' : 'bg-border')} />}
          </VisualElement>
        );
      })}
    </VisualElement>
  );
}

/** A numbered part of the form that folds away, with its progress in the header. */
export function FormSection({
  number,
  title,
  status,
  done,
  children,
  defaultOpen = true,
}: {
  number?: number;
  title: string;
  status?: string;
  done?: boolean;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <VisualElement as="section" visualId="components-appraisal-parts-tsx-section-60-4" className="rounded-xl border border-border bg-background">
      <VisualElement as="button" visualId="components-appraisal-parts-tsx-button-61-6"
        type="button"
        onClick={() => setOpen(o => !o)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left active:scale-100"
        aria-expanded={open}
      >
        {number !== undefined && (
          <VisualElement as="span" visualId="components-appraisal-parts-tsx-span-68-10"
            className={cn(
              'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
              done ? 'bg-success-subtle text-success' : 'bg-accent text-accent-foreground',
            )}
          >
            {done ? <Check className="size-4" /> : number}
          </VisualElement>
        )}
        <VisualElement as="span" visualId="components-appraisal-parts-tsx-span-77-8" className="flex-1 text-base font-semibold">{title}</VisualElement>
        {status && <VisualElement as="span" visualId="components-appraisal-parts-tsx-span-78-19" className="text-xs text-muted-foreground">{status}</VisualElement>}
        <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </VisualElement>
      {open && <VisualElement as="div" visualId="components-appraisal-parts-tsx-div-81-15" className="space-y-4 border-t border-border px-4 py-4">{children}</VisualElement>}
    </VisualElement>
  );
}

/** One signature box: who signs, when, and whether it is done. */
export function SignOff({ role, name, date, note }: { role: string; name: string; date: string; note?: string }) {
  return (
    <VisualElement as="div" visualId="components-appraisal-parts-tsx-div-89-4"
      className={cn(
        'rounded-xl border p-3',
        date ? 'border-success-border bg-success-subtle/40' : 'border-dashed border-border',
      )}
    >
      <VisualElement as="div" visualId="components-appraisal-parts-tsx-div-95-6" className="flex items-center justify-between gap-2">
        <VisualElement as="span" visualId="components-appraisal-parts-tsx-span-96-8" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{role}</VisualElement>
        <VisualElement as="span" visualId="components-appraisal-parts-tsx-span-97-8"
          className={cn(
            'rounded-full px-2 py-0.5 text-[11px] font-semibold',
            date ? 'bg-success-subtle text-success' : 'bg-muted text-muted-foreground',
          )}
        >
          {date ? 'Signed' : 'Waiting'}
        </VisualElement>
      </VisualElement>
      <VisualElement as="div" visualId="components-appraisal-parts-tsx-div-106-6" className="mt-2 text-sm font-semibold">{name || 'Not set'}</VisualElement>
      <VisualElement as="div" visualId="components-appraisal-parts-tsx-div-107-6" className="text-xs text-muted-foreground">{date ? `Signed ${date}` : 'Not signed yet'}</VisualElement>
      {note && <VisualElement as="p" visualId="components-appraisal-parts-tsx-p-108-15" className="mt-2 whitespace-pre-wrap text-xs text-muted-foreground">“{note}”</VisualElement>}
    </VisualElement>
  );
}

/** Builds the appraisal PDF on the server and opens it in a new tab. */
export function PdfButton({ appraisalId }: { appraisalId: string }) {
  const pdf = useMutation({
    mutationFn: () => downloadAppraisalPdf({ data: { id: appraisalId } }),
    onSuccess: ({ url }) => {
      const opened = window.open(url, '_blank', 'noopener');
      if (!opened) window.location.href = url;
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <VisualElement as={Button} visualId="components-appraisal-parts-tsx-Button-124-4" variant="outline" size="sm" onClick={() => pdf.mutate()} disabled={pdf.isPending}>
      {pdf.isPending ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />}
      {pdf.isPending ? 'Preparing PDF…' : 'Print / PDF'}
    </VisualElement>
  );
}
