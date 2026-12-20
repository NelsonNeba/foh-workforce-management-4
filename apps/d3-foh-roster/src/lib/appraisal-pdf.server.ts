import { CHECK_IN_SCALE, groupPrompts } from './check-in';
import { anchorFor, groupCriteria } from './appraisal-criteria';
import { VENUE_LOCATION, VENUE_NAME, niceDate, withVenue } from './venue';
import type { AppraisalDetailData } from './roster.functions';

/** The appraisal as a printable A4 document, laid out like the paper form for the staff file. */
export function appraisalHtml(d: AppraisalDetailData): string {
  const esc = (s: unknown) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  const num = (n: unknown) => (Number.isFinite(Number(n)) ? Number(n) : 0);
  const { appraisal: a, person, overall } = d;
  const isCheckIn = a.kind === '90-day' || a.kind === 'Probation';
  const answers = new Map(d.answers.map(x => [x.promptId, x]));
  const ratings = new Map(d.ratings.map(r => [r.criterionId, r]));
  const label = (v: number | null) => (v ? `${v} · ${CHECK_IN_SCALE.find(s => s.value === v)?.label ?? ''}` : '—');
  const groups = groupPrompts(d.prompts);
  const ratedGroups = groups.filter(g => g.section !== 'Question');
  const questions = groups.find(g => g.section === 'Question')?.items ?? [];

  const checkInHtml = isCheckIn
    ? ratedGroups
        .map(
          g => `
      <h2>${g.section === 'Category rating' ? 'Ratings — employee and supervisor (1–5)' : 'Employee statements (1–5)'}</h2>
      <table><thead><tr><th>${g.section === 'Category rating' ? 'Category' : 'Statement'}</th><th class="c">Employee</th><th class="c">Supervisor</th></tr></thead>
      <tbody>${g.items
        .map(p => {
          const x = answers.get(p.id);
          return `<tr><td>${esc(withVenue(p.prompt))}</td><td class="c">${esc(label(x?.employeeRating ?? null))}</td><td class="c">${esc(label(x?.supervisorRating ?? null))}</td></tr>`;
        })
        .join('')}</tbody></table>`,
        )
        .join('') +
      questions
        .map(p => {
          const x = answers.get(p.id);
          return `<div class="q"><h3>${esc(withVenue(p.prompt))}</h3>
          <table class="box"><tr><th>Employee comments</th><td>${esc(x?.employeeComment) || '&nbsp;'}</td></tr>
          <tr><th>Supervisor comments</th><td>${esc(x?.supervisorComment) || '&nbsp;'}</td></tr></table></div>`;
        })
        .join('')
    : '';

  const criteriaHtml = !isCheckIn
    ? groupCriteria(d.criteria)
        .map(
          g => `
      <h3>${esc(g.category)}</h3>
      <table><tbody>${g.items
        .map(c => {
          const r = ratings.get(c.id);
          return `<tr><td style="width:38%">${esc(c.criterion)}</td><td>${r?.level ? esc(anchorFor(c, r.level)) : '<span class="muted">Not answered</span>'}${r?.comment ? `<div class="muted">${esc(r.comment)}</div>` : ''}</td></tr>`;
        })
        .join('')}</tbody></table>`,
        )
        .join('') +
      `<div class="overall">Overall job performance: <strong>${esc(overall.band || 'Not rated')}</strong>${overall.complete ? ` (${num(overall.average).toFixed(2)} average)` : ''}</div>
      <h2>Summary</h2>
      <table class="box">
        <tr><th>Strongest points</th><td>${esc(a.strengths) || '&nbsp;'}</td></tr>
        <tr><th>Shortcomings and plan</th><td>${esc(a.development) || '&nbsp;'}</td></tr>
        <tr><th>Accomplishments</th><td>${esc(a.accomplishments) || '&nbsp;'}</td></tr>
      </table>
      <h2>Objectives for the next 12 months</h2>
      ${d.goals.length ? `<table><thead><tr><th>Objective</th><th>Due</th><th>Status</th></tr></thead><tbody>${d.goals.map(g => `<tr><td>${esc(g.title)}</td><td>${esc(niceDate(g.dueDate)) || '—'}</td><td>${esc(g.status)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No objectives agreed.</p>'}`
    : '';

  return `<!doctype html><html><head><meta charset="utf-8" /><style>
  @page { size: a4; margin: 16mm 15mm; }
  body { font-family: 'Helvetica Neue', Arial, sans-serif; color: #12171c; font-size: 10pt; line-height: 1.4; }
  .brand { display:flex; justify-content:space-between; align-items:flex-end; border-bottom: 3px solid #1d9bf0; padding-bottom: 8px; margin-bottom: 14px; }
  .brand .name { font-size: 17pt; font-weight: 700; letter-spacing: -0.01em; }
  .brand .loc { color:#5b6670; font-size: 9pt; }
  h1 { font-size: 15pt; margin: 0 0 10px; }
  h2 { font-size: 11pt; margin: 18px 0 6px; color:#1d9bf0; }
  h3 { font-size: 10pt; margin: 12px 0 4px; }
  table { width:100%; border-collapse: collapse; margin-bottom: 6px; }
  th, td { border: 1px solid #d5dde3; padding: 6px 8px; text-align:left; vertical-align: top; }
  thead th { background: #1d9bf0; color: #fff; font-weight: 600; }
  .info th { width: 22%; background:#f3f6f8; color:#5b6670; font-weight: 600; }
  .box th { width: 26%; background:#f3f6f8; color:#5b6670; font-weight:600; }
  .box td { height: 34px; }
  .c { text-align:center; width: 20%; }
  .muted { color:#7a858e; }
  .overall { margin: 12px 0; padding: 8px 10px; background:#e8f4fd; border-radius: 6px; }
  .q { page-break-inside: avoid; }
  .sign { display:grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-top: 28px; page-break-inside: avoid; }
  .sign div { border-top: 1px solid #12171c; padding-top: 6px; font-size: 9pt; }
  </style></head><body>
  <div class="brand"><div><div class="name">${esc(VENUE_NAME)}</div><div class="loc">${esc(VENUE_LOCATION)}</div></div>
    <div class="loc">${esc(isCheckIn ? `${a.kind === '90-day' ? '30/60/90 Day' : 'Probation'} Check-In` : `${a.kind || 'Annual'} Appraisal`)}</div></div>
  <h1>${esc(person.name)}</h1>
  <table class="info">
    <tr><th>Name</th><td>${esc(person.name)}</td><th>Supervisor</th><td>${esc(d.reviewerName) || '—'}</td></tr>
    <tr><th>Role</th><td>${esc(person.role) || '—'}</td><th>Date of hire</th><td>${esc(niceDate(person.hireDate)) || '—'}</td></tr>
    <tr><th>Review period</th><td>${esc(niceDate(a.periodFrom))} – ${esc(niceDate(a.periodTo))}</td><th>Status</th><td>${esc(a.status)}</td></tr>
  </table>
  ${checkInHtml}${criteriaHtml}
  <div class="sign">
    <div>Supervisor signature: ${esc(d.reviewerName)}<br/>Date: ${esc(niceDate(a.discussedOn)) || '________________'}</div>
    <div>Employee signature: ${esc(person.name)}<br/>Date: ${esc(niceDate(a.acknowledgedOn)) || '________________'}${a.acknowledgeNote ? `<br/><span class="muted">${esc(a.acknowledgeNote)}</span>` : ''}</div>
  </div>
  </body></html>`;
}
