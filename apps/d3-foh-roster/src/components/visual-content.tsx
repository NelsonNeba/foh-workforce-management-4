import { installCanvasDom } from '../lib/canvas-dom';
import { elementContentCss as css } from '../lib/element-content-css';
import {
  createContext,
  createElement,
  forwardRef,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import ReactMarkdown from 'react-markdown';
import { createPortal } from 'react-dom';
import {
  blockContentSchema,
  identity,
  safeUrl,
  type PageContent,
  type ElementContent,
  type ElementSelection,
  type ElementKind,
  type ContentItem,
} from '../lib/page-content';
import {
  globalSettingsSchema,
  globalSettingsCss,
  DEFAULT_GLOBAL_SETTINGS,
  type GlobalSettings,
} from '../lib/global-settings';
const box = (node: HTMLElement) => {
  const r = node.getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
};
const ORIGINS = new Set(['https://app.zite.com', 'https://dwjepstx8l.zite.so']);
type Editor = {
  registry: import('react').RefObject<
    Map<string, (node: HTMLElement) => ElementSelection>
  >;
  screen: string;
  content: PageContent;
  edit: boolean;
  selected: string;
  select: (
    selection: ElementSelection,
    rect?: { x: number; y: number; width: number; height: number },
  ) => void;
};
const EditorContext = createContext<Editor | null>(null);
type Scope = {
  hash: string;
  blockId: string;
  parents: Omit<ElementSelection, 'parents'>[];
};
const ScopeContext = createContext<Scope>({
  hash: 'root',
  blockId: 'page',
  parents: [],
});
export function VisualScope({
  visualId,
  visualInstance,
  children,
}: {
  visualId: string;
  visualInstance?: unknown;
  children: ReactNode;
}) {
  const parent = useContext(ScopeContext);
  const value = useMemo(
    () => ({
      ...parent,
      hash: identity(parent.hash + visualId + String(visualInstance ?? '')),
      blockId:
        parent.blockId === 'page'
          ? visualId.replace(/[^a-zA-Z0-9_.:-]/g, '-').slice(0, 100)
          : parent.blockId,
    }),
    [parent, visualId, visualInstance],
  );
  return (
    <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>
  );
}
export function VisualContentProvider({
  screen,
  saved,
  savedGlobal = DEFAULT_GLOBAL_SETTINGS,
  children,
}: {
  screen: string;
  saved: PageContent;
  savedGlobal?: GlobalSettings;
  children: ReactNode;
}) {
  const [draft, setDraft] = useState<{
    screen: string;
    content: PageContent;
    edit: boolean;
    selected: string;
    global: GlobalSettings | null;
    selectedIds?: string[];
  } | null>(null);
  const connection = useRef<{ origin: string; session: string } | null>(null);
  const registry = useRef(
    new Map<string, (node: HTMLElement) => ElementSelection>(),
  );
  const [badge, setBadge] = useState<{
    top: number;
    left: number;
    label: string;
  } | null>(null);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        event.source !== window.parent ||
        !ORIGINS.has(event.origin) ||
        window.parent === window
      )
        return;
      const m = event.data;
      if (!m || typeof m !== 'object') return;
      if (
        m.type === 'foh-canvas-hello' &&
        typeof m.session === 'string' &&
        m.session.length < 100
      ) {
        connection.current = { origin: event.origin, session: m.session };
        return;
      }
      const c = connection.current;
      if (c && event.origin===c.origin && m.session===c.session && m.type==='foh-canvas-focus' && typeof m.id==='string') { document.dispatchEvent(new CustomEvent('foh-editor-focus',{detail:m.id})); return; }
      if (
        !c ||
        event.origin !== c.origin ||
        m.session !== c.session ||
        m.type !== 'foh-canvas-draft'
      )
        return;
      if (m.screen !== screen) return;
      const content: PageContent = {};
      if (m.pageContent && typeof m.pageContent === 'object')
        for (const [id, value] of Object.entries(m.pageContent)) {
          if (!/^[a-zA-Z0-9_.:-]{1,100}$/.test(id)) continue;
          const parsed = blockContentSchema.safeParse(value);
          if (parsed.success) content[id] = parsed.data;
        }
      const parsedGlobal = globalSettingsSchema.safeParse(m.globalSettings);
      setDraft({
        screen,
        content,
        edit: m.editMode === true,
        selected: typeof m.selected === 'string' ? m.selected : '',
        selectedIds: Array.isArray(m.selectedIds)?m.selectedIds.filter((id:unknown)=>typeof id==='string'):undefined,
        global: parsedGlobal.success ? parsedGlobal.data : null,
      });
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [screen]);
  const value = useMemo<Editor>(
    () => ({
      registry,
      screen,
      content: draft?.screen === screen ? draft.content : saved,
      edit: (draft?.screen === screen && draft.edit) || false,
      selected: draft?.screen === screen ? draft.selected : '',
      select: (selection, rect) => {
        const c = connection.current;
        if (c)
          window.parent.postMessage(
            {
              type: 'foh-canvas-select',
              session: c.session,
              kind: 'inner',
              screen,
              selection,
              rect,
            },
            c.origin,
          );
      },
    }),
    [screen, saved, draft],
  );
  const latest = useRef({screen,content:value.content,edit:value.edit,selected:value.selected,selectedIds:draft?.selectedIds});
  latest.current={screen,content:value.content,edit:value.edit,selected:value.selected,selectedIds:draft?.selectedIds};
  const bridge = useRef<ReturnType<typeof installCanvasDom>|null>(null);
  useEffect(()=>{
    bridge.current=installCanvasDom({getState:()=>latest.current,registered:registry.current,send:message=>{const conn=connection.current;if(conn)window.parent.postMessage({...message,session:conn.session},conn.origin);}});
    return()=>{bridge.current?.destroy();bridge.current=null;};
  },[screen]);
  useEffect(()=>{bridge.current?.refresh();},[value.content,value.edit,value.selected,draft?.selectedIds]);
  useEffect(() => {
    if (!value.edit || !value.selected) {
      setBadge(null);
      return;
    }
    const node = document.querySelector<HTMLElement>(
      '[data-v-id="' + CSS.escape(value.selected) + '"]',
    );
    if (!node) {
      setBadge(null);
      return;
    }
    const update = () => {
      const rect = node.getBoundingClientRect();
      setBadge({
        top: Math.max(2, rect.top - 22),
        left: Math.max(2, rect.left),
        label:
          node.dataset.vLabel ??
          'Editing: ' + (node.dataset.vKind ?? 'Element'),
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [value.selected, value.edit, screen]);
  const global =
    draft?.screen === screen && draft.global ? draft.global : savedGlobal;
  const styles =
    globalSettingsCss(global) +
    Object.values(value.content)
      .flatMap((block) =>
        Object.entries(block.elements).map(([id, v]) => css(id, v)),
      )
      .join('');
  return (
    <EditorContext.Provider value={value}>
      <style>
        {styles +
          (value.edit
            ? '[data-v-id]:hover{outline:1px dashed #93b4ec;outline-offset:2px;cursor:crosshair}[data-editor-selected]{outline:2px solid #2563eb!important;outline-offset:2px;}[data-editor-locked]{cursor:not-allowed!important;}'
            : '')}
      </style>
      {children}
      {badge &&
        createPortal(
          <div
            data-visual-editor-badge
            style={{
              position: 'fixed',
              top: badge.top,
              left: badge.left,
              zIndex: 2147483647,
              pointerEvents: 'none',
              background: '#2563eb',
              color: '#fff',
              borderRadius: 4,
              padding: '2px 6px',
              font: '600 11px/1.4 sans-serif',
            }}
          >
            {badge.label}
          </div>,
          document.body,
        )}
    </EditorContext.Provider>
  );
}
function textOf(children: ReactNode): string {
  return Array.isArray(children)
    ? children.map(textOf).join('')
    : typeof children === 'string' || typeof children === 'number'
      ? String(children)
      : '';
}
function color(value: string) {
  const match = value.match(/\d+/g);
  return value.startsWith('#')
    ? value
    : match && match.length >= 3
      ? '#' +
        match
          .slice(0, 3)
          .map((v) => Math.min(255, Number(v)).toString(16).padStart(2, '0'))
          .join('')
      : '#111827';
}
const INLINE = new Set([
  'span',
  'label',
  'strong',
  'em',
  'small',
  'b',
  'i',
  'u',
  'time',
  'td',
  'th',
]);
type Props = {
  as: any;
  visualId: string;
  visualInstance?: unknown;
  children?: ReactNode;
  onClick?: (e: any) => void;
  onChange?: (
    e: import('react').ChangeEvent<
      HTMLInputElement & HTMLSelectElement & HTMLTextAreaElement
    >,
  ) => void;
  onBlur?: (e: any) => void;
  onFocus?: (e: any) => void;
  onKeyDown?: (e: any) => void;
  onKeyUp?: (e: any) => void;
  onMouseDown?: (e: any) => void;
  onMouseUp?: (e: any) => void;
  onMouseEnter?: (e: any) => void;
  onMouseLeave?: (e: any) => void;
  onPointerDown?: (e: any) => void;
  onPointerUp?: (e: any) => void;
  onDragStart?: (e: any) => void;
  onDragOver?: (e: any) => void;
  onDrop?: (e: any) => void;
  [key: string]: any;
};
export const VisualElement = forwardRef<any, Props>(function VisualElement(
  { as: Tag, visualId, visualInstance, children, ...props },
  ref,
) {
  const editor = useContext(EditorContext),
    parent = useContext(ScopeContext);
  const hash = identity(parent.hash + visualId + String(visualInstance ?? '')),
    id = visualId + '-' + hash,
    blockId = props['data-foh-element'] || parent.blockId,
    block = editor?.content[blockId],
    override = block?.elements[id] ?? {};
  const tag =
    typeof Tag === 'string'
      ? Tag
      : visualId.includes('Button')
        ? 'button'
        : visualId.includes('Img')
          ? 'img'
          : 'div';
  const kind: ElementKind =
    tag === 'img'
      ? 'image'
      : ['input', 'textarea'].includes(tag)
        ? 'text'
        : tag === 'button' || tag === 'a' || /Button|Trigger/.test(visualId)
          ? 'button'
          : /^h[1-6]$/.test(tag)
            ? 'heading'
            : tag === 'p' ||
                INLINE.has(tag) ||
                (textOf(children).trim() &&
                  !Array.isArray(children) &&
                  typeof children !== 'object')
              ? 'text'
              : /bg-card|rounded.*border|border.*rounded/.test(
                    props.className ?? '',
                  )
                ? 'card'
                : 'section';
  const label =
      kind === 'card' ? 'Card' : kind[0].toUpperCase() + kind.slice(1),
    canAdd = ['div', 'section', 'article', 'ul', 'ol'].includes(tag);
  const selection: Omit<ElementSelection, 'parents'> = {
    screen: editor?.screen ?? '',
    id,
    blockId,
    kind,
    label,
    tag,
    canAdd,
    defaults: {
      text: props.placeholder ?? textOf(children),
      href: typeof props.href === 'string' ? props.href : '',
      src: props.src ?? '',
      alt: props.alt ?? '',
    },
  };
  const scope = useMemo(
    () => ({ hash, blockId, parents: [...parent.parents, selection] }),
    [hash, blockId, parent, kind, tag],
  );
  const getSelection = (node: HTMLElement): ElementSelection => {
    const style = getComputedStyle(node);
    const index = node.parentElement
      ? [...node.parentElement.children].indexOf(node) + 1
      : 1;
    return {
      ...selection,
      label: kind === 'card' ? 'Card ' + index : label,
      defaults: {
        ...selection.defaults,
        text: selection.defaults.text || node.textContent || '',
        fontSize: parseFloat(style.fontSize) || 14,
        fontWeight: style.fontWeight as ElementContent['fontWeight'],
        color: color(style.color),
        background:
          style.backgroundColor === 'rgba(0, 0, 0, 0)'
            ? '#ffffff'
            : color(style.backgroundColor),
        paddingTop: parseFloat(style.paddingTop) || 0,
        paddingBottom: parseFloat(style.paddingBottom) || 0,
        borderRadius: parseFloat(style.borderRadius) || 0,
      },
      parents: parent.parents,
    };
  };
  const getSelectionRef = useRef(getSelection);
  getSelectionRef.current = getSelection;
  useEffect(() => {
    if (!editor) return;
    editor.registry.current.set(id, (node) => getSelectionRef.current(node));
    return () => {
      editor.registry.current.delete(id);
    };
  }, [editor, id]);
  const selected = editor?.edit && editor.selected === id;
  const click = (event: any) => {
    if (editor?.edit) {
      event.preventDefault();
      event.stopPropagation();
      const node = event.currentTarget as HTMLElement;
      const style = getComputedStyle(node);
      const siblingIndex = node.parentElement
        ? [...node.parentElement.children].indexOf(node) + 1
        : 1;
      editor.select(
        {
          ...selection,
          label: kind === 'card' ? 'Card ' + siblingIndex : label,
          defaults: {
            ...selection.defaults,
            text: selection.defaults.text || node.textContent || '',
            fontSize: parseFloat(style.fontSize) || 14,
            fontWeight: style.fontWeight as ElementContent['fontWeight'],
            color: color(style.color),
            background: color(style.backgroundColor),
            paddingTop: parseFloat(style.paddingTop) || 0,
            paddingBottom: parseFloat(style.paddingBottom) || 0,
            borderRadius: parseFloat(style.borderRadius) || 0,
          },
          parents: parent.parents,
        },
        box(node),
      );
      return;
    }
    if (override.href && safeUrl(override.href)) {
      event.preventDefault();
      event.stopPropagation();
      if (override.target === '_blank')
        window.open(override.href, '_blank', 'noopener,noreferrer');
      else window.location.assign(override.href);
      return;
    }
    props.onClick?.(event);
  };
  let body = children;
  if (
    override.text !== undefined &&
    !['input', 'textarea', 'select'].includes(tag) &&
    ['text', 'heading', 'button'].includes(kind)
  ) {
    body =
      kind === 'button' ? (
        override.text
      ) : (
        <ReactMarkdown
          components={{
            p: ({ children }) => <span>{children}</span>,
            h1: ({ children }) => <strong>{children}</strong>,
            h2: ({ children }) => <strong>{children}</strong>,
            h3: ({ children }) => <strong>{children}</strong>,
            ul: ({ children }) => <span>{children}</span>,
            ol: ({ children }) => <span>{children}</span>,
            li: ({ children }) => (
              <span>
                {children}
                <br />
              </span>
            ),
          }}
        >
          {override.text}
        </ReactMarkdown>
      );
  }
  const items = block?.items[id] ?? [];
  if (items.length && canAdd)
    body = (
      <>
        {body}
        {items.map((item) => (
          <AddedItem key={item.id} item={item} listTag={tag} />
        ))}
      </>
    );
  const finalProps = {
    ...props,
    ...(override.text !== undefined && ['input', 'textarea'].includes(tag)
      ? { placeholder: override.text }
      : {}),
    ref,
    'data-v-id': id,
    'data-v-kind': kind,
    'data-v-active': selected ? 'true' : undefined,
    'data-v-label': selected
      ? kind === 'card'
        ? 'Editing: Card'
        : 'Editing: ' + label
      : undefined,
    onClick: click,
    ...(override.src !== undefined && kind === 'image'
      ? {
          src: safeUrl(override.src, true) || props.src,
          alt: override.alt ?? props.alt,
        }
      : {}),
    ...(override.href !== undefined && tag === 'a'
      ? {
          href: safeUrl(override.href),
          target: override.target ?? '_self',
          rel: override.target === '_blank' ? 'noopener noreferrer' : props.rel,
        }
      : {}),
    ...(override.alt !== undefined && kind === 'image'
      ? { alt: override.alt }
      : {}),
  };
  const element = createElement(Tag, finalProps, body);
  return <ScopeContext.Provider value={scope}>{element}</ScopeContext.Provider>;
}) as (props: Props & { ref?: any }) => import('react').ReactNode;
function AddedItem({ item, listTag }: { item: ContentItem; listTag: string }) {
  const base = 'item-' + item.id;
  const common = { visualInstance: item.id };
  if (item.type === 'image')
    return (
      <VisualElement
        as="img"
        visualId={base}
        {...common}
        src="https://placehold.co/600x400?text=Image"
        alt="New image"
        className="max-w-full rounded-lg"
      />
    );
  if (item.type === 'text')
    return (
      <VisualElement as="p" visualId={base} {...common}>
        {item.description}
      </VisualElement>
    );
  if (item.type === 'button')
    return (
      <VisualElement
        as="a"
        visualId={base}
        {...common}
        href="#"
        className="inline-block rounded-lg bg-blue-600 px-4 py-2 text-white"
      >
        {item.button}
      </VisualElement>
    );
  return (
    <VisualElement
      as={listTag === 'ul' || listTag === 'ol' ? 'li' : 'article'}
      visualId={base}
      {...common}
      className="rounded-lg border bg-card p-4"
    >
      <VisualElement
        as="img"
        visualId={base + '-image'}
        src="https://placehold.co/600x400?text=Image"
        alt="Card image"
        className="mb-3 aspect-video w-full rounded-lg object-cover"
      />
      <VisualElement
        as="h3"
        visualId={base + '-title'}
        className="text-lg font-semibold"
      >
        {item.title}
      </VisualElement>
      <VisualElement as="p" visualId={base + '-body'} className="my-2 text-sm">
        {item.description}
      </VisualElement>
      <VisualElement
        as="a"
        visualId={base + '-button'}
        href="#"
        className="inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm text-white"
      >
        {item.button}
      </VisualElement>
    </VisualElement>
  );
}
