import { createAutomation } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { Email } from 'zitejs/email';

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Links must point at the app, not at this automation: inside an automation process.env.ZITE_APP_URL
 * is the automation's own id (https://r64lkanjig.zite.so/me), which 404s. The app's URL lives in
 * Roster Settings (key: appUrl) so it can change without a rebuild.
 */
const appUrlOf = (rows: Record<string, any>[]) =>
  String(rows.find(r => r.key === 'appUrl')?.textValue || 'https://emg2lpskct.zite.so').replace(/\/$/, '');

const RUN = 'unbuilt-week';
/** A scheduled job cannot ask for help: if sending breaks, this row is the only place it shows. */
async function logRun(sent: number, failed: number, note: string) {
  try {
    await zite.automationLog.create({
      record: { automation: RUN, ran: new Date().toISOString(), sent, failed, note: note.slice(0, 120) },
    });
  } catch (err) {
    console.error('[automation] run log write failed:', err);
  }
}

const rec = (r: Record<string, unknown>) => r as unknown as Record<string, any>;
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Sunday evening, before the week starts: tell managers about the week that has no rota in it.
 * A gap nobody is told about becomes a Monday morning surprise.
 */
export default createAutomation({
  description: "Sunday 18:00: emails managers if next week's rota has unbuilt days or days without a manager",
  on: { type: 'schedule', frequency: 'weekly', daysOfWeek: ['sun'], times: ['18:00'], timezone: 'Asia/Dubai' },
  run: async ({ step }) => {
    const settings = (await zite.rosterSettings.findAll({ limit: 500 })).records.map(rec);
    const offset = Number(settings.find(r => r.key === 'utcOffset')?.value ?? 4);
    const minManagers = Number(settings.find(r => r.key === 'minManagersPerDay')?.value ?? 1);
    const today = new Date(Date.now() + offset * 3_600_000).toISOString().slice(0, 10);
    const appUrl = appUrlOf(settings);

    // The week that has not started yet: next Monday, however far away this Sunday is.
    const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
    const nextMonday = addDays(today, ((8 - dow) % 7) || 7);
    const days = Array.from({ length: 7 }, (_, i) => addDays(nextMonday, i));

    const rows = (await zite.sql({
      query: `SELECT "entryKey", "shiftCode", "date" FROM "RosterEntries" WHERE "date" >= $1::date AND "date" <= $2::date`,
      params: [days[0], days[6]],
    })).rows as Record<string, unknown>[];

    const staff = (await zite.staff.findAll({ limit: 500 })).records.map(rec).filter(s => s.active !== false);
    const codes = (await zite.shiftCodes.findAll({ limit: 200 })).records.map(rec);
    const byId = new Map(staff.map(s => [String(s.id), s]));
    const byCode = new Map(codes.map(c => [String(c.code), c]));
    const isWorking = (code: string) => {
      const c = byCode.get(code);
      if (!c) return false;
      return c.kind ? c.kind === 'Working' : !!c.isWorkingShift;
    };

    const perDay = new Map<string, { working: number; managers: number }>(
      days.map(d => [d, { working: 0, managers: 0 }]),
    );
    for (const row of rows) {
      const d = String(row.date ?? '').slice(0, 10);
      const cell = perDay.get(d);
      if (!cell) continue;
      const code = String(row.shiftCode ?? '');
      if (!isWorking(code)) continue;
      const person = byId.get(String(row.entryKey ?? '').split('|')[0]);
      if (!person) continue;
      cell.working += 1;
      // A PIC runs the floor too; counting only the Is Manager flag flagged days that were covered.
      if (person.isManager || /PIC/i.test(String(person.role ?? ''))) cell.managers += 1;
    }

    const unbuilt = days.filter(d => (perDay.get(d)?.working ?? 0) === 0);
    const unmanaged = days.filter(d => {
      const c = perDay.get(d);
      return (c?.working ?? 0) > 0 && (c?.managers ?? 0) < minManagers;
    });
    if (unbuilt.length === 0 && unmanaged.length === 0) {
      await logRun(0, 0, 'the week is fully built and managed');
      return { weekOf: nextMonday, skipped: 'the week is fully built and managed' };
    }

    const managers = staff.filter(s => (s.isManager || /PIC/i.test(String(s.role ?? ''))) && String(s.email ?? '').trim());
    if (managers.length === 0) {
      await logRun(0, 0, 'no manager has an email address');
      return { weekOf: nextMonday, skipped: 'no manager has an email address', unbuilt: unbuilt.length, unmanaged: unmanaged.length };
    }

    const label = (d: string) =>
      new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' }).format(
        new Date(`${d}T12:00:00Z`),
      );
    const row = (d: string, what: string) =>
      `<tr>
         <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-size:14px;">${esc(label(d))}</td>
         <td style="padding:8px 0 8px 12px;border-bottom:1px solid #e5e7eb;font-size:13px;">${esc(what)}</td>
       </tr>`;
    const list =
      days
        .filter(d => unbuilt.includes(d) || unmanaged.includes(d))
        .map(d => row(d, unbuilt.includes(d) ? 'Nothing rostered' : `No manager (needs ${minManagers})`))
        .join('');

    const html = `
      <div style="display:none;max-height:0;overflow:hidden;">${unbuilt.length + unmanaged.length} days need attention</div>
      <p style="margin:0 0 6px;font-size:13px;">Week of ${esc(label(nextMonday))}</p>
      <h1 style="margin:0 0 12px;font-size:22px;">${unbuilt.length + unmanaged.length} day${unbuilt.length + unmanaged.length === 1 ? '' : 's'} still need attention</h1>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${list}</table>
      ${appUrl ? `<div style="padding:22px 0 4px;"><a class="button" href="${esc(`${appUrl}/auto-schedule`)}">Build the week</a></div>` : ''}
    `;

    let sent = 0;
    for (const m of managers) {
      try {
        await step.run(`week-${m.id}`, () =>
          Email.send({ to: String(m.email), subject: `Next week: ${unbuilt.length + unmanaged.length} days unbuilt`, html, lang: 'en' }),
        );
        sent += 1;
      } catch (err) {
        console.error(`[unbuilt-week] ${m.name} failed:`, err);
      }
    }
    await logRun(sent, Math.max(0, managers.length - sent), `${unbuilt.length} unbuilt, ${unmanaged.length} unmanaged, week of ${nextMonday}`);
    return { weekOf: nextMonday, unbuilt: unbuilt.length, unmanaged: unmanaged.length, managersEmailed: sent };
  },
});
