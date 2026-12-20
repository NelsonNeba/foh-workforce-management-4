import { createFileRoute, redirect } from '@tanstack/react-router';
import { z } from 'zod';

/** Team Overview is the Overview tab of Insights as of 10 Dec 2026; the route survives for old links. */
export const Route = createFileRoute('/_app/team')({
  validateSearch: z.object({ days: z.coerce.number().optional() }),
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/analytics', search: { days: search.days, tab: 'overview' } });
  },
});
