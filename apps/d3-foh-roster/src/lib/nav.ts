import {
  Activity, CalendarDays, CalendarRange, ClipboardCheck, FileText, Home, HeartPulse, LayoutGrid,
  Plane, Settings, Smartphone, Sparkles, Sun, UserPlus,
} from 'lucide-react';
import type { NavId } from './visual-design';

export type NavItem = { to: string; label: string; icon: typeof LayoutGrid; id?: NavId; view?: string };

/** Grouped by what a manager is doing. Single source of truth: the sidebar (routes/_app.tsx) and the
 *  home page tiles both read these, so a rename here lands in the rail and the directory together. */
export const ADMIN_GROUPS: { label: string; items: NavItem[] }[] = [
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
      // Plane rather than a second CalendarRange: two identical glyphs for Weekly Roster and Leave Plan
      // read as the same destination in a 16px outline set.
      { to: '/leave-plan', label: 'Leave Plan', icon: Plane },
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

export const HOME_ITEM: NavItem = { to: '/', label: 'Home', icon: Home };
export const ALL_ITEMS: NavItem[] = [...ADMIN_GROUPS.flatMap(g => g.items), { to: '/me', label: 'My Shifts', icon: Smartphone }];
export const NAV_ID_BY_PATH: Record<string, NavId> = { '/daily':'day-board','/schedule':'schedule','/weekly':'weekly-roster','/auto-schedule':'auto-schedule','/sick':'absence-log','/leave-plan':'leave-plan','/ph':'ph-ledger','/timesheet':'timesheet','/onboarding':'onboarding','/appraisals':'appraisals','/analytics':'insights','/setup':'setup','/me':'my-shifts' };
export const NAV_PATH_BY_ID = Object.fromEntries(Object.entries(NAV_ID_BY_PATH).map(([p,id])=>[id,p]));
export const ICONS: Record<string, typeof LayoutGrid> = {LayoutGrid,CalendarDays,CalendarRange,Sun,Sparkles,HeartPulse,FileText,UserPlus,ClipboardCheck,Activity,Settings,Smartphone,Plane};
export const DEFAULT_ICONS: Record<NavId,string> = {'day-board':'Sun',schedule:'LayoutGrid','weekly-roster':'CalendarRange','auto-schedule':'Sparkles','absence-log':'HeartPulse','leave-plan':'Plane','ph-ledger':'CalendarDays',timesheet:'FileText',onboarding:'UserPlus',appraisals:'ClipboardCheck',insights:'Activity',setup:'Settings','my-shifts':'Smartphone'};
