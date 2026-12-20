import { createFileRoute, Link, Outlet, redirect, useNavigate, useRouterState } from '@tanstack/react-router';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  Activity,
  CalendarDays,
  CalendarRange,
  ChevronDown,
  ClipboardCheck,
  FileText,
  Home,
  HeartPulse,
  LayoutGrid,
  LogOut,
  Lock,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Smartphone,
  Sparkles,
  Sun,
  UserPlus,
} from 'lucide-react';
import { loginHref } from 'zitejs/start';
import { BUILD } from '../build-info';
import { logout } from 'zitejs/auth';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@project/components/ui/sheet';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@project/components/ui/alert-dialog';
import { cn } from '@project/components/lib/utils';
import { meQuery, visualLayoutQuery } from '../lib/queries';
import type { VisualScreen } from '../lib/visual-layout.functions';
import { DEFAULT_NAV, elementCss as makeElementCss, type NavId, type NavConfig } from '../lib/visual-design';
import { useVisualCanvas } from '../lib/use-visual-canvas';
import { VisualContentProvider } from '../components/visual-content';
import { getGlobalSettings,getPageContent } from '../lib/page-content.functions';
import { DEFAULT_GLOBAL_SETTINGS,type GlobalSettings } from '../lib/global-settings';
import type { PageContent } from '../lib/page-content';
const EMPTY_CONTENT:PageContent={};
import { clearIdentityCache, writeIdentityCache } from '../lib/identity-cache';
import { setVenueOffset } from '../lib/rota';
import { VENUE_NAME } from '../lib/types';

export const Route = createFileRoute('/_app')({
  ssr: 'data-only',
  beforeLoad: async ({ context, location }) => {
    if (!context.user) throw redirect({ href: loginHref(location.href), reloadDocument: true });
    // No identity read here at all. It used to block this route, and prefetching it only helped a client that
    // hydrates with an empty cache, so it cost the document itself 1.5 s on a cold backend and bought nothing.
    // The layout reads it, seeded from the browser's last answer; the admin gate lives there too.
    return { user: context.user };
  },
  component: Layout,
});

type NavItem = { to: string; label: string; icon: typeof LayoutGrid; id?: NavId; view?: string };

/** Grouped by what a manager is doing, and each label matches the page's own title. */
const ADMIN_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: 'Scheduling',
    items: [
      { to: '/daily', label: 'Day Board', icon: Sun },
      { to: '/schedule', label: 'Schedule', icon: LayoutGrid },
      { to: '/weekly', label: 'Weekly Roster', icon: CalendarRange },
      { to: '/auto-schedule', label: 'Auto-schedule', icon: Sparkles },
    ],
  },
  {
    label: 'Leave & Time',
    items: [
      { to: '/sick', label: 'Absence Log', icon: HeartPulse },
      { to: '/leave-plan', label: 'Leave Plan', icon: CalendarRange },
      { to: '/ph', label: 'PH & Lieu', icon: CalendarDays },
      { to: '/timesheet', label: 'Timesheet', icon: FileText },
    ],
  },
  {
    label: 'Admin',
    items: [
      { to: '/onboarding', label: 'Onboarding', icon: UserPlus },
      { to: '/appraisals', label: 'Appraisals', icon: ClipboardCheck },
      { to: '/analytics', label: 'Insights', icon: Activity },
      { to: '/setup', label: 'Setup', icon: Settings },
    ],
  },
];

