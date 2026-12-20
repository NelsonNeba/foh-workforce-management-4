import XLSX from 'xlsx-js-style';
import {
  addDays,
  monthCap,
  monthDays,
  monthLabel,
  personMonth,
  shortDate,
  sortStaff,
  type Rota,
  rosterSegments,
  sectionedDepartments,
} from './rota';
import { DEPARTMENTS, EXPORT_FILE_PREFIX, VENUE_BANNER, VENUE_NAME, type Staff } from './types';
import { monthSummary, timesheetRows } from './timesheet';

type CellStyle = Record<string, unknown>;
type StyledCell = { v: string | number; t?: 's' | 'n'; s?: CellStyle };

const BORDER_THIN = {
  top: { style: 'thin', color: { rgb: '000000' } },
  bottom: { style: 'thin', color: { rgb: '000000' } },
  left: { style: 'thin', color: { rgb: '000000' } },
  right: { style: 'thin', color: { rgb: '000000' } },
};

const BORDER_MED = {
  top: { style: 'medium', color: { rgb: '000000' } },
  bottom: { style: 'medium', color: { rgb: '000000' } },
  left: { style: 'medium', color: { rgb: '000000' } },
  right: { style: 'medium', color: { rgb: '000000' } },
};

const FONT_BASE = { name: 'Arial', sz: 10, color: { rgb: '000000' } };

