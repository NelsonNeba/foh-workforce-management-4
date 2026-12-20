import { createFileRoute, redirect } from '@tanstack/react-router';
import { z } from 'zod';
import { DEPT_GROUP_FILTERS } from '../../lib/types';

/** Coverage is the fourth tab of Insights as of 10 Dec 2026; the route survives for old links. */
export const Route = createFileRoute('/_app/coverage')({
  validateSearch: z.object({
    month: z.string().optional(),
    date: z.string().optional(),
    filter: z.enum(DEPT_GROUP_FILTERS).optional(),
    group: z.enum(DEPT_GROUP_FILTERS).optional(),
  }),
  beforeLoad: ({ search }) => {
    throw redirect({
      to: '/analytics',
      search: { month: search.month, date: search.date, filter: search.filter ?? search.group, tab: 'coverage' },
    });
  },
});
