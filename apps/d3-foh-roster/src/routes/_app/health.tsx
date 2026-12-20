import { createFileRoute, redirect } from '@tanstack/react-router';
import { z } from 'zod';

export const Route = createFileRoute('/_app/health')({
  validateSearch: z.object({ month: z.string().optional() }),
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/analytics', search: { month: search.month, tab: 'compliance' } });
  },
});
