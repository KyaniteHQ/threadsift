import { daysBetween, monthLabel } from "../base/saved-label.ts";

interface AgeGroup<Row> {
  readonly label: string;
  readonly items: ReadonlyArray<Row>;
}

function daysSinceMonday(at: number): number {
  return (new Date(at).getDay() + 6) % 7;
}

function ageOf(savedAt: number, now: number): string {
  const days = daysBetween(savedAt, now);

  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days <= daysSinceMonday(now)) return "Earlier this week";

  const month = monthLabel(savedAt);

  return month === monthLabel(now) ? "Earlier this month" : month;
}

export function ageGroups<Row extends { readonly savedAt: number }>(
  items: ReadonlyArray<Row>,
  now: number,
): ReadonlyArray<AgeGroup<Row>> {
  return [...Map.groupBy(items, ({ savedAt }) => ageOf(savedAt, now))].map(([label, group]) => ({
    label,
    items: group,
  }));
}