const FULL_DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function formatSlashDate(iso: string) {
  // YYYY-MM-DD -> MM/DD/YYYY (matches 11/30/2026 in template)
  return `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
}

function formatTimeNoLeadingZero(t: string) {
  if (!t) return '';
  return t.replace(/^0(\d:)/, '$1');
}

function applyRowStyles(ws: XLSX.WorkSheet, rowIdx: number, colCount: number, styleFn: (col: number) => CellStyle) {
  for (let c = 0; c < colCount; c++) {
    const addr = XLSX.utils.encode_cell({ r: rowIdx, c });
    if (!ws[addr]) ws[addr] = { v: '', t: 's' };
    ws[addr].s = styleFn(c);
  }
}

function safeSheetName(name: string, used: Set<string>) {
  const cleaned =
    name
      .replace(/[\\/?*[\]:]/g, '')
      .trim()
      .slice(0, 28) || 'Sheet';
  let candidate = cleaned;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` (${n++})`;
    candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function buildTimesheetSheet(rota: Rota, s: Staff, ym: string) {
  // The rows live in lib/timesheet so a test can assert what the signed sheet says.
  const rows = timesheetRows(rota, s, ym);
  const footerStart = rows.findIndex(r => r[0] === 'Total worked');
  const sigRow = rows.length - 1;
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 6 } },
    // The worked row keeps its two numbers in c5/c6, so only its label cell is merged.
    { s: { r: footerStart, c: 0 }, e: { r: footerStart, c: 4 } },
  ];
  for (let r = footerStart + 1; r < sigRow - 1; r++) merges.push({ s: { r, c: 0 }, e: { r, c: 5 } });
  merges.push({ s: { r: sigRow, c: 0 }, e: { r: sigRow, c: 2 } }, { s: { r: sigRow, c: 3 }, e: { r: sigRow, c: 6 } });
  ws['!merges'] = merges;
  ws['!cols'] = [{ wch: 15 }, { wch: 14 }, { wch: 18 }, { wch: 10 }, { wch: 10 }, { wch: 11 }, { wch: 10 }];
  return ws;
}

export function exportWeeklyRosterExcel(rota: Rota, weekStart: string) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const staff = sortStaff(rota.allStaff.filter(st => st.active || days.some(d => rota.get(st.id, d))));

  // Columns (18 total, A..R):
  // Col 0 (A): Name
  // Cols 1..14 (B..O): 7 days * [START, END]
  // Col 15 (P): Narrow blank spacer column
  // Col 16 (Q): Lieu (days)
  // Col 17 (R): Contact No
  const TOTAL_COLS = 18;
  const rows: (string | number)[][] = [];
  const merges: XLSX.Range[] = [];
  const rowHeights: XLSX.RowInfo[] = [];

  // Row 0: Red Title Banner across A1:O1
  rows.push([VENUE_BANNER]);
  merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: 14 } });
  rowHeights.push({ hpt: 22 });

  // Row 1: White Subtitle Banner across A2:O2
  rows.push([`Week of ${shortDate(weekStart)} – ${shortDate(days[6])}`]);
  merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: 14 } });
  rowHeights.push({ hpt: 20 });

  // Row 2: Blank separator row
  rows.push([]);
  rowHeights.push({ hpt: 10 });

  // Row 3: Dates row (B4:O4 merged per day, amber highlight on public holidays)
  const dateRow: string[] = [''];
  days.forEach((d, i) => {
    dateRow.push(formatSlashDate(d), '');
    const colStart = 1 + i * 2;
    merges.push({ s: { r: 3, c: colStart }, e: { r: 3, c: colStart + 1 } });
  });
  dateRow.push('', '', '');
  rows.push(dateRow);
  rowHeights.push({ hpt: 19 });

  // Row 4: Name + Day Names row (A5 green, B5:O5 green merged per day)
  const dayNameRow: string[] = ['Name'];
  days.forEach((d, i) => {
    const dowIdx = new Date(`${d}T00:00:00Z`).getUTCDay();
    dayNameRow.push(FULL_DAY_NAMES[dowIdx], '');
    const colStart = 1 + i * 2;
    merges.push({ s: { r: 4, c: colStart }, e: { r: 4, c: colStart + 1 } });
  });
  dayNameRow.push('', '', '');
  rows.push(dayNameRow);
  rowHeights.push({ hpt: 20 });

  // Row 5: START / END sub-headers + Lieu (days) & Contact No (grey headers Q6 & R6)
  const subHeaderRow: string[] = [''];
  days.forEach(() => subHeaderRow.push('START', 'END'));
  subHeaderRow.push('', 'Lieu (days)', 'Contact No');
  rows.push(subHeaderRow);
  rowHeights.push({ hpt: 19 });

  const ws: XLSX.WorkSheet = XLSX.utils.aoa_to_sheet(rows);

  // Style Row 0 (Red Banner)
  applyRowStyles(ws, 0, 15, () => ({
    font: { name: 'Arial', sz: 12, bold: true, color: { rgb: '000000' } },
    fill: { fgColor: { rgb: 'C02026' } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: BORDER_MED,
  }));

  // Style Row 1 (Week Subtitle)
  applyRowStyles(ws, 1, 15, () => ({
    font: { name: 'Arial', sz: 11, bold: true, color: { rgb: '000000' } },
    fill: { fgColor: { rgb: 'FFFFFF' } },
    alignment: { horizontal: 'center', vertical: 'center' },
    border: BORDER_MED,
  }));

  // Style Row 3 (Dates Row: A4 white, B4:O4 white or amber if Public Holiday)
  applyRowStyles(ws, 3, 15, c => {
    if (c === 0) {
      return {
        font: { ...FONT_BASE, bold: true },
        fill: { fgColor: { rgb: 'FFFFFF' } },
        border: BORDER_THIN,
      };
    }
    const dayIdx = Math.floor((c - 1) / 2);
    const isPh = rota.isHoliday(days[dayIdx]);
    return {
      font: { ...FONT_BASE, bold: true },
      fill: { fgColor: { rgb: isPh ? 'F4C542' : 'FFFFFF' } },
      alignment: { horizontal: 'left', vertical: 'center' },
      border: BORDER_THIN,
    };
  });

  // Style Row 4 (Name + Day Names in lime green #92D050)
  applyRowStyles(ws, 4, 15, _c => ({
    font: { ...FONT_BASE, bold: true },
    fill: { fgColor: { rgb: '92D050' } },
    alignment: { horizontal: 'left', vertical: 'center' },
    border: BORDER_THIN,
  }));

  // Style Row 5 (START / END + grey Lieu (days) & Contact No headers)
  applyRowStyles(ws, 5, TOTAL_COLS, c => {
    if (c === 15) return {};
    if (c === 16 || c === 17) {
      return {
        font: { ...FONT_BASE, bold: true },
        fill: { fgColor: { rgb: 'D9D9D9' } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: BORDER_MED,
      };
    }
    return {
      font: { ...FONT_BASE, bold: true, sz: 9 },
      fill: { fgColor: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: BORDER_THIN,
    };
  });

  let curRow = 6;

  // Department Sections & Staff Rows — the same bands the roster shows, Floor split into its two
  // halves, so the sheet and the screen cannot disagree about who is on the opening shift.
  const sectioned = sectionedDepartments(staff, rota, days, DEPARTMENTS);
  for (const seg of rosterSegments(staff, rota, days, DEPARTMENTS, undefined, sectioned)) {
    const deptStaff = seg.staff;

    // Section banner across A..O
    XLSX.utils.sheet_add_aoa(ws, [[seg.label.toUpperCase()]], { origin: { r: curRow, c: 0 } });
    merges.push({ s: { r: curRow, c: 0 }, e: { r: curRow, c: 14 } });
    rowHeights.push({ hpt: 19 });
    applyRowStyles(ws, curRow, 15, () => ({
      font: { name: 'Arial', sz: 11, bold: true, color: { rgb: '000000' } },
      fill: { fgColor: { rgb: 'FFFFFF' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: BORDER_MED,
    }));
    curRow++;

    for (const s of deptStaff) {
      const lieu = rota.lieu(s.id);
      const balRounded = Math.round(lieu.balance * 10) / 10;
      const lieuLabel = `${balRounded} ${Math.abs(balRounded) === 1 ? 'day' : 'days'}`;
      const contact = s.phoneNotes.replace(/^Tel:\s*/i, '').trim() || '—';

      const rowVals: (string | number)[] = [s.name];
      const dayKinds: ('work' | 'green' | 'amber' | 'empty')[] = [];

      days.forEach((d, i) => {
        const code = rota.get(s.id, d);
        const c = rota.codes.get(code);
        if (c?.isWorkingShift) {
          rowVals.push(formatTimeNoLeadingZero(c.startTime), formatTimeNoLeadingZero(c.endTime));
          dayKinds.push('work');
        } else if (code) {
          const upper = code.toUpperCase();
          rowVals.push(upper === 'SICK' ? 'Sick' : upper, '');
          const colStart = 1 + i * 2;
          merges.push({ s: { r: curRow, c: colStart }, e: { r: curRow, c: colStart + 1 } });
          dayKinds.push(upper === 'SICK' || upper === 'VACATION' ? 'amber' : 'green');
        } else {
          rowVals.push('', '');
          const colStart = 1 + i * 2;
          merges.push({ s: { r: curRow, c: colStart }, e: { r: curRow, c: colStart + 1 } });
          dayKinds.push('empty');
        }
      });

      rowVals.push('', lieuLabel, contact);
      XLSX.utils.sheet_add_aoa(ws, [rowVals], { origin: { r: curRow, c: 0 } });
      rowHeights.push({ hpt: 18 });

      applyRowStyles(ws, curRow, TOTAL_COLS, c => {
        if (c === 15) return {};
        if (c === 0) {
          return {
            font: { ...FONT_BASE, bold: true },
            fill: { fgColor: { rgb: 'FFFFFF' } },
            alignment: { horizontal: 'left', vertical: 'center' },
            border: BORDER_THIN,
          };
        }
        if (c === 16) {
          const isNeg = balRounded < 0;
          return {
            font: { ...FONT_BASE, color: { rgb: isNeg ? '9C0006' : '000000' } },
            fill: { fgColor: { rgb: isNeg ? 'FFC7CE' : 'FFFFFF' } },
            alignment: { horizontal: 'center', vertical: 'center' },
            border: BORDER_THIN,
          };
        }
        if (c === 17) {
          return {
            font: { ...FONT_BASE },
            fill: { fgColor: { rgb: 'FFFFFF' } },
            alignment: { horizontal: 'center', vertical: 'center' },
            border: BORDER_THIN,
          };
        }
        const dayIdx = Math.floor((c - 1) / 2);
        const kind = dayKinds[dayIdx];
        if (kind === 'green') {
          return {
            font: { ...FONT_BASE, bold: true },
            fill: { fgColor: { rgb: '92D050' } },
            alignment: { horizontal: 'center', vertical: 'center' },
            border: BORDER_THIN,
          };
        }
        if (kind === 'amber') {
          return {
            font: { ...FONT_BASE, bold: true },
            fill: { fgColor: { rgb: 'F4B000' } },
            alignment: { horizontal: 'center', vertical: 'center' },
            border: BORDER_THIN,
          };
        }
        return {
          font: { ...FONT_BASE, bold: true },
          fill: { fgColor: { rgb: 'FFFFFF' } },
          alignment: { horizontal: 'center', vertical: 'center' },
          border: BORDER_THIN,
        };
      });

      curRow++;
    }
  }

  // Blank separator row before bottom summary block
  XLSX.utils.sheet_add_aoa(ws, [[]], { origin: { r: curRow, c: 0 } });
  rowHeights.push({ hpt: 12 });
  curRow++;

  // Bottom Summary Block: On duty, Managers on duty, Off / leave
  const stats = days.map(d => rota.day(d));
  const summaryDefs: {
    label: string;
    getVal: (d: string, st: (typeof stats)[number]) => number;
    isAlert?: (val: number) => boolean;
  }[] = [
    { label: 'On duty', getVal: (_, st) => st.onDuty },
    {
      label: 'Managers on duty',
      getVal: (_, st) => st.managers,
      isAlert: val => val < rota.settings.minManagersPerDay,
    },
    {
      label: 'Off / leave',
      getVal: d => staff.filter(s => !rota.works(s.id, d)).length,
    },
  ];

  for (const def of summaryDefs) {
    const rowVals: (string | number)[] = [def.label];
    const dayVals: number[] = [];
    days.forEach((d, i) => {
      const val = def.getVal(d, stats[i]);
      dayVals.push(val);
      rowVals.push(val, '');
      const colStart = 1 + i * 2;
      merges.push({ s: { r: curRow, c: colStart }, e: { r: curRow, c: colStart + 1 } });
    });
    XLSX.utils.sheet_add_aoa(ws, [rowVals], { origin: { r: curRow, c: 0 } });
    rowHeights.push({ hpt: 19 });

    applyRowStyles(ws, curRow, 15, c => {
      if (c === 0) {
        return {
          font: { ...FONT_BASE, bold: true },
          fill: { fgColor: { rgb: 'FFFFFF' } },
          alignment: { horizontal: 'left', vertical: 'center' },
          border: BORDER_MED,
        };
      }
      const dayIdx = Math.floor((c - 1) / 2);
      const val = dayVals[dayIdx];
      const alert = def.isAlert?.(val) ?? false;
      return {
        font: { ...FONT_BASE, sz: 11, bold: true, color: { rgb: alert ? '9C0006' : '000000' } },
        fill: { fgColor: { rgb: alert ? 'FCE4D6' : 'FFFFFF' } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: BORDER_MED,
      };
    });

    curRow++;
  }

  ws['!merges'] = merges;
  ws['!rows'] = rowHeights;
  ws['!cols'] = [
    { wch: 15 }, // A: Name
    ...Array.from({ length: 14 }, () => ({ wch: 7.5 })), // B..O: START / END
    { wch: 2.5 }, // P: Spacer
    { wch: 12 }, // Q: Lieu (days)
    { wch: 16 }, // R: Contact No
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Week ${weekStart}`);

  // Second sheet: Shift Codes legend
  const codeRows: StyledCell[][] = [
    ['Code', 'Label', 'Start Time', 'End Time', 'Break (mins)', 'Paid Hours', 'Working Shift'].map(v => ({
      v,
      t: 's',
      s: {
        font: { ...FONT_BASE, bold: true },
        fill: { fgColor: { rgb: 'D9D9D9' } },
        alignment: { horizontal: 'center', vertical: 'center' },
        border: BORDER_THIN,
      },
    })),
    ...rota.data.codes.map(c =>
      [
        c.code,
        c.label,
        c.startTime || '—',
        c.endTime || '—',
        c.breakMinutes,
        c.paidHours,
        c.isWorkingShift ? 'Yes' : 'No',
      ].map((v, idx) => ({
        v,
        t: (typeof v === 'number' ? 'n' : 's') as 'n' | 's',
        s: {
          font: { ...FONT_BASE },
          alignment: { horizontal: idx <= 1 ? 'left' : 'center', vertical: 'center' },
          border: BORDER_THIN,
        },
      })),
    ),
  ];
  const wsCodes = XLSX.utils.aoa_to_sheet(codeRows);
  wsCodes['!cols'] = [{ wch: 16 }, { wch: 16 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, wsCodes, 'Shift Codes');

  XLSX.writeFile(wb, `${EXPORT_FILE_PREFIX}_Weekly_Roster_${weekStart}.xlsx`);
}

