import { VisualElement, VisualScope } from './visual-content';
import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@project/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@project/components/ui/dialog';
import { Input } from '@project/components/ui/input';
import { Label } from '@project/components/ui/label';
import { Textarea } from '@project/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@project/components/ui/select';
import { saveOnboardingItem } from '../lib/onboarding.functions';

const SECTIONS = ['Paperwork', 'Uniform & Kit', 'Systems Access', 'Training', 'First Week'] as const;
export type ItemDraft = { id?: string; title: string; section: string; dueDay: number; details: string };

export function ItemDialog({ draft, onClose }: { draft: ItemDraft | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<ItemDraft | null>(draft);
  const [error, setError] = useState('');
  useEffect(() => {
    setForm(draft);
    setError('');
  }, [draft]);
  const save = useMutation({
    mutationFn: (f: ItemDraft) =>
      saveOnboardingItem({ data: { id: f.id, title: f.title, section: f.section as (typeof SECTIONS)[number], dueDay: f.dueDay, details: f.details } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['onboarding'] });
      toast('Checklist updated');
      onClose();
    },
    onError: e => toast.error(e.message),
  });
  if (!form) return null;
  const submit = () => {
    if (!form.title.trim()) return setError('Give the step a name');
    save.mutate(form);
  };
  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{form.id ? 'Edit step' : 'Add a step'}</DialogTitle>
        </DialogHeader>
        <VisualElement as="div" visualId="components-onboarding-item-dialog-tsx-div-44-8" className="space-y-3">
          <VisualElement as="div" visualId="components-onboarding-item-dialog-tsx-div-45-10" className="space-y-1">
            <VisualElement as={Label} visualId="components-onboarding-item-dialog-tsx-Label-46-12" htmlFor="ob-title">Step</VisualElement>
            <VisualElement as={Input} type="text" autoComplete="off" aria-label="Step" visualId="components-onboarding-item-dialog-tsx-Input-47-12" id="ob-title" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="e.g. POS login created" />
            {error && <VisualElement as="p" role="alert" visualId="components-onboarding-item-dialog-tsx-p-48-22" className="text-xs text-destructive">{error}</VisualElement>}
          </VisualElement>
          <VisualElement as="div" visualId="components-onboarding-item-dialog-tsx-div-50-10" className="grid grid-cols-2 gap-3">
            <VisualElement as="div" visualId="components-onboarding-item-dialog-tsx-div-51-12" className="space-y-1">
              <VisualElement as={Label} visualId="components-onboarding-item-dialog-tsx-Label-52-14">Section</VisualElement>
              <Select value={form.section} onValueChange={v => setForm({ ...form, section: v })}>
                <SelectTrigger aria-label="Section"><SelectValue /></SelectTrigger>
                <SelectContent>{SECTIONS.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
              </Select>
            </VisualElement>
            <VisualElement as="div" visualId="components-onboarding-item-dialog-tsx-div-58-12" className="space-y-1">
              <VisualElement as={Label} visualId="components-onboarding-item-dialog-tsx-Label-59-14" htmlFor="ob-due">Due (days after start)</VisualElement>
              <VisualElement as={Input} autoComplete="off" aria-label="Due (days after start)" visualId="components-onboarding-item-dialog-tsx-Input-60-14" id="ob-due" type="number" min={0} max={365} value={form.dueDay} onChange={e => setForm({ ...form, dueDay: Math.max(0, Math.min(365, Number(e.target.value) || 0)) })} />
            </VisualElement>
          </VisualElement>
          <VisualElement as="div" visualId="components-onboarding-item-dialog-tsx-div-63-10" className="space-y-1">
            <VisualElement as={Label} visualId="components-onboarding-item-dialog-tsx-Label-64-12" htmlFor="ob-details">Details (optional)</VisualElement>
            <VisualElement as={Textarea} aria-label="Details (optional)" visualId="components-onboarding-item-dialog-tsx-Textarea-65-12" id="ob-details" value={form.details} onChange={e => setForm({ ...form, details: e.target.value })} rows={3} />
          </VisualElement>
        </VisualElement>
        <DialogFooter>
          <VisualElement as={Button} visualId="components-onboarding-item-dialog-tsx-Button-69-10" variant="outline" className="rounded-full" onClick={onClose}>Cancel</VisualElement>
          <VisualElement as={Button} visualId="components-onboarding-item-dialog-tsx-Button-70-10" className="rounded-full" onClick={submit} disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</VisualElement>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
