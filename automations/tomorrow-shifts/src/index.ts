import { createAutomation } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { Email } from 'zitejs/email';

/** Every value below came out of the database, but a name is still user input. */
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

const RUN = 'tomorrow-shifts';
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


const record = (r: Record<string, unknown>) => r as unknown as Record<string, any>;

/**
 * The day before, once: each person gets their own shift, managers get the whole floor.
 *
 * Reads the roster directly — a scheduled automation has no user and cannot call a server
 * function, so the queries that back the Schedule page are repeated here (and only these).
 */
export default createAutomation({
  description: "Emails tomorrow's shift to everyone working it, and the full day to managers",
  on: { type: 'schedule', frequency: 'daily', times: ['18:00'], timezone: 'Asia/Dubai' },
  run: async ({ step }) => {
    const settings = (await zite.rosterSettings.findAll({ limit: 500 })).records.map(record);
    const offset = Number(settings.find(r => r.key === 'utcOffset')?.value ?? 4);
    const appUrl = appUrlOf(settings);
    const venueNow = new Date(Date.now() + offset * 3_600_000);
    const day = new Date(venueNow.getTime() + 86_400_000).toISOString().slice(0, 10);

    const rows = (await zite.sql({
      query: `SELECT "entryKey", "shiftCode" FROM "RosterEntries" WHERE to_char("date", 'YYYY-MM-DD') = $1`,
      params: [day],
    })).rows as Record<string, unknown>[];
    if (rows.length === 0) {
      // Returning silently here is how a gap reached the floor unnoticed: say it out loud instead.
      const people = (await zite.staff.findAll({ limit: 500 })).records.map(record).filter(s => s.active !== false);
      const supervisors = people.filter(s => (s.isManager || /PIC/i.test(String(s.role ?? ''))) && String(s.email ?? '').trim());
      let alerted = 0;
      for (const m of supervisors) {
        try {
          await step.run(`norota-${m.id}`, () =>
            Email.send({
              to: String(m.email),
              subject: `No rota for tomorrow (${day})`,
              html: `<p style="margin:0 0 12px;font-size:15px;">Nobody is rostered for ${esc(day)}.</p><p style="margin:0 0 20px;font-size:13px;">Build it before the floor opens.</p>${appUrl ? `<a class="button" href="${esc(`${appUrl}/auto-schedule`)}">Build the week</a>` : ''}`,
              lang: 'en',
            }),
          );
          alerted += 1;
        } catch (err) {
          console.error('[tomorrow-shifts] no-rota alert failed:', err);
        }
      }
      await logRun(alerted, supervisors.length - alerted, `no rota for ${day}`);
      return { day, skipped: 'the rota has no cells for this day', alerted };
    }

    const staff = (await zite.staff.findAll({ limit: 500 })).records.map(record);
    const codes = (await zite.shiftCodes.findAll({ limit: 200 })).records.map(record);
    const byId = new Map(staff.map(s => [String(s.id), s]));
    const byCode = new Map(codes.map(c => [String(c.code), c]));
    const isWorking = (code: string) => {
      const c = byCode.get(code);
      if (!c) return false;
      return c.kind ? c.kind === 'Working' : !!c.isWorkingShift;
    };

    const dayLabel = new Intl.DateTimeFormat('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'Asia/Dubai',
    }).format(new Date(`${day}T12:00:00Z`));

    const cells = rows
      .map(r => {
        const id = String(r.entryKey ?? '').split('|')[0];
        const person = byId.get(id);
        const code = String(r.shiftCode ?? '');
        return person ? { person, code, shift: byCode.get(code) } : null;
      })
      .filter((c): c is { person: Record<string, any>; code: string; shift: Record<string, any> | undefined } => !!c);

    const working = cells.filter(c => isWorking(c.code));
    const managers = staff.filter(s => s.isManager && String(s.email ?? '').trim());
    let emailed = 0;
    let skippedNoEmail = 0;
    let failed = 0;

    for (const c of working) {
      const to = String(c.person.email ?? '').trim();
      if (!to) {
        skippedNoEmail += 1;
        continue;
      }
      const shift = c.shift;
      const times = shift ? `${esc(shift.startTime)} – ${esc(shift.endTime)}` : 'times not set on the shift code';
      const html = `
        <div style="display:none;max-height:0;overflow:hidden;">Tomorrow: ${esc(c.code)}</div>
        <p style="margin:0 0 6px;font-size:13px;">${esc(dayLabel)}</p>
        <h1 style="margin:0 0 6px;font-size:24px;">${esc(c.code)}</h1>
        <p style="margin:0 0 4px;font-size:15px;">${times}</p>
        <p style="margin:0 0 8px;font-size:14px;">${esc(shift?.label ?? '')}</p>
        <p style="margin:0 0 20px;font-size:13px;">Provisional: check the app before you travel in case the floor changed.</p>
        ${appUrl ? `<a class="button" href="${esc(`${appUrl}/me`)}">Open my shifts</a>` : ''}
      `;
      try {
        await step.run(`shift-${c.person.id}`, () =>
          Email.send({ to, subject: `Tomorrow: ${c.code}`, html, lang: 'en' }),
        );
        emailed += 1;
      } catch (err) {
        console.error(`[tomorrow-shifts] ${c.person.name} failed:`, err);
        failed += 1;
      }
    }

    if (managers.length > 0) {
      const list = working
        .slice()
        .sort((a, b) => String(a.shift?.startTime ?? '').localeCompare(String(b.shift?.startTime ?? '')))
        .map(
          c => `<tr>
            <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-size:14px;">${esc(c.person.name)}</td>
            <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-size:14px;">${esc(c.code)}</td>
            <td align="right" style="padding:8px 0 8px 12px;border-bottom:1px solid #e5e7eb;font-size:14px;white-space:nowrap;">${esc(c.shift?.startTime ?? '')}–${esc(c.shift?.endTime ?? '')}</td>
          </tr>`,
        )
        .join('');
      const html = `
        <div style="display:none;max-height:0;overflow:hidden;">${working.length} on tomorrow</div>
        <p style="margin:0 0 6px;font-size:13px;">${esc(dayLabel)}</p>
        <h1 style="margin:0 0 12px;font-size:22px;">${working.length} on the floor tomorrow</h1>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${list}</table>
        ${appUrl ? `<div style="padding:20px 0 4px;"><a class="button" href="${esc(`${appUrl}/schedule`)}">Open the schedule</a></div>` : ''}
      `;
      for (const m of managers) {
        try {
          await step.run(`manager-${m.id}`, () =>
            Email.send({ to: Array.isArray(m.email) ? m.email : String(m.email), subject: `Tomorrow: ${working.length} on the floor`, html, lang: 'en' }),
          );
        } catch (err) {
          console.error(`[tomorrow-shifts] manager ${m.name} failed:`, err);
          failed += 1;
        }
      }
    }

    await logRun(emailed, failed, `${working.length} on the floor for ${day}, ${managers.length} supervisor(s)`);
    return { day, onFloor: working.length, emailed, managersEmailed: managers.length, skippedNoEmail, failed };
  },
});
