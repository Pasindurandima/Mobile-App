export const todayISO = (): string => toISO(new Date());
export function toISO(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function addDaysISO(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return toISO(d);
}
/** Accepts only real calendar dates in yyyy-mm-dd form. */
export function isValidISODate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00`);
  return !Number.isNaN(d.getTime()) && toISO(d) === s;
}
/**
 * Calendar date (yyyy-mm-dd) of a database timestamp in the phone's own time zone.
 * Supabase returns timestamps in UTC, so `ts.slice(0, 10)` would show the wrong day
 * for anything recorded between midnight and 05:30 in Sri Lanka (UTC+5:30).
 */
export function localDateOf(timestamp: string): string {
  return toISO(new Date(timestamp));
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-05" -> "5 Dec 2026". Returns the input unchanged when it is not a valid date. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso || !isValidISODate(iso)) return iso ?? '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "2026-12" -> "Dec 2026"; with short=true -> "Dec". */
export function formatMonth(ym: string, short = false): string {
  const [y, m] = ym.split('-').map(Number);
  return short ? MONTHS[m - 1] : `${MONTHS[m - 1]} ${y}`;
}

/** Whole days from `fromISO` to `toISO` (positive when `to` is later). Safe across daylight-saving changes. */
export function daysBetween(fromISO: string, toISODate: string): number {
  const utc = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((utc(toISODate) - utc(fromISO)) / 86_400_000);
}

/** Morning / afternoon / evening greeting for the dashboard. */
export function greeting(d = new Date()): string {
  const h = d.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export function monthStartISO(): string {
  const d = new Date();
  return toISO(new Date(d.getFullYear(), d.getMonth(), 1));
}
