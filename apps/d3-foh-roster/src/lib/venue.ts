/** The restaurant's name as people should read it on screen and on paper. */
export const VENUE_NAME = 'Onelife Kitchen & Cafe';
export const VENUE_LOCATION = 'Dubai Design District, Dubai';

/** Fills the template's "(Insert company name here)" gaps and its generic "the restaurant" with the real name. */
export function withVenue(text: string): string {
  return text
    .replace(/\(?\s*insert company name here\s*\)?/gi, VENUE_NAME)
    .replace(/\bthe restaurant(['’]s)?/gi, (_m, s) => `${VENUE_NAME}${s ?? ''}`);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2027-01-12" → "12 Jan 2027". Works the same on server and browser (no time zone involved). */
export function niceDate(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  if (!m) return '';
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}
