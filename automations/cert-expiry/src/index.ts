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

const RUN = 'cert-expiry';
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

/**
 * Monday morning, weekly: who is about to be un-certified. Weekly rather than daily — the same
 * 30-day list every morning trains people to ignore it.
 */
export default createAutomation({
  description: 'Monday 08:00: emails managers the certificates that have expired or expire within 30 days',
  on: { type: 'schedule', frequency: 'weekly', daysOfWeek: ['mon'], times: ['08:00'], timezone: 'Asia/Dubai' },
  run: async ({ step }) => {
    const settings = (await zite.rosterSettings.findAll({ limit: 500 })).records.map(rec);
    const offset = Number(settings.find(r => r.key === 'utcOffset')?.value ?? 4);
    const today = new Date(Date.now() + offset * 3_600_000).toISOString().slice(0, 10);
    const appUrl = appUrlOf(settings);

    const staff = (await zite.staff.findAll({ limit: 500 })).records.map(rec).filter(s => s.active !== false);
    const daysTo = (iso: string) =>
      Math.round((new Date(`${iso}T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) / 86_400_000);

    const due = staff
      .map(s => ({ s, expiry: String(s.certExpiryDate ?? '').slice(0, 10) }))
      .filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x.expiry))
      .map(x => ({ ...x, days: daysTo(x.expiry) }))
      .filter(x => x.days <= 30)
      .sort((a, b) => a.days - b.days);

    if (due.length === 0) {
      await logRun(0, 0, 'no certificate expires within 30 days');
      return { today, skipped: 'no certificate expires within 30 days' };
    }

    const managers = staff.filter(s => s.isManager && String(s.email ?? '').trim());
    if (managers.length === 0) {
      await logRun(0, 0, 'no manager has an email address');
      return { today, skipped: 'no manager has an email address', due: due.length };
    }

    const rows = due
      .map(
        x => `<tr>
          <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-size:14px;">${esc(x.s.name)}</td>
          <td style="padding:8px 0 8px 12px;border-bottom:1px solid #e5e7eb;font-size:13px;">${esc(x.s.department)}</td>
          <td align="right" style="padding:8px 0 8px 12px;border-bottom:1px solid #e5e7eb;font-size:13px;white-space:nowrap;">${esc(x.expiry)}</td>
          <td align="right" style="padding:8px 0 8px 12px;border-bottom:1px solid #e5e7eb;font-size:13px;white-space:nowrap;">${x.days < 0 ? `${-x.days}d ago` : x.days === 0 ? 'today' : `in ${x.days}d`}</td>
        </tr>`,
      )
      .join('');

    const expired = due.filter(x => x.days < 0).length;
    const html = `
      <div style="display:none;max-height:0;overflow:hidden;">${due.length} certificate${due.length === 1 ? '' : 's'} need attention</div>
      <h1 style="margin:0 0 4px;font-size:22px;">${expired > 0 ? `${expired} certificate${expired === 1 ? '' : 's'} already expired` : `${due.length} expiring soon`}</h1>
      <p style="margin:0 0 8px;font-size:13px;">${due.length} in the next 30 days.</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>
      ${appUrl ? `<div style="padding:22px 0 4px;"><a class="button" href="${esc(`${appUrl}/setup`)}">Open staff records</a></div>` : ''}
    `;

    let sent = 0;
    for (const m of managers) {
      try {
        await step.run(`cert-${m.id}`, () =>
          Email.send({ to: String(m.email), subject: `${due.length} certificate${due.length === 1 ? '' : 's'} expire within 30 days`, html, lang: 'en' }),
        );
        sent += 1;
      } catch (err) {
        console.error(`[cert-expiry] ${m.name} failed:`, err);
      }
    }
    const managersReached = sent;
    // It is their certificate: they get told too, not only their manager.
    for (const x of due) {
      const to = String(x.s.email ?? '').trim();
      if (!to) continue;
      const days = x.days < 0 ? `${-x.days} day${x.days === -1 ? '' : 's'} ago` : x.days === 0 ? 'today' : `in ${x.days} day${x.days === 1 ? '' : 's'}`;
      try {
        await step.run(`self-${x.s.id}`, () =>
          Email.send({
            to,
            subject: `Your certificate expires ${x.expiry}`,
            html: `<p style="margin:0 0 8px;font-size:15px;">Your certificate on file expires ${esc(x.expiry)} (${days}).</p><p style="margin:0 0 20px;font-size:13px;">Send the renewal to your manager so the record stays current.</p>${appUrl ? `<a class="button" href="${esc(`${appUrl}/me`)}">Open my record</a>` : ''}`,
            lang: 'en',
          }),
        );
        sent += 1;
      } catch (err) {
        console.error('[cert-expiry] staff notice failed:', err);
      }
    }
    await logRun(sent, Math.max(0, managers.length - managersReached), `${due.length} certificate(s) due, ${expired} expired`);
    return { today, due: due.length, expired, managersEmailed: managersReached };
  },
});
