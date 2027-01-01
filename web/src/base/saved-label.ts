import { DAY_MS } from "../../../src/core/contract/time-units.ts";

const WEEK_DAYS = 7;
const MONTH_AND_DAY = { month: "short", day: "numeric" } as const;
const DAY_WITH_YEAR = new Intl.DateTimeFormat("en-US", { ...MONTH_AND_DAY, year: "numeric" });
const DAY_IN_YEAR = new Intl.DateTimeFormat("en-US", MONTH_AND_DAY);
const MONTH = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function daysBetween(savedAt: number, now: number): number {
  const savedDay = new Date(savedAt);
  const today = new Date(now);
  const savedUtc = Date.UTC(savedDay.getFullYear(), savedDay.getMonth(), savedDay.getDate());
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());

  const days = Math.round((todayUtc - savedUtc) / DAY_MS);

  return days === -1 ? 0 : days;
}

export function isSameDay(at: number, now: number): boolean {
  return new Date(at).toDateString() === new Date(now).toDateString();
}

function isSameYear(at: number, now: number): boolean {
  return new Date(at).getFullYear() === new Date(now).getFullYear();
}

export function monthLabel(at: number): string {
  const day = new Date(at);

  return MONTH.format(Date.UTC(day.getFullYear(), day.getMonth()));
}

export function isDate(at: number | null): at is number {
  return at !== null && !Number.isNaN(new Date(at).getTime());
}

function dateLabel(at: number, now: number): string {
  return (isSameYear(at, now) ? DAY_IN_YEAR : DAY_WITH_YEAR).format(at);
}

export function dayLabel(at: number, now: number): string {
  const days = daysBetween(at, now);

  if (days === 0) return "Today";

  return days === 1 ? "Yesterday" : dateLabel(at, now);
}

export function ageLabel(savedAt: number, now: number): string {
  const sameYear = isSameYear(savedAt, now);
  const days = daysBetween(savedAt, now);

  if (days === 0) {
    return "today";
  }

  if (sameYear && days > 0 && days < WEEK_DAYS) {
    return `${days}d ago`;
  }

  return dateLabel(savedAt, now);
}

export function savedLabel(savedAt: number, now: number): string {
  return `saved ${ageLabel(savedAt, now)}`;
}
