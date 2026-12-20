import { queryOptions, useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useMemo } from 'react';
import { toast } from 'sonner';
import { getAutomationHealth, getDayBoardData, getMe, getRosterData, getScheduleData } from './roster.functions';
import { readScheduleCache, writeScheduleCache } from './schedule-cache';
import { readIdentityCache } from './identity-cache';
import { getVisualLayout, type VisualScreen } from './visual-layout.functions';
import { addDays, monthEnd, monthStart, Rota } from './rota';
import type { RosterData } from './types';

const cachedIdentity = readIdentityCache();

export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: () => getMe(),
  // The app shell renders from this query, and on a cold backend it has measured 1.5-2.1 s. Seeding it from
  // the last answer lets the nav draw immediately; the real one replaces it a moment later. Permissions are
  // enforced by every server function, so a stale answer can only misdraw a menu.
  ...(cachedIdentity ? { initialData: cachedIdentity.identity, initialDataUpdatedAt: cachedIdentity.savedAt } : {}),
  staleTime: 5 * 60_000,
  refetchOnWindowFocus: false,
});

export const automationHealthQuery = queryOptions({
  queryKey: ['automation-health'],
  queryFn: () => getAutomationHealth(),
});

export const rosterQuery = (from: string, to: string) =>
  queryOptions({
    queryKey: ['roster', from, to],
    queryFn: () => getRosterData({ data: { from, to } }),
    // Nine pages share one month, and this read is 14 database calls (486-1302 ms measured live). Without a
    // stale window, every navigation and every window focus paid for it again. Writes call invalidateQueries,
    // which refetches regardless of this, so a saved change still lands at once.
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

/** A month plus two weeks before it, so runs and rest gaps carry in from the previous month. */
export const monthRange = (ym: string) => ({ from: addDays(monthStart(ym), -14), to: addDays(monthEnd(ym), 7) });
export const monthQuery = (ym: string) => {
  const r = monthRange(ym);
  return rosterQuery(r.from, r.to);
};

export const visualLayoutQuery = (screen: VisualScreen) => queryOptions({
  queryKey: ['visual-layout', screen],
  queryFn: () => getVisualLayout({ data: { screen } }),
  staleTime: 0,
  refetchOnWindowFocus: true,
});
export const dailyVisualLayoutQuery = visualLayoutQuery('day-board');

export const dayBoardQuery = (ym: string) => {
  const r = monthRange(ym);
  return queryOptions({
    queryKey: ['day-board', r.from, r.to],
    queryFn: () => getDayBoardData({ data: { from: r.from, to: r.to } }),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
};

export type SchedulePayload = Awaited<ReturnType<typeof getScheduleData>>;

/**
 * The schedule's whole load in one request. Alone that request has measured 204 ms to 1.3 s - the backend's
 * variance, not our work - so the page does not wait for it: it paints the copy this browser saved last time
 * and lets this replace it.
 */
export const scheduleQuery = (from: string, to: string) =>
  queryOptions({
    queryKey: ['schedule', from, to],
    queryFn: () => getScheduleData({ data: { from, to } }),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

/** Everything the grid draws, assembled from the payload. The four tables it never reads stay empty. */
function toRosterData(p: SchedulePayload): RosterData {
  return {
    staff: p.refs.staff,
    codes: p.refs.codes,
    settings: p.refs.settings,
    holidays: p.refs.holidays,
    holidayEntries: p.refs.holidayEntries,
    entries: p.grid.entries,
    leavePlan: p.grid.leavePlan,
    unpublished: p.side.unpublished,
    leaveRequests: p.side.leaveRequests,
    sick: [],
    lieu: [],
    swaps: [],
    leaveAdjustments: [],
  };
}

/**
 * Null only on the first visit of a month, before this browser has anything saved; every reload after that
 * paints from the saved copy while the fresh one is on its way.
 */
export function useScheduleData(ym: string): {
  data: RosterData | null;
  isUpdating: boolean;
  /** When the payload was fetched, or when the month cache it was restored from was written. */
  updatedAt?: number;
} {
  const r = monthRange(ym);
  const cached = useMemo(() => readScheduleCache<SchedulePayload>(r.from, r.to), [r.from, r.to]);
  const {
    data: payload,
    isFetching,
    dataUpdatedAt,
  } = useQuery({
    ...scheduleQuery(r.from, r.to),
    initialData: cached?.payload,
    initialDataUpdatedAt: cached?.savedAt,
  });
  const data = useMemo(() => (payload ? toRosterData(payload) : null), [payload]);
  useEffect(() => {
    if (payload) writeScheduleCache(r.from, r.to, payload);
  }, [payload, r.from, r.to]);
  return { data, isUpdating: isFetching, updatedAt: dataUpdatedAt };
}

export function useMonthRota(ym: string) {
  const { data } = useSuspenseQuery(monthQuery(ym));
  const rota = useMemo(() => new Rota(data), [data]);
  return { data, rota };
}

export function useDayBoardRota(ym: string) {
  const { data } = useSuspenseQuery(dayBoardQuery(ym));
  const rota = useMemo(() => new Rota(data), [data]);
  return { data, rota };
}

/** Mutation that refreshes roster, portal and swap queries, toasts on error, and hands the
 *  result to an optional `after` hook so callers can warn about side effects. */
export function useRosterMutation<T, R = unknown>(
  fn: (v: T) => Promise<R>,
  success?: string,
  after?: (result: R, vars: T) => void,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (result, vars) => {
      await qc.invalidateQueries({ queryKey: ['roster'] });
      await qc.invalidateQueries({ queryKey: ['day-board'] });
      await qc.invalidateQueries({ queryKey: ['portal'] });
      await qc.invalidateQueries({ queryKey: ['swaps'] });
      await qc.invalidateQueries({ queryKey: ['leave-plan'] });
      await qc.invalidateQueries({ queryKey: ['team-overview'] });
      await qc.invalidateQueries({ queryKey: ['schedule'] });
      if (success) toast.success(success);
      after?.(result, vars);
    },
    onError: (e: Error) => toast.error(e.message),
  });
}
