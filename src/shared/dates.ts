/**
 * תאריכי בקשות הם תאריכים מקומיים ("YYYY-MM-DD") ללא אזור זמן.
 * חותמות זמן נשמרות ב-UTC ומוצגות לפי שעון ישראל.
 */
export const TIME_ZONE = "Asia/Jerusalem";

const isoDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** התאריך הנוכחי בישראל, כולל שעון קיץ */
export function todayInIsrael(now: Date = new Date()): string {
  const parts = Object.fromEntries(isoDate.formatToParts(now).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isValidTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** חשבון ימים קלנדרי. נעשה ב-UTC בכוונה, כדי שמעבר שעון לא יזיז תאריך */
export function addDays(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function daysInclusive(start: string, end: string): number {
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;
}

const dayFormat = new Intl.DateTimeFormat("he-IL", {
  timeZone: "UTC",
  weekday: "short",
  day: "numeric",
  month: "numeric",
  year: "numeric",
});

export function formatDate(value: string): string {
  return dayFormat.format(new Date(`${value}T00:00:00Z`));
}

export function formatDateRange(start: string, end: string): string {
  return start === end ? formatDate(start) : `${formatDate(start)} עד ${formatDate(end)}`;
}

const timestampFormat = new Intl.DateTimeFormat("he-IL", {
  timeZone: TIME_ZONE,
  day: "numeric",
  month: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatTimestamp(iso: string): string {
  return timestampFormat.format(new Date(iso));
}

/* ---------- חודשים, בתבנית "YYYY-MM" ---------- */

export const isValidMonth = (value: string) => isValidDate(`${value}-01`);

export function addMonths(month: string, count: number): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + count);
  return date.toISOString().slice(0, 7);
}

/** כל התאריכים בחודש, לפי הסדר */
export function monthDays(month: string): string[] {
  const last = Number(addDays(`${addMonths(month, 1)}-01`, -1).slice(8));
  return Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
}

/** 0 = יום ראשון */
export const weekday = (value: string) => new Date(`${value}T00:00:00Z`).getUTCDay();

const monthFormat = new Intl.DateTimeFormat("he-IL", { timeZone: "UTC", month: "long", year: "numeric" });
export const formatMonth = (month: string) => monthFormat.format(new Date(`${month}-01T00:00:00Z`));

const longDayFormat = new Intl.DateTimeFormat("he-IL", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
});
export const formatLongDate = (value: string) => longDayFormat.format(new Date(`${value}T00:00:00Z`));