export function exportMonthlyTotalsExcel(rota: Rota, ym: string) {
  const days = monthDays(ym);
  const staff = sortStaff(rota.allStaff.filter(st => st.active || days.some(d => rota.get(st.id, d))));
  const computed = staff.map(s => ({ s, m: personMonth(rota, s, days), lieu: rota.lieu(s.id) }));

  const rows: (string | number)[][] = [];
  const merges: XLSX.Range[] = [];

  rows.push([`${VENUE_NAME} Monthly Totals & Fatigue (${monthLabel(ym)})`]);
  merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: 18 } });
  rows.push([]);

  rows.push([
    'Department',
    'Name',
    'Role',
    'Worked Days',
    'Monthly Cap',
    'Off',
    'Vacation',
    'Leave',
    'Sick',
    'Absent',
    'PH',
    'Paid Hrs',
    'PH Lieu Bal.',
    'Avg Rest (h)',
    '7d Short Rests',
    'Shift-Flip %',
    'Max 14d Hrs',
    'Weekend %',
    'Close / 05:00',
  ]);

  for (const dep of DEPARTMENTS) {
    const depRows = computed.filter(x => x.s.department === dep);
    if (!depRows.length) continue;

    for (const { s, m, lieu } of depRows) {
      const cap = monthCap(days, rota.holidaySet, s.weeklyCapDays);
      rows.push([
        dep,
        s.name,
        s.role,
        m.days,
        cap,
        m.off,
        m.vacation,
        m.leave,
        m.sick,
        m.absent,
        m.ph,
        Number(m.paidHours.toFixed(1)),
        Number(lieu.balance.toFixed(1)),
        m.avgRest === null ? '—' : Number(m.avgRest.toFixed(1)),
        m.max7Short,
        Math.round(m.volatility * 100),
        Number(m.max14Hours.toFixed(1)),
        Math.round(m.weekendShare * 100),
        `${m.closing} / ${m.early}`,
      ]);
    }

    const sum = (fn: (x: (typeof depRows)[number]) => number) => depRows.reduce((a, x) => a + fn(x), 0);
    rows.push([
      `${dep.toUpperCase()} TOTAL`,
      '',
      '',
      sum(x => x.m.days),
      sum(x => monthCap(days, rota.holidaySet, x.s.weeklyCapDays)),
      sum(x => x.m.off),
      sum(x => x.m.vacation),
      sum(x => x.m.sick),
      sum(x => x.m.absent),
      sum(x => x.m.ph),
      Number(sum(x => x.m.paidHours).toFixed(1)),
      Number(sum(x => x.lieu.balance).toFixed(1)),
      '',
      '',
      '',
      '',
      '',
      '',
    ]);
  }

  rows.push([]);
  rows.push([
    'GRAND TOTAL',
    '',
    '',
    computed.reduce((a, x) => a + x.m.days, 0),
    computed.reduce((a, x) => a + monthCap(days, rota.holidaySet, x.s.weeklyCapDays), 0),
    computed.reduce((a, x) => a + x.m.off, 0),
    computed.reduce((a, x) => a + x.m.vacation, 0),
    computed.reduce((a, x) => a + x.m.sick, 0),
    computed.reduce((a, x) => a + x.m.absent, 0),
    computed.reduce((a, x) => a + x.m.ph, 0),
    Number(computed.reduce((a, x) => a + x.m.paidHours, 0).toFixed(1)),
    Number(computed.reduce((a, x) => a + x.lieu.balance, 0).toFixed(1)),
    '',
    '',
    '',
    '',
    '',
    '',
  ]);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!merges'] = merges;
  ws['!cols'] = [
    { wch: 16 },
    { wch: 20 },
    { wch: 18 },
    { wch: 12 },
    { wch: 12 },
    { wch: 8 },
    { wch: 10 },
    { wch: 8 },
    { wch: 8 },
    { wch: 9 },
    { wch: 11 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 11 },
    { wch: 13 },
    { wch: 11 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Totals ${ym}`);
  XLSX.writeFile(wb, `${EXPORT_FILE_PREFIX}_Monthly_Totals_${ym}.xlsx`);
}

export function exportIndividualTimesheetExcel(rota: Rota, s: Staff, ym: string) {
  const wb = XLSX.utils.book_new();
  const ws = buildTimesheetSheet(rota, s, ym);
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName(s.name, new Set()));
  const safeFile = s.name.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_|_$/g, '') || 'Staff';
  XLSX.writeFile(wb, `${EXPORT_FILE_PREFIX}_Timesheet_${safeFile}_${ym}.xlsx`);
}

export function exportBatchTimesheetsExcel(rota: Rota, ym: string) {
  const days = monthDays(ym);
  const staff = sortStaff(rota.allStaff.filter(st => st.active || days.some(d => rota.get(st.id, d))));
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  // Summary index tab first for payroll convenience
  const summaryRows: (string | number)[][] = [
    [`${VENUE_NAME} Payroll & Timesheet Summary (${monthLabel(ym)})`],
    [],
    [
      'Department',
      'Name',
      'Role',
      'Days Worked',
      'Monthly Cap',
      'Diff vs Cap',
      'Worked Hrs',
      'PH Hrs',
      'Total Paid',
      'PH Lieu',
    ],
  ];
  for (const s of staff) {
    const sum = monthSummary(rota, s, days);
    const lieu = rota.lieu(s.id);
    summaryRows.push([
      s.department,
      s.name,
      s.role,
      sum.worked,
      sum.cap,
      sum.worked - sum.cap,
      Number(sum.workedHours.toFixed(1)),
      Number(sum.ph.phPaidHours.toFixed(1)),
      Number(sum.paidHours.toFixed(1)),
      Number(lieu.balance.toFixed(1)),
    ]);
  }
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 9 } }];
  wsSummary['!cols'] = [
    { wch: 16 },
    { wch: 20 },
    { wch: 18 },
    { wch: 12 },
    { wch: 12 },
    { wch: 11 },
    { wch: 11 },
    { wch: 9 },
    { wch: 11 },
    { wch: 11 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, safeSheetName('Payroll Summary', usedNames));

  // Individual sheet per staff member
  for (const s of staff) {
    const ws = buildTimesheetSheet(rota, s, ym);
    XLSX.utils.book_append_sheet(wb, ws, safeSheetName(s.name, usedNames));
  }

  XLSX.writeFile(wb, `${EXPORT_FILE_PREFIX}_All_Timesheets_${ym}.xlsx`);
}
