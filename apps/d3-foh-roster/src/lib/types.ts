export const VENUE_NAME = 'One Life Kitchen and Café (d3)';
export const VENUE_BANNER = 'ONE LIFE KITCHEN AND CAFÉ (D3)';
export const EXPORT_FILE_PREFIX = 'One_Life_D3_FOH';
export const DEPARTMENTS = ['Floor', 'Coffee', 'Bar'] as const;
export const GROUPS = ['Floor', 'Coffee', 'Bar'] as const;
export const GROUP_FILTERS = ['All', 'Floor', 'Coffee', 'Bar'] as const;
export type GroupFilter = (typeof GROUP_FILTERS)[number];
export const DEPT_GROUP_FILTERS = ['All', 'Floor', 'Coffee', 'Bar'] as const;
export type DeptGroupFilter = (typeof DEPT_GROUP_FILTERS)[number];
export const SICK_STATUSES = ['Justified', 'Unjustified', 'Pending'] as const;
export const EVIDENCE = ['Medical certificate', 'Not provided', 'Awaiting evidence'] as const;
export const LIEU_TYPES = ['PH b/f', 'PH adjustment', 'PH taken'] as const;
export const SWAP_TYPES = ['Open Shift', 'Direct Swap'] as const;
export const SWAP_STATUSES = ['Open', 'Awaiting Manager', 'Approved', 'Declined', 'Cancelled'] as const;
export const LEAVE_TYPES = ['Annual Vacation', 'Unpaid Leave', 'Lieu Day', 'Maternity', 'Parental', 'Bereavement'] as const;
export const LEAVE_STATUSES = ['Pending', 'Approved', 'Declined', 'Cancelled'] as const;
/** What a shift code means to the roster. Every classification reads this, not the code's name. */
export const CODE_KINDS = [
  'Working',
  'Off',
  'Vacation',
  'Sick',
  'Holiday',
  'Maternity',
  'Parental',
  'Bereavement',
  'Absent',
] as const;

/** The two absences that are recorded as a block on the staff record, not day by day. */
export const ABSENCE_KINDS = ['Maternity', 'Parental', 'Bereavement'] as const;
export type CodeKind = (typeof CODE_KINDS)[number];

export const LEAVE_ADJUSTMENT_TYPES = ['Opening balance', 'Correction', 'Carry-over', 'Settlement'] as const;
export const SKILL_OPTIONS = [
  'Specialty Coffee / Barista',
  'Cocktail / Bar',
  'PIC / Keyholder',
  'POS & Cash Handling',
  'First Aid Certified',
  'Food Safety Level 2',
] as const;

export type Staff = {
  id: string;
  name: string;
  role: string;
  department: string;
  filterGroup: string;
  isManager: boolean;
  isPic: boolean;
  weeklyCapDays: number;
  hourlyRate: number | null;
  phoneNotes: string;
  notes: string;
  email: string;
  sortOrder: number;
  patternA: string[];
  patternB: string[];
  active: boolean;
  annualLeaveAllowance: number;
  emergencyContact: string;
  skills: string[];
  certExpiryDate: string;
  hireDate: string;
  /** A blocked absence: who is away, from when to when. Empty kind = no block. */
  absenceKind: string;
  absenceFrom: string;
  absenceTo: string;
  /** Parental leave must be taken within six months of this date. */
  birthDate: string;
  /** The employee's own birthday, for the manager-only team overview. */
  dateOfBirth: string;
  /** Set when someone leaves; turnover cannot be measured without it. */
  leftOn: string;
  /** ISO stamp of the last time this person acknowledged their roster changes. */
  rosterSeen: string;
};

export type ShiftCode = {
  id: string;
  code: string;
  label: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  paidHours: number;
  colorHex: string;
  isWorkingShift: boolean;
  /** Set in Setup; every absence rule reads this instead of the code's name. */
  kind: CodeKind | '';
  sortOrder: number;
};

export type Settings = {
  minRestHours: number;
  maxConsecutiveDays: number;
  minManagersPerDay: number;
  phLieuRate: number;
  phLieuAlert: number;
  /** Hours a public holiday pays when the person did not work it. This venue's codes pay ten. */
  phPaidHours: number;
  /** Whether staff may post a shift to the Open Shift board or ask for a direct swap. Off by default. */
  swapPostingEnabled: boolean;
  /** Venue timezone offset from UTC, hours (Dubai = 4). Drives "today" on the server. */
  utcOffset: number;
  cover: Record<string, { weekday: number; weekend: number }>;
};

export type Entry = {
  staffId: string;
  date: string;
  code: string;
  note: string;
  /** The copy staff are allowed to see. Empty until the range is published. */
  publishedCode?: string;
  publishedAt?: string | null;
};
export type Holiday = { id: string; name: string; date: string };
export type SickEp = {
  id: string;
  staffId: string;
  fromDate: string;
  toDate: string;
  month: string;
  /** One key per episode; a multi-month episode is several rows sharing it. */
  episodeKey: string;
  status: string;
  evidence: string;
  note: string;
  totalDays: number;
  certificates: { url: string; filename: string }[];
};
export type LieuRow = { id: string; staffId: string; date: string; type: string; amount: number; description: string };

export type ShiftSwap = {
  id: string;
  summary: string;
  type: (typeof SWAP_TYPES)[number] | string;
  status: (typeof SWAP_STATUSES)[number] | string;
  requesterId: string;
  requesterDate: string;
  requesterShiftCode: string;
  targetStaffId: string;
  targetDate: string;
  targetShiftCode: string;
  note: string;
};

export type LeaveRequest = {
  id: string;
  summary: string;
  staffId: string;
  fromDate: string;
  toDate: string;
  leaveType: (typeof LEAVE_TYPES)[number] | string;
  totalDays: number;
  status: (typeof LEAVE_STATUSES)[number] | string;
  reason: string;
};

/** One assigned leave month for one person. days = null means assigned, no cap. */
export type AutomationLogEntry = {
  id: string;
  automation: string;
  /** ISO timestamp, so string order is time order. */
  ran: string;
  sent: number;
  failed: number;
  note: string;
};

export type LeavePlanEntry = {
  id: string;
  staffId: string;
  /** "YYYY-MM". */
  month: string;
  days: number | null;
  note: string;
};

export type LeaveAdjustment = {
  id: string;
  description: string;
  staffId: string;
  date: string;
  type: (typeof LEAVE_ADJUSTMENT_TYPES)[number] | string;
  days: number;
  note: string;
};

export type RosterData = {
  staff: Staff[];
  codes: ShiftCode[];
  settings: Settings;
  entries: Entry[];
  holidayEntries: Entry[];
  holidays: Holiday[];
  sick: SickEp[];
  lieu: LieuRow[];
  swaps: ShiftSwap[];
  leaveRequests: LeaveRequest[];
  leaveAdjustments: LeaveAdjustment[];
  leavePlan: LeavePlanEntry[];
  /** Roster-wide: how many cells a manager has changed that staff cannot see yet. */
  unpublished?: { pending: number; oldest: string | null };
};
