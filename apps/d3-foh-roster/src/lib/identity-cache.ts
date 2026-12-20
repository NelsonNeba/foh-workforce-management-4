/**
 * The signed-in identity, kept in the browser so the app shell can render before the network answers.
 *
 * `getMe` sits in front of every page: it is read by the layout, and on a cold backend it has measured 1.5-2.1 s.
 * With this, a reload draws the nav from the last answer and the fresh one replaces it - the same trade the
 * schedule makes for its month. Permissions are still enforced by every server function, so a stale answer can
 * only misdraw a menu, never open a door.
 */
const KEY = 'd3-identity:v1';

export type CachedIdentity = {
  isAdmin: boolean;
  staffId: string | null;
  staffName: string | null;
  email: string;
  utcOffset: number;
};

export function readIdentityCache(): { identity: CachedIdentity; savedAt: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { identity: CachedIdentity; savedAt: number };
    if (!parsed?.identity || typeof parsed.savedAt !== 'number' || !parsed.identity.email) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeIdentityCache(identity: CachedIdentity) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ identity, savedAt: Date.now() }));
  } catch {
    /* private mode: the shell just waits for the network as it did before */
  }
}

/** Signing out must not leave the next person on this browser wearing the last one's nav. */
export function clearIdentityCache() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}
