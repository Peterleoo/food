/**
 * Format a Date instance using the user's local calendar date (YYYY-MM-DD).
 */
export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Shift a YYYY-MM-DD local date string by offsetDays without UTC drift.
 */
export function shiftLocalDate(dateStr: string, offsetDays: number): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  date.setDate(date.getDate() + offsetDays);
  return getLocalDateString(date);
}

/**
 * Return the local YYYY-MM-DD date string N days ago.
 * e.g. days=0 -> today, days=6 -> 6 days ago (7-day window including today).
 */
export function getLocalDateDaysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return getLocalDateString(date);
}
