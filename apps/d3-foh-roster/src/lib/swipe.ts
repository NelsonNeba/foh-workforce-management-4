/**
 * A horizontal flick on the date bar. Returns -1 for a swipe right (previous), 1 for a swipe left
 * (next) and 0 when the gesture is not clearly horizontal — a vertical drag belongs to the page, and
 * a slow drag is the manager reading, not navigating.
 */
export const SWIPE_MIN_PX = 48;
export const SWIPE_MAX_MS = 600;

export function swipeDirection(dx: number, dy: number, ms: number): -1 | 0 | 1 {
  if (ms > SWIPE_MAX_MS) return 0;
  if (Math.abs(dx) < SWIPE_MIN_PX) return 0;
  if (Math.abs(dx) <= Math.abs(dy) * 2) return 0;
  return dx > 0 ? -1 : 1;
}