const HOME_ITEM: NavItem = { to: '/', label: 'Home', icon: Home };
const ALL_ITEMS: NavItem[] = [...ADMIN_GROUPS.flatMap(g => g.items), { to: '/me', label: 'My Shifts', icon: Smartphone }];
const NAV_ID_BY_PATH: Record<string, NavId> = { '/daily':'day-board','/schedule':'schedule','/weekly':'weekly-roster','/auto-schedule':'auto-schedule','/sick':'absence-log','/leave-plan':'leave-plan','/ph':'ph-ledger','/timesheet':'timesheet','/onboarding':'onboarding','/appraisals':'appraisals','/analytics':'insights','/setup':'setup','/me':'my-shifts' };
const NAV_PATH_BY_ID = Object.fromEntries(Object.entries(NAV_ID_BY_PATH).map(([p,id])=>[id,p]));
const ICONS: Record<string, typeof LayoutGrid> = {LayoutGrid,CalendarDays,CalendarRange,Sun,Sparkles,HeartPulse,FileText,UserPlus,ClipboardCheck,Activity,Settings,Smartphone};
const DEFAULT_ICONS: Record<NavId,string> = {'day-board':'Sun',schedule:'LayoutGrid','weekly-roster':'CalendarRange','auto-schedule':'Sparkles','absence-log':'HeartPulse','leave-plan':'CalendarRange','ph-ledger':'CalendarDays',timesheet:'FileText',onboarding:'UserPlus',appraisals:'ClipboardCheck',insights:'Activity',setup:'Settings','my-shifts':'Smartphone'};

/** Tracks the browser's online state so the shell can say when the roster on screen may be stale. */
function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

/** Light/dark, persisted per device. __root applies it before first paint so there is no flash. */
function useTheme() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
  }, []);
  const toggle = () => {
    const next = !document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('d3-theme', next ? 'dark' : 'light');
    } catch {
      /* private mode: the toggle still works for this page */
    }
    setDark(next);
  };
  return { dark, toggle };
}

/** Sidebar width. The rail is the default at every width (the user's call, 20 Dec 2026): the 68px rail
 *  leaves the schedule grid and the content the room, and hover/focus peek shows the labels without
 *  pinning anything. Explicit choices ('open' / 'collapsed') persist per device like the theme and win,
 *  so pinning it open keeps it open. */
/** Collapsed rail width: wide enough for the avatar and a truncated email under it (68px showed neither). */
const RAIL_WIDTH = 72;
function useCollapsed() {
  const [pref, setPref] = useState<'open' | 'collapsed' | null>(() => {
    try {
      const v = window.localStorage.getItem('d3-sidebar');
      return v === 'open' || v === 'collapsed' ? v : null;
    } catch {
      return null;
    }
  });
  const collapsed = pref ? pref === 'collapsed' : true;
  const toggle = () => {
    const next = collapsed ? 'open' : 'collapsed';
    try {
      localStorage.setItem('d3-sidebar', next);
    } catch {
      /* private mode */
    }
    setPref(next);
  };
  return { collapsed, toggle };
}

