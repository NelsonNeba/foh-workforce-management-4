import { createRootRouteWithContext, HeadContent, Outlet, Scripts, useRouterState } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';
import type { ZiteRouterContext } from 'zitejs/start';
import { Toaster } from '@project/components/ui/sonner';
import appCss from '../index.css?url';
import { InstallAppPopover } from '../components/install-app';

// The Onelife mark as the workspace brand kit serves it, so the tab and the home screen match the sign-in page.
const BRAND_LOGO = 'https://images.fillout.com/orgid-954432/flowpublicid-account/widgetid-branding-kit-logo/jWQ1vbxgb5tbuYdmrKCZJ2/logo-icon.png';

export const Route = createRootRouteWithContext<ZiteRouterContext>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      // Match the mobile browser bar to the app's near-black navigation chrome.
      { name: 'theme-color', content: '#000000' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      // The workspace brand-kit mark (Onelife): the same file the sign-in page already serves.
      { rel: 'icon', href: BRAND_LOGO },
      { rel: 'apple-touch-icon', href: BRAND_LOGO },
    ],
  }),
  component: Outlet,
  shellComponent: RootDocument,
});

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
        <script
          // Applies the saved theme before first paint, so a dark-mode manager never sees a white flash.
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('d3-theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark')}}catch(e){}})()`,
          }}
        />
      </head>
      <body>
        <NavigationProgress />
        {children}
        <InstallAppPopover />
        <Toaster />
        <Scripts />
      </body>
    </html>
  );
}

// The bar appears at once and creeps towards the end while the page loads, so opacity and width each get their own timing.
const PHASE_CLASSES = {
  idle: 'scale-x-0 opacity-0 [transition:none]',
  running: 'scale-x-90 opacity-100 [transition:transform_8s_cubic-bezier(0.1,0.7,0.3,1),opacity_150ms]',
  done: 'scale-x-100 opacity-0 [transition:transform_200ms_ease-out,opacity_300ms_ease-out_200ms]',
} as const;

/** A thin bar while a click's next page loads, since the current page stays on screen until it's ready. */
function NavigationProgress() {
  const navigating = useRouterState({ select: state => state.status === 'pending' });
  const [phase, setPhase] = useState<keyof typeof PHASE_CLASSES>('idle');

  useEffect(() => {
    if (navigating) {
      // A click during the last bar's fade starts a new bar from empty, rather than shrinking the full one.
      setPhase(current => (current === 'done' ? 'idle' : current));
      // A quick navigation finishes before the bar would appear, so it never flickers.
      const show = setTimeout(() => setPhase('running'), 150);
      return () => clearTimeout(show);
    }
    setPhase(current => (current === 'running' ? 'done' : 'idle'));
    // Long enough for the done transition: 200 ms to fill, then a 300 ms fade.
    const hide = setTimeout(() => setPhase('idle'), 500);
    return () => clearTimeout(hide);
  }, [navigating]);

  return (
    <div
      aria-hidden
      className={`pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 origin-left bg-primary motion-reduce:[transition:none] ${PHASE_CLASSES[phase]}`}
    />
  );
}
