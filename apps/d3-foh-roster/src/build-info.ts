declare const __BUILD__: string | undefined;

/**
 * The minute this bundle was built, injected by vite.config.ts. It exists so "did my change go
 * live?" has an answer that does not depend on guessing about caches: open the drawer and read it.
 */
export const BUILD = typeof __BUILD__ === 'undefined' ? 'dev' : __BUILD__;
