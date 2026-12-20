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

/** Links must point at the app, not this automation (ZITE_APP_URL is this automation's own id). */
const appUrlOf = (rows: Record<string, any>[]) =>
  String(rows.find(r => r.key === 'appUrl')?.textValue || 'https://emg2lpskct.zite.so').replace(/\/$/, '');

const RUN = 'approvals-digest';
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


const first = (v: unknown) => (Array.isArray(v) ? String(v[0] ?? '') : String(v ?? ''));
const day = (v: unknown) => String(v ?? '').slice(0, 10);

/**
 * Morning digest for managers: leave, swaps and sick certificates waiting on a decision.
 * Silent when there is nothing to decide, so it reads as an alert rather than a newsletter.
 */
export default createAutomation({
  description: 'Every morning at 08:00, emails managers what is waiting on their decision',
  on: { type: 'schedule', frequency: 'daily', times: ['08:00'], timezone: 'Asia/Dubai' },
  run: async ({ step }) => {
    const [leave, swaps, sick, staff, settings] = await Promise.all([
      zite.leaveRequests.findAll({ limit: 500 }),
      zite.shiftSwaps.findAll({ limit: 500 }),
      zite.sickEpisodes.findAll({ limit: 500 }),
      zite.staff.findAll({ limit: 500 }),
      zite.rosterSettings.findAll({ limit: 500 }),
    ]);
    const appUrl = appUrlOf(settings.records);

    const names = new Map(staff.records.map(s => [String(s.id), String(s.name ?? '')]));
    const pendingLeave = leave.records.filter(r => r.status === 'Pending');
    const openSwaps = swaps.records.filter(r => r.status === 'Open' || r.status === 'Pending');
    // One illness split across months is several rows sharing one Episode Key: count and show it once.
    const sickByEpisode = new Map<string, Record<string, any>>();
    for (const row of sick.records.filter(r => r.status === 'Pending')) {
      const key = String(row.episodeKey ?? row.id);
      const seen = sickByEpisode.get(key);
      if (!seen) sickByEpisode.set(key, { ...row });
      else {
        seen.fromDate = String(seen.fromDate) < String(row.fromDate) ? seen.fromDate : row.fromDate;
        seen.toDate = String(seen.toDate) > String(row.toDate) ? seen.toDate : row.toDate;
        seen.totalDays = Number(seen.totalDays ?? 0) + Number(row.totalDays ?? 0);
      }
    }
    const pendingSick = [...sickByEpisode.values()];

    // Absence watch: the pattern, not the paperwork. Three or more separate absences, or fifteen days, in
    // the last 90 days is where a manager usually wants a conversation - the app has the log, so it can say so.
    const today = new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10);
    const from = new Date(Date.parse(today + 'T00:00:00Z') - 90 * 86_400_000).toISOString().slice(0, 10);
    const watchByStaff = new Map<string, { spells: Set<string>; days: Set<string> }>();
    for (const r of sick.records) {
      const a = day(r.fromDate);
      const b = day(r.toDate);
      if (!a || !b || b < from || a > today) continue;
      const sid = first(r.staff);
      if (!sid) continue;
      const entry = watchByStaff.get(sid) ?? { spells: new Set<string>(), days: new Set<string>() };
      entry.spells.add(String(r.episodeKey ?? r.id));
      const startMs = Date.parse((a < from ? from : a) + 'T00:00:00Z');
      const endMs = Date.parse((b > today ? today : b) + 'T00:00:00Z');
      for (let t = startMs; t <= endMs; t += 86_400_000) entry.days.add(new Date(t).toISOString().slice(0, 10));
      watchByStaff.set(sid, entry);
    }
    const watch = [...watchByStaff.entries()]
      .map(([sid, v]) => ({ name: names.get(sid) ?? 'Unknown', spells: v.spells.size, days: v.days.size }))
      .filter(x => x.spells >= 3 || x.days >= 15)
      .map(x => ({ ...x, bradford: x.spells * x.spells * x.days }))
      .sort((a, b) => b.bradford - a.bradford);

    const total = pendingLeave.length + openSwaps.length + pendingSick.length;
    if (total === 0 && watch.length === 0) {
      await logRun(0, 0, 'nothing pending');
      return { skipped: 'nothing pending' };
    }

    const managers = staff.records.filter(s => s.isManager && String(s.email ?? '').trim());
    if (managers.length === 0) {
      await logRun(0, 0, 'no manager has an email address');
      return { skipped: 'no manager has an email address', pending: { leave: pendingLeave.length, swaps: openSwaps.length, sick: pendingSick.length } };
    }

    const section = (title: string, rows: string, count: number) =>
      count === 0
        ? ''
        : `<h2 style="margin:24px 0 8px;font-size:15px;">${esc(title)} (${count})</h2>
           <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>`;
    const row = (a: string, b: string, c: string) =>
      `<tr>
         <td style="padding:8px 0;border-bottom:1px solid #e5e7eb;font-size:14px;">${esc(a)}</td>
         <td style="padding:8px 0 8px 12px;border-bottom:1px solid #e5e7eb;font-size:13px;">${esc(b)}</td>
         <td align="right" style="padding:8px 0 8px 12px;border-bottom:1px solid #e5e7eb;font-size:13px;white-space:nowrap;">${esc(c)}</td>
       </tr>`;

    const leaveRows = [...pendingLeave]
      .sort((a, b) => String(b.fromDate).localeCompare(String(a.fromDate)))
      .map(r => row(names.get(first(r.staff)) ?? 'Unknown', `${day(r.fromDate)} – ${day(r.toDate)} · ${String(r.leaveType ?? '')}`, `${Number(r.totalDays ?? 0)}d`))
      .join('');
    const swapRows = [...openSwaps]
      .sort((a, b) => String(b.requesterDate).localeCompare(String(a.requesterDate)))
      .map(r => row(names.get(first(r.requester)) ?? 'Unknown', `${String(r.type ?? '')} · ${day(r.requesterDate)} ${String(r.requesterShiftCode ?? '')}${first(r.targetStaff) ? ` → ${names.get(first(r.targetStaff)) ?? 'claimed'}` : ''}`, String(r.status ?? '')))
      .join('');
    const watchRows = watch
      .map(x => row(x.name, `${x.spells} spell${x.spells === 1 ? '' : 's'} · ${x.days} days in 90`, `Bradford ${x.bradford}`))
      .join('');
    const sickRows = [...pendingSick]
      .sort((a, b) => String(b.fromDate).localeCompare(String(a.fromDate)))
      .map(r => row(names.get(first(r.staff)) ?? 'Unknown', `${day(r.fromDate)} – ${day(r.toDate)}`, `${Number(r.totalDays ?? 0)}d`))
      .join('');

    const html = `
      <div style="display:none;max-height:0;overflow:hidden;">${total} waiting on you</div>
      <h1 style="margin:0 0 4px;font-size:22px;">${total} waiting on a decision</h1>
      <p style="margin:0 0 8px;font-size:13px;">Leave, shift swaps and sick certificates, newest first.</p>
      ${section('Leave requests', leaveRows, pendingLeave.length)}
      ${section('Shift swaps', swapRows, openSwaps.length)}
      ${section('Sick certificates', sickRows, pendingSick.length)}
      ${section('Absence watch — 3+ spells or 15+ days in 90', watchRows, watch.length)}
      ${appUrl ? `<div style="padding:22px 0 4px;"><a class="button" href="${esc(`${appUrl}/schedule`)}">Open the approvals panel</a></div>` : ''}
    `;

    let sent = 0;
    for (const m of managers) {
      try {
        await step.run(`digest-${m.id}`, () =>
          Email.send({
            to: String(m.email),
            subject: total > 0 ? `${total} waiting on you` : `Absence watch: ${watch.length} to review`,
            html,
            lang: 'en',
          }),
        );
        sent += 1;
      } catch (err) {
        console.error(`[approvals-digest] ${m.name} failed:`, err);
      }
    }
    await logRun(sent, Math.max(0, managers.length - sent), `${total} pending, ${watch.length} in absence watch, ${managers.length} supervisor(s)`);
    return { pending: { leave: pendingLeave.length, swaps: openSwaps.length, sick: pendingSick.length }, managersEmailed: sent };
  },
});
