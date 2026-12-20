import type { ReactNode } from 'react';
import { useIsMobile } from '@project/components/hooks/use-mobile';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { Sheet, SheetContent, SheetFooter, SheetHeader, SheetTitle } from '@project/components/ui/sheet';
import { cn } from '@project/components/lib/utils';

/**
 * One dialog API that is a centred Dialog on tablet/desktop and a bottom Sheet on a phone.
 *
 * The four staff request flows (leave, day off, sick certificate, shift swap) opened as centred
 * Radix Dialogs, which on a 390x844 phone sit under the keyboard with the actions out of thumb
 * reach. Every part mirrors its Dialog counterpart, so a screen only changes the tag name.
 */

export function ResponsiveDialog({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const isMobile = useIsMobile();
  if (isMobile) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        {children}
      </Sheet>
    );
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {children}
    </Dialog>
  );
}

export function ResponsiveDialogContent({ className, children }: { className?: string; children: ReactNode }) {
  const isMobile = useIsMobile();
  if (isMobile) {
    return (
      <SheetContent
        side="bottom"
        className={cn('max-h-[90dvh] gap-3 overflow-y-auto rounded-t-2xl pb-safe', className)}
      >
        {children}
      </SheetContent>
    );
  }
  return <DialogContent className={className}>{children}</DialogContent>;
}

export function ResponsiveDialogHeader({ className, children }: { className?: string; children: ReactNode }) {
  const isMobile = useIsMobile();
  if (isMobile) return <SheetHeader className={cn('pr-8 text-left', className)}>{children}</SheetHeader>;
  return <DialogHeader className={className}>{children}</DialogHeader>;
}

export function ResponsiveDialogTitle({ children }: { children: ReactNode }) {
  const isMobile = useIsMobile();
  if (isMobile) return <SheetTitle className="text-sm font-semibold">{children}</SheetTitle>;
  return <DialogTitle>{children}</DialogTitle>;
}

export function ResponsiveDialogFooter({ className, children }: { className?: string; children: ReactNode }) {
  const isMobile = useIsMobile();
  if (isMobile) {
    return <SheetFooter className={cn('flex flex-row justify-end gap-2', className)}>{children}</SheetFooter>;
  }
  return <DialogFooter className={className}>{children}</DialogFooter>;
}
