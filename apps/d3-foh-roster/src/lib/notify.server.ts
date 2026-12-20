import { Email } from 'zitejs/email';
import { zite } from 'zitejs/db';

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const appUrl = (process.env.ZITE_APP_URL ?? '').replace(/\/$/, '');
const first = (v: unknown) => (Array.isArray(v) ? String(v[0] ?? '') : String(v ?? ''));
const day = (v: unknown) => String(v ?? '').slice(0, 10);

/**
 * Decision emails. A manager's decision used to live only in the row it changed, so the person who
 * asked never heard back — they found out from the rota, if at all.
 *
 * Every send is best-effort: the decision has already been written, so a mail failure must not undo
 * it or fail the request. Missing integration or missing address is logged and skipped.
 */

async function personEmail(staffId: string) {
  if (!staffId) return null;
  const row = await zite.staff.findOne({ id: staffId });
  const email = String(row?.email ?? '').trim();
  if (!email) return null;
  return { email, name: String(row?.name ?? 'there') };
}

export async function notifyLeaveDecision(req: Record<string, any>, decision: 'Approved' | 'Declined') {
  try {
    const to = await personEmail(first(req.staff));
    if (!to) return false;
    const from = day(req.fromDate);
    const to_ = day(req.toDate);
    const type = String(req.leaveType ?? 'Leave');
    const days = Number(req.totalDays ?? 0);
    const head = decision === 'Approved' ? 'Your leave is approved' : 'Your leave was declined';
    const html = `
      <div style="display:none;max-height:0;overflow:hidden;">${esc(head)} · ${esc(from)}</div>
      <h1 style="margin:0 0 8px;font-size:22px;">${esc(head)}</h1>
      <p style="margin:0 0 4px;font-size:15px;">${esc(type)} · ${esc(from)}${to_ !== from ? ` – ${esc(to_)}` : ''}</p>
      <p style="margin:0 0 20px;font-size:14px;">${days} day${days === 1 ? '' : 's'}.</p>
      <p style="margin:0 0 20px;font-size:13px;">${
        decision === 'Approved'
          ? 'Those days are now off on the rota.'
          : 'The rota is unchanged. Talk to your manager if you need the days.'
      }</p>
      ${appUrl ? `<a class="button" href="${esc(`${appUrl}/me`)}">Open my leave</a>` : ''}
    `;
    await Email.send({ to: to.email, subject: head, html, lang: 'en' });
    return true;
  } catch (err) {
    console.error('[notify] leave decision email failed:', err);
    return false;
  }
}

export async function notifySwapDecision(swap: Record<string, any>, decision: 'Approved' | 'Declined') {
  const ids = [first(swap.requester), first(swap.targetStaff)].filter(Boolean);
  const unique = [...new Set(ids)];
  let sent = 0;
  for (const id of unique) {
    try {
      const to = await personEmail(id);
      if (!to) continue;
      const head = decision === 'Approved' ? 'Your shift swap is approved' : 'Your shift swap was declined';
      const date = day(swap.requesterDate);
      const html = `
        <div style="display:none;max-height:0;overflow:hidden;">${esc(head)}</div>
        <h1 style="margin:0 0 8px;font-size:22px;">${esc(head)}</h1>
        <p style="margin:0 0 20px;font-size:15px;">${esc(String(swap.type ?? 'Swap'))} · ${esc(date)}</p>
        <p style="margin:0 0 20px;font-size:13px;">${
          decision === 'Approved' ? 'The rota has been updated for both people.' : 'The rota is unchanged.'
        }</p>
        ${appUrl ? `<a class="button" href="${esc(`${appUrl}/me`)}">Open my shifts</a>` : ''}
      `;
      await Email.send({ to: to.email, subject: head, html, lang: 'en' });
      sent += 1;
    } catch (err) {
      console.error('[notify] swap decision email failed:', err);
    }
  }
  return sent;
}
