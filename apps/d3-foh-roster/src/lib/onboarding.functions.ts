import { z } from 'zod';
import { signedInFn, ZiteError } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireAdmin } from './data.server';

const first = (v: unknown) => (Array.isArray(v) ? v[0] : v) as string | undefined;

const SECTIONS = ['Paperwork', 'Uniform & Kit', 'Systems Access', 'Training', 'First Week'] as const;

const DEFAULTS: { title: string; section: (typeof SECTIONS)[number]; dueDay: number; details?: string }[] = [
  { title: 'Signed contract and offer letter on file', section: 'Paperwork', dueDay: 0 },
  { title: 'Passport, visa and Emirates ID copies collected', section: 'Paperwork', dueDay: 0 },
  { title: 'Bank details for payroll', section: 'Paperwork', dueDay: 3 },
  { title: 'Emergency contact recorded on staff profile', section: 'Paperwork', dueDay: 1 },
  { title: 'Uniform and apron issued', section: 'Uniform & Kit', dueDay: 0 },
  { title: 'Locker assigned', section: 'Uniform & Kit', dueDay: 0 },
  { title: 'Signed in to the FOH Roster app', section: 'Systems Access', dueDay: 1 },
  { title: 'POS login created', section: 'Systems Access', dueDay: 1 },
  { title: 'Food Safety Level 2 booked or confirmed', section: 'Training', dueDay: 14 },
  { title: 'Fire safety and first aid briefing', section: 'Training', dueDay: 3 },
  { title: 'Menu and allergen walkthrough', section: 'Training', dueDay: 5 },
  { title: 'Machete coffee basics with the head barista', section: 'Training', dueDay: 7 },
  { title: 'Venue tour and team intro', section: 'First Week', dueDay: 0 },
  { title: 'Shadow shifts on floor opening and closing', section: 'First Week', dueDay: 5 },
  { title: 'End-of-week check-in with manager', section: 'First Week', dueDay: 7 },
];

export const getOnboarding = signedInFn({ method: 'GET', description: 'Onboarding checklist and each staff member’s progress' }).handler(
  async ({ context }) => {
    await requireAdmin(context.user);
    const [items, staff, progress] = await Promise.all([
      zite.onboardingItems.findAll({ limit: 500 }),
      zite.staff.findAll({ limit: 1000, fields: ['name', 'role', 'department', 'hireDate', 'active'] as never }),
      zite.onboardingProgress.findAll({ limit: 2000 }),
    ]);
    return {
      items: items.records
        .filter(i => i.active !== false)
        .map(i => ({ id: i.id, title: i.title ?? '', section: i.section ?? 'First Week', order: i.order ?? 0, dueDay: i.dueDay ?? 0, details: i.details ?? '' }))
        .sort((a, b) => SECTIONS.indexOf(a.section as never) - SECTIONS.indexOf(b.section as never) || a.order - b.order || a.dueDay - b.dueDay),
      staff: staff.records
        .filter(s => s.active !== false)
        .map(s => ({ id: s.id, name: s.name ?? 'Unnamed', role: s.role ?? '', department: s.department ?? '', hireDate: s.hireDate ?? null })),
      progress: progress.records.map(p => ({ id: p.id, staffId: first(p.staff), itemId: first(p.item), completedOn: p.completedOn ?? null, completedBy: p.completedBy ?? '' })),
    };
  },
);

export const toggleOnboardingStep = signedInFn({ method: 'POST', description: 'Ticks or unticks one onboarding step for a staff member' })
  .validator(z.object({ staffId: z.string(), itemId: z.string(), done: z.boolean() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const { records } = await zite.onboardingProgress.findAll({ filters: { staff: data.staffId, item: data.itemId }, limit: 10 });
    if (!data.done) {
      await Promise.all(records.map(r => zite.onboardingProgress.delete({ id: r.id })));
      return;
    }
    if (records.length) return;
    await zite.onboardingProgress.create({
      record: { label: 'Done', staff: data.staffId, item: data.itemId, completedOn: new Date().toISOString().slice(0, 10), completedBy: context.user.email },
    });
  });

export const saveOnboardingItem = signedInFn({ method: 'POST', description: 'Adds or edits a step on the onboarding checklist' })
  .validator(z.object({ id: z.string().optional(), title: z.string().trim().min(1), section: z.enum(SECTIONS), dueDay: z.number().int().min(0).max(365), details: z.string().optional() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const record = { title: data.title, section: data.section, dueDay: data.dueDay, details: data.details ?? '', active: true };
    if (data.id) await zite.onboardingItems.update({ id: data.id, record });
    else await zite.onboardingItems.create({ record: { ...record, order: Date.now() % 100000 } });
  });

export const removeOnboardingItem = signedInFn({ method: 'POST', description: 'Removes a step from the onboarding checklist' })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.user);
    const item = await zite.onboardingItems.findOne({ id: data.id });
    if (!item) throw new ZiteError('NOT_FOUND', 'That step no longer exists');
    // Hidden rather than deleted, so past ticks keep their meaning.
    await zite.onboardingItems.update({ id: data.id, record: { active: false } });
  });

export const addDefaultOnboarding = signedInFn({ method: 'POST', description: 'Fills an empty onboarding checklist with a starter set of steps' }).handler(
  async ({ context }) => {
    await requireAdmin(context.user);
    const { records } = await zite.onboardingItems.findAll({ limit: 1 });
    if (records.length) throw new ZiteError('CONFLICT', 'The checklist already has steps');
    await zite.onboardingItems.bulkCreate({ records: DEFAULTS.map((d, i) => ({ ...d, order: i, active: true })) });
  },
);
