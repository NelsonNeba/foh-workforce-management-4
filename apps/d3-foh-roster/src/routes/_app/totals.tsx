import { createFileRoute, redirect } from '@tanstack/react-router';
import { z } from 'zod';

export const Route = createFileRoute('/_app/totals')({
  validateSearch: z.object({ month: z.string().optional() }),
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/analytics', search: { month: search.month, tab: 'totals' } });
  },
});