function SignOutButton({ className, iconOnly = false }: { className?: string; iconOnly?: boolean }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <button type="button" className={className} title={iconOnly ? 'Sign out' : undefined} aria-label={iconOnly ? 'Sign out' : undefined}>
          <LogOut className="h-3.5 w-3.5 shrink-0" />
          <span className={iconOnly ? 'sr-only' : undefined}>Sign out</span>
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent className="rounded-lg">
        <AlertDialogHeader>
          <AlertDialogTitle>Sign out of the roster?</AlertDialogTitle>
          <AlertDialogDescription>You will need to sign in again to see the schedule.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-11 rounded-full sm:h-9">Stay signed in</AlertDialogCancel>
          <AlertDialogAction
            className="h-11 rounded-full sm:h-9"
            onClick={() => {
              clearIdentityCache();
              void logout();
            }}
          >
            Sign out
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Layout() {
  const { data: me } = useSuspenseQuery(meQuery);
  // The server reads utcOffset from Roster Settings; the browser needs the same value or the two
  // disagree about "today" around midnight.
  useEffect(() => setVenueOffset(me.utcOffset), [me.utcOffset]);
  // Remember who this browser is, so the next reload draws the nav before the network answers.
  useEffect(() => writeIdentityCache(me), [me]);
  const path = useRouterState({ select: s => s.location.pathname });
  const visualScreen: VisualScreen = path.startsWith('/daily') ? 'day-board' : path.startsWith('/weekly') ? 'weekly-roster' : path.startsWith('/sick') ? 'absence-log' : path.startsWith('/leave-plan') ? 'leave-plan' : path.startsWith('/ph') ? 'ph-ledger' : path.startsWith('/timesheet') ? 'timesheet' : path.startsWith('/onboarding') ? 'onboarding' : path.startsWith('/appraisals') ? 'appraisals' : path.startsWith('/analytics') ? 'insights' : path.startsWith('/setup') ? 'setup' : path.startsWith('/auto-schedule') ? 'auto-schedule' : path.startsWith('/schedule') ? 'schedule' : 'my-shifts';
  const visualPrefs = useQuery({ ...visualLayoutQuery(visualScreen), enabled: me.isAdmin });
  const navPrefs = useQuery({ ...visualLayoutQuery('navigation'), enabled: me.isAdmin });
  const globalPrefs=useQuery({queryKey:['global-settings'],queryFn:()=>getGlobalSettings(),staleTime:30000});
  const pageContent=useQuery({queryKey:['page-content',visualScreen],queryFn:()=>getPageContent({data:{screen:visualScreen}}),staleTime:30000});
  const canvas = useVisualCanvas(visualScreen, typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('visualBuilderCanvas') === '1');
  const effectiveVisual = canvas.page ?? visualPrefs.data;
  const effectiveNav = canvas.navigation ?? navPrefs.data;
  const navConfig: NavConfig = effectiveNav?.navigation ?? DEFAULT_NAV;
  const navTitle = (id: NavId, fallback: string) => navConfig.labels[id] || fallback;
  const navOrder = (id: NavId) => navConfig.order.indexOf(id) < 0 ? 99 : navConfig.order.indexOf(id);
  const elementCss = makeElementCss(effectiveVisual) + canvas.css;
  const navCss = (effectiveNav?.configured ? '[data-foh-nav]{background-color:'+(navConfig.background??'transparent')+'}[data-foh-nav] a{border-radius:'+(navConfig.style==='plain'?'4px':'999px')+';min-height:'+(navConfig.density==='compact'?'32px':'40px')+';'+(navConfig.color?'color:'+navConfig.color+'!important;':'')+'}[data-foh-nav] a[aria-current=page]{box-shadow:inset 0 0 0 1px currentColor;}' : '');
  const meView = useRouterState({ select: s => String((s.location.search as Record<string, unknown>)?.view ?? 'month') });
  // The schedule opens locked; say so in the chrome rather than only beside the date bar.
  const reviewParam = useRouterState({ select: s => String((s.location.search as Record<string, unknown>)?.review ?? '') });
  const rosterLocked = path.startsWith('/schedule') && reviewParam !== 'false';
  const navigate = useNavigate();
  // The admin redirect lives here now, not in beforeLoad, so it costs nothing until the answer is in.
  useEffect(() => {
    if (!me.isAdmin && path !== '/' && !path.startsWith('/me')) void navigate({ to: '/me' });
  }, [me.isAdmin, path, navigate]);
  const { dark, toggle: toggleTheme } = useTheme();
  const online = useOnline();
  const { collapsed, toggle: toggleCollapsed } = useCollapsed();
  const [mobileOpen, setMobileOpen] = useState(false);
  // Hover / focus peek: with the sidebar collapsed to its 68px rail, hovering or focusing it opens an
  // overlay at the full nav width (--nav-width, default 208px) over the page, without reflowing it.
  // Pinning it open is the toggle. Touch pointers do not trigger the peek.
  const [peek, setPeek] = useState(false);
  const showFull = !collapsed || peek;
  // The Admin group folds (Onboarding, Appraisals, Insights, Setup) and opens itself while one of its
  // routes is current. In the rail every icon stays visible.
  const [adminOpen, setAdminOpen] = useState(false);
  const adminActive = ADMIN_GROUPS.some(g => g.label === 'Admin' && g.items.some(item => path.startsWith(item.to)));

  useEffect(() => {
    setMobileOpen(false);
    setPeek(false);
  }, [path]);
  useEffect(() => {
    if (adminActive) setAdminOpen(true);
  }, [adminActive]);


  const configuredItems = ALL_ITEMS.map(item => { const id=NAV_ID_BY_PATH[item.to];return {...item,id,label:navTitle(id,item.label),icon:ICONS[navConfig.icons?.[id]??DEFAULT_ICONS[id]]??item.icon}; });
  const currentItem = path === '/' ? HOME_ITEM : configuredItems.find(item => path.startsWith(item.to));
  const CurrentIcon = currentItem?.icon ?? LayoutGrid;
  const mobileQuickTabs: (NavItem & {view?: 'month'|'requests'|'records'|'reviews'})[] = me.isAdmin
    ? navConfig.quick.filter(id=>!navConfig.hidden.includes(id)).flatMap(id=>{const item=configuredItems.find(x=>x.id===id);return item?[{...item,view:undefined}]:[];})
    : [
       {to:'/me',label:'My Shifts',icon:Smartphone,view:'month'},
       {to:'/me',label:'Requests',icon:CalendarDays,view:'requests'},
       {to:'/me',label:'Records',icon:HeartPulse,view:'records'},
       {to:'/me',label:'Reviews',icon:ClipboardCheck,view:'reviews'},
      ];

  // includeSelfService: the desktop sidebar moves My Shifts into its footer, so it is left out of the
  // grouped list there; the phone drawer still lists it under Self-Service. Home is not a nav row any
  // more - the brand link at the top goes to / and the page headers carry the breadcrumb.
  const renderNavLinks = (isCollapsed: boolean, onSelect?: () => void, includeSelfService = true) => {
    const groups = me.isAdmin
      ? effectiveNav?.configured
        ? [{label:'Navigation',items:configuredItems.filter(item=>!navConfig.hidden.includes(item.id)).sort((a,b)=>navOrder(a.id)-navOrder(b.id))}]
        : [...ADMIN_GROUPS,...(includeSelfService?[{label:'Self-Service',items:[ALL_ITEMS[ALL_ITEMS.length-1]]}]:[])]
      : [{label:'Self-Service',items:mobileQuickTabs}];
    return <div className="flex flex-col" style={{ gap: 'var(--nav-group-gap, 12px)' }}>{groups.map(group => {
      // Admin folds only when its heading is visible; the rail shows every icon.
      const foldable = !isCollapsed && group.label === 'Admin';
      const open = !foldable || adminActive || adminOpen;
      return <div key={group.label||'home'}>
        {!isCollapsed && group.label && (foldable ? (
          <button type="button" onClick={() => setAdminOpen(o => !o)} aria-expanded={open}
            className="flex w-full items-center justify-between rounded-md px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/60 transition-colors hover:text-white/80">
            <span>{group.label}</span>
            <ChevronDown className={cn('h-3 w-3 transition-transform', !open && '-rotate-90')} />
          </button>
        ) : (
          <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/60">{group.label}</div>
        ))}
        {open && <div className="space-y-0.5">{group.items.map(item=>{
          const active=(item.to==='/'?path==='/':path.startsWith(item.to))&&(!item.view||meView===item.view);
          const Icon=item.icon;
          return <Link key={item.to+item.label} to={item.to} search={(item.view?{view:item.view}:{}) as never} onClick={onSelect}
            aria-current={active?'page':undefined} data-foh-nav-id={item.id} title={isCollapsed?item.label:undefined}
            className={cn('group relative flex min-h-[44px] items-center rounded-lg text-sm transition-colors lg:min-h-[var(--nav-row-height,36px)]',isCollapsed?'justify-center px-0':'gap-2.5 px-2.5',active?'bg-white font-semibold text-secondary shadow-sm':'font-medium text-white/80 hover:bg-white/10 hover:text-white')}>
            <Icon className={cn('h-4 w-4 shrink-0',active?'text-accent':'text-white/60 group-hover:text-white')} style={{color:navConfig.color}}/>
            {isCollapsed?<span className="sr-only">{item.label}</span>:<span className="truncate">{item.label}</span>}
          </Link>;
        })}</div>}
      </div>;
    })}</div>;
  };

  const brandMark = (
    <img src="https://images.fillout.com/orgid-954432/flowpublicid-account/widgetid-branding-kit-logo/jWQ1vbxgb5tbuYdmrKCZJ2/logo-icon.png" alt="One Life" className="h-9 w-9 shrink-0 rounded-lg bg-white object-contain p-1" />
  );
  // Short lockup: the venue's full name ("One Life Kitchen and Café (d3)") truncated in the panel at
  // 15px serif, so the sidebar carries the two-line brand instead - the full name stays on the sign-in
  // screen, the document title and the phone header subtitle.
  const brandText = (
    <div className="min-w-0 leading-tight">
      <div className="truncate font-display text-[15px] text-white">One Life</div>
      <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/55">D3 FOH Roster</div>
    </div>
  );
  const userBlock = (
    <div className="flex items-center gap-2.5">
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold uppercase text-primary-foreground">
        {(me.email?.[0] ?? 'U').toUpperCase()}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-white">{me.email}</div>
        <div className="text-xs text-white/55">{me.isAdmin ? 'Manager' : 'FOH Staff'}</div>
      </div>
    </div>
  );
  // Desktop sidebar footer. Expanded: the identity row (avatar, email, role) then one row of labelled
  // text buttons - My Shifts (managers), Dark/Light, Sign out. Collapsed rail: avatar, first name, and
  // the same three actions as icon buttons stacked. The phone drawer keeps the full-width buttons.
  const iconBtn = 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors';
  const footerBtn = 'flex h-7 shrink-0 items-center gap-0.5 rounded-md px-1 text-[11px] leading-none text-white/70 transition-colors hover:bg-white/10 hover:text-white';
  const myShiftsActive = path.startsWith('/me');
  const shortName = (me.email ?? 'U').split('@')[0];
  const footerIcons = (
    <>
      {me.isAdmin && (
        <Link to="/me" title="My Shifts" aria-label="My Shifts" aria-current={myShiftsActive ? 'page' : undefined}
          className={cn(iconBtn, myShiftsActive ? 'bg-white text-secondary' : 'text-white/75 hover:bg-white/10 hover:text-white')}>
          <Smartphone className="h-4 w-4" />
        </Link>
      )}
      <button type="button" onClick={toggleTheme} title={dark ? 'Switch to light theme' : 'Switch to dark theme'} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
        className={cn(iconBtn, 'text-white/75 hover:bg-white/10 hover:text-white')}>
        {dark ? <Sun className="h-4 w-4 shrink-0" /> : <Moon className="h-4 w-4 shrink-0" />}
      </button>
      <SignOutButton iconOnly className={cn(iconBtn, 'text-white/75 hover:bg-white/10 hover:text-white')} />
    </>
  );
  // Expanded footer buttons: the same three actions with visible labels - icon-only buttons told a new
  // manager nothing, and at 208px three 28px-tall text buttons fit on one row (they wrap if not).
  const footerButtons = (
    <>
      {me.isAdmin && (
        <Link to="/me" title="My Shifts" aria-current={myShiftsActive ? 'page' : undefined}
          className={cn(footerBtn, myShiftsActive && 'bg-white text-secondary hover:bg-white hover:text-secondary')}>
          <Smartphone className="h-3 w-3 shrink-0" />My Shifts
        </Link>
      )}
      <button type="button" onClick={toggleTheme} title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
        aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} className={footerBtn}>
        {dark ? <Sun className="h-3 w-3 shrink-0" /> : <Moon className="h-3 w-3 shrink-0" />}
        {dark ? 'Light' : 'Dark'}
      </button>
      <SignOutButton className={footerBtn} />
    </>
  );

  return (
    <div className="foh-design flex min-h-screen flex-col bg-background lg:flex-row">
      <style>{navCss+elementCss}</style>

      {/* Phone & tablet header (< lg): compact white bar, hamburger opens the drawer. */}
      <header className="sticky top-0 z-40 border-b border-border bg-card/95 pt-[env(safe-area-inset-top)] shadow-[0_1px_2px_rgb(0_0_0/0.04)] backdrop-blur supports-[backdrop-filter]:bg-card/85 print:hidden lg:hidden" style={{backgroundColor:navConfig.background,color:navConfig.color}}>
        <div className="flex h-14 items-center gap-2 px-2 sm:px-4">
          <button type="button" onClick={() => setMobileOpen(true)} aria-label="Open navigation menu"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-foreground hover:bg-muted active:bg-muted">
            <Menu className="h-5 w-5" />
          </button>
          <Link to="/" className="flex min-w-0 flex-1 items-center gap-2.5">
            <img src="https://images.fillout.com/orgid-954432/flowpublicid-account/widgetid-branding-kit-logo/jWQ1vbxgb5tbuYdmrKCZJ2/logo-icon.png" alt="One Life" className="h-8 w-8 shrink-0 rounded-md border border-border bg-white object-contain p-0.5" />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-[15px] font-semibold text-foreground">{currentItem?.label ?? (path === '/' ? 'Home' : 'FOH Roster')}</div>
              <div className="truncate text-[11px] text-muted-foreground">One Life · D3 FOH</div>
            </div>
            {rosterLocked && <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Roster locked" />}
          </Link>
          <div id="foh-header-slot" className="flex shrink-0 items-center gap-1" />
          <button type="button" onClick={toggleTheme} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
            {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
          </button>
        </div>
      </header>

      {/* Phone drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" style={{backgroundColor:navConfig.background,color:navConfig.color}}
          className="flex w-[86vw] max-w-[300px] flex-col border-r-0 bg-secondary p-0 text-white">
          <SheetHeader className="border-b border-white/10 px-4 py-4 text-left">
            <SheetTitle className="flex items-center gap-3 text-white">{brandMark}{brandText}</SheetTitle>
          </SheetHeader>
          <nav data-foh-nav className="no-scrollbar flex-1 overflow-y-auto px-3 py-4">
            {renderNavLinks(false, () => setMobileOpen(false))}
          </nav>
          <div className="space-y-3 border-t border-white/10 px-4 py-4 pb-safe">
            {userBlock}
            <SignOutButton className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-white/10 px-3.5 text-sm font-semibold text-white hover:bg-white/15" />
            <div className="text-[10px] uppercase tracking-widest text-white/45">Build {BUILD}</div>
          </div>
        </SheetContent>
      </Sheet>

      {/* Desktop sidebar (>= lg). Collapsed = the 68px rail; hover or focus peeks it open as an overlay
          at the nav width without reflowing the page. The toggle pins it open or back to the rail. */}
      <aside
        style={{ backgroundColor: navConfig.background, color: navConfig.color, width: collapsed ? RAIL_WIDTH : 'var(--nav-width, 196px)' }}
        className="hidden shrink-0 transition-[width] duration-200 print:hidden lg:sticky lg:top-0 lg:flex lg:h-screen"
        onPointerEnter={e => { if (collapsed && e.pointerType !== 'touch') setPeek(true); }}
        onPointerLeave={() => setPeek(false)}
        onFocusCapture={() => { if (collapsed) setPeek(true); }}
        onBlurCapture={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPeek(false); }}
      >
        <div
          className={cn(
            'flex h-full flex-col bg-secondary text-white transition-[width] duration-200',
            collapsed ? 'absolute inset-y-0 left-0 z-50' : 'w-full',
            collapsed && peek && 'shadow-2xl ring-1 ring-black/20',
          )}
          style={{ width: collapsed ? (peek ? 'var(--nav-width, 196px)' : RAIL_WIDTH) : '100%', backgroundColor: navConfig.background, color: navConfig.color }}
        >
          <div className={cn('flex items-center border-b border-white/10 py-3', showFull ? 'justify-between px-3' : 'flex-col gap-1.5 px-2')}>
            <Link to="/" className="flex items-center gap-3 overflow-hidden" title={VENUE_NAME}>
              {brandMark}{showFull && brandText}
            </Link>
            <button type="button" onClick={toggleCollapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white/60 hover:bg-white/10 hover:text-white">
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
          </div>
          <nav data-foh-nav className="no-scrollbar flex-1 overflow-y-auto px-2 py-3">{renderNavLinks(!showFull, undefined, false)}</nav>
          <div className={cn('border-t border-white/10 py-2', showFull ? 'px-2' : 'px-1.5')}>
            {showFull ? (
              <div className="space-y-1">
                {/* Expanded: the identity gets its own row so the email prints in full (the icon row
                    squeezed it to a few characters when they shared one line). */}
                <div className="flex min-w-0 items-center gap-2 px-0.5" title={`${me.email} · ${me.isAdmin ? 'Manager' : 'FOH Staff'}`}>
                  <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold uppercase text-primary-foreground">
                    {(me.email?.[0] ?? 'U').toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="truncate text-xs font-medium text-white">{me.email}</div>
                    <div className="text-[10px] leading-tight text-white/55">{me.isAdmin ? 'Manager' : 'FOH Staff'}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-0.5">{footerButtons}</div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-0.5">
                <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary text-[11px] font-semibold uppercase text-primary-foreground">
                  {(me.email?.[0] ?? 'U').toUpperCase()}
                </div>
                <div className="w-full truncate text-center text-[10px] leading-tight text-white/70" title={`${me.email} · ${me.isAdmin ? 'Manager' : 'FOH Staff'}`}>
                  {shortName}
                </div>
                {footerIcons}
              </div>
            )}
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <main id="foh-page" className="w-full min-w-0 flex-1 px-4 pb-8 pt-5 sm:px-6 md:pt-6 lg:px-8 lg:pt-8 print:p-0" style={{ maxWidth: effectiveVisual?.settings.width === 'compact' ? '56rem' : effectiveVisual?.settings.width === 'standard' ? '80rem' : undefined, marginInline: effectiveVisual?.settings.width !== 'wide' ? 'auto' : undefined } as React.CSSProperties}>
          {!online && (
            <div role="status" aria-live="polite" className="mb-4 rounded-lg border border-warning-border bg-warning-subtle px-3 py-2.5 text-sm text-warning print:hidden">
              You're offline - showing the last loaded roster.
            </div>
          )}
          <VisualContentProvider screen={visualScreen} saved={pageContent.data??EMPTY_CONTENT} savedGlobal={globalPrefs.data??DEFAULT_GLOBAL_SETTINGS}><Outlet /></VisualContentProvider>
        </main>
        {/* Space for the phone tab bar so the page end is never hidden under it. */}
        <div className="h-[calc(3.75rem+env(safe-area-inset-bottom))] lg:hidden print:hidden" aria-hidden />
      </div>

      {/* Phone bottom tab bar (< lg) */}
      <nav data-foh-nav aria-label="Quick navigation"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur print:hidden lg:hidden" style={{backgroundColor:navConfig.background,color:navConfig.color}}>
        <div className="flex h-[3.75rem] items-stretch justify-around px-1">
          {mobileQuickTabs.slice(0, 4).map(tab => {
            const active = path.startsWith(tab.to) && (!tab.view || meView === tab.view);
            const Icon = tab.icon;
            return (
              <Link key={tab.label} to={tab.to} search={(tab.view ? { view: tab.view } : {}) as never}
                aria-current={active ? 'page' : undefined} data-foh-nav-id={NAV_ID_BY_PATH[tab.to]}
                className={cn('relative flex min-w-0 flex-1 basis-0 flex-col items-center justify-center gap-1 px-1 text-[11px] leading-none transition-colors', active ? 'font-semibold text-foreground' : 'font-medium text-muted-foreground hover:text-foreground')}>
                {active && <span className="absolute inset-x-5 top-0 h-0.5 rounded-full bg-primary" />}
                <Icon className={cn('h-5 w-5', active && 'text-accent')} />
                <span className="max-w-full truncate">{tab.label}</span>
              </Link>
            );
          })}
          <button type="button" onClick={() => setMobileOpen(true)} aria-label="More navigation"
            className="flex min-w-0 flex-1 basis-0 flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium leading-none text-muted-foreground hover:text-foreground">
            <Menu className="h-5 w-5" />
            <span>More</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
