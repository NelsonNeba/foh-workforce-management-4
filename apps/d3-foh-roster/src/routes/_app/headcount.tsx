import { createFileRoute, redirect } from '@tanstack/react-router';
import { z } from 'zod';
import { GROUP_FILTERS } from '../../lib/types';

export const Route = createFileRoute('/_app/headcount')({
  validateSearch: z.object({ month: z.string().optional(), group: z.enum(GROUP_FILTERS).optional() }),
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/coverage', search: { month: search.month, group: search.group } });
  },
});
