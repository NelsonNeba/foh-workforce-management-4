import { useEffect, useRef, useState } from 'react';
import { ACCENTS, NAV_IDS, canReorder, editableElements, elementSelector, saveSchema, type VisualLayout, type VisualScreen } from './visual-design';

const BUILDER_ORIGINS = new Set(['https://app.zite.com', 'https://dwjepstx8l.zite.so']);
type Connection = { origin: string; session: string };
type CanvasDraft = { screen: VisualScreen; layout: VisualLayout; editMode: boolean; selected: string };

/** Receives temporary design drafts only from the builder parent. Never writes records. */
export function useVisualCanvas(screen: VisualScreen, enabled: boolean) {
  const [connected, setConnected] = useState(false);
  const [pageDraft, setPageDraft] = useState<CanvasDraft | null>(null);
  const [navDraft, setNavDraft] = useState<CanvasDraft | null>(null);
  const [active, setActive] = useState<CanvasDraft | null>(null);
  const connection = useRef<Connection | null>(null);
  const screenRef = useRef(screen);
  screenRef.current = screen;

  useEffect(() => {
    if (!enabled || window.parent === window) return;
    const send = (message: object) => {
      const current = connection.current;
      if (current) window.parent.postMessage({ ...message, session: current.session }, current.origin);
    };
    const receive = (event: MessageEvent) => {
      if (event.source !== window.parent || !BUILDER_ORIGINS.has(event.origin)) return;
      const message = event.data;
      if (!message || typeof message !== 'object') return;
      if (message.type === 'foh-canvas-hello' && typeof message.session === 'string' && message.session.length < 100) {
        connection.current = { origin: event.origin, session: message.session };
        setConnected(true);
        send({ type: 'foh-canvas-ready', screen: screenRef.current });
        return;
      }
      if (!connection.current || message.session !== connection.current.session || event.origin !== connection.current.origin) return;
      if (message.type !== 'foh-canvas-draft' || typeof message.editMode !== 'boolean') return;
      const parsed = saveSchema.safeParse({ screen: message.screen, layout: message.layout });
      if (!parsed.success) return;
      const { screen: draftScreen, layout } = parsed.data;
      const allowed = draftScreen === 'navigation' ? [...NAV_IDS] : editableElements(draftScreen);
      const draft: CanvasDraft = { screen: draftScreen, layout, editMode: message.editMode, selected: allowed.includes(message.selected) ? message.selected : '' };
      if (draftScreen === 'navigation') setNavDraft(draft);
      else setPageDraft(draft);
      setActive(draft);
      send({ type: 'foh-canvas-applied', screen: draftScreen });
    };
    window.addEventListener('message', receive);
    return () => {
      window.removeEventListener('message', receive);
      connection.current = null;
    };
  }, [enabled]);

  useEffect(() => {
    const current = connection.current;
    if (current) window.parent.postMessage({ type: 'foh-canvas-ready', session: current.session, screen }, current.origin);
  }, [screen]);

  useEffect(() => {
    if (!connected || !active?.editMode) return;
    const sendSelection = (kind: 'navigation' | 'element', id: string, rect?: { x: number; y: number; width: number; height: number }) => {
      const current = connection.current;
      if (current) window.parent.postMessage({ type: 'foh-canvas-select', session: current.session, kind, id, screen, rect }, current.origin);
    };
    let hovered: HTMLElement | null = null;
    const resolve = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return null;
      const nav = target.closest<HTMLElement>('[data-foh-nav-id]');
      if (nav) return { element: nav, kind: 'navigation' as const, id: nav.dataset.fohNavId! };
      const choices = [
        ['h1', 'page-title'], ['button:not([role=tab])', 'buttons'], ['[role=tablist]', 'tabs'],
        ['[data-foh-element]', ''], ['.bg-card', 'cards'], ['table', 'tables'], ['[role=tabpanel]', 'panel'],
      ];
      for (const [selector, fallback] of choices) {
        const element = target.closest<HTMLElement>(selector);
        const id = element?.dataset.fohElement || fallback;
        if (element && element.closest('#foh-page') && editableElements(screen).includes(id)) return { element, kind: 'element' as const, id };
      }
      return null;
    };
    const hover = (event: MouseEvent) => {
      const match = resolve(event.target);
      if (hovered !== match?.element) {
        hovered?.removeAttribute('data-foh-canvas-hover');
        hovered = match?.element ?? null;
        hovered?.setAttribute('data-foh-canvas-hover', '');
      }
    };
    const select = (event: MouseEvent) => {
      if(event.target instanceof Element && event.target.closest('[data-v-id]')) return;
      const match = resolve(event.target);
      // Allow opening the navigation drawer and switching tabs so hidden sections remain reachable.
      const control = event.target instanceof Element ? event.target.closest('button') : null;
      if (control?.matches('[aria-label="Open navigation menu"],[aria-label="More navigation"],[role=tab]')) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (match) { const r = match.element.getBoundingClientRect(); sendSelection(match.kind, match.id, { x: r.x, y: r.y, width: r.width, height: r.height }); }
    };
    const blockSubmit = (event: Event) => { event.preventDefault(); event.stopImmediatePropagation(); };
    document.addEventListener('mousemove', hover, true);
    document.addEventListener('click', select, true);
    document.addEventListener('submit', blockSubmit, true);
    return () => {
      hovered?.removeAttribute('data-foh-canvas-hover');
      document.removeEventListener('mousemove', hover, true);
      document.removeEventListener('click', select, true);
      document.removeEventListener('submit', blockSubmit, true);
    };
  }, [connected, active?.editMode, screen]);

  const page = pageDraft?.screen === screen ? { ...pageDraft.layout, configured: true, settings: { ...pageDraft.layout.settings, primary: ACCENTS[pageDraft.layout.settings.accent] } } : undefined;
  const navigation = navDraft ? { ...navDraft.layout, configured: true } : undefined;
  const orderCss = page && canReorder(screen) ? page.blocks.map((id, index) => elementSelector(id) + '{order:' + index + '!important;}').join('') : '';
  const selectionSelector = active?.screen === 'navigation' && (NAV_IDS as readonly string[]).includes(active.selected)
    ? '[data-foh-nav-id="' + active.selected + '"]'
    : active?.screen === screen && editableElements(screen).includes(active.selected) ? elementSelector(active.selected) : '';
  const selectionCss = connected && active?.editMode ? '[data-foh-canvas-hover]{outline:2px dashed #2563eb!important;outline-offset:2px;cursor:crosshair!important;}' + (selectionSelector ? selectionSelector + '{outline:2px solid #2563eb!important;outline-offset:2px;}' : '') : '';
  return { page, navigation, connected, css: orderCss + selectionCss };
}
