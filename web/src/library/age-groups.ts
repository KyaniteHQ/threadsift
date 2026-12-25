import { daysBetween } from "../base/saved-label.ts";

const AGES = [
  { from: 30, label: "Older" },
  { from: 7, label: "Earlier this month" },
  { from: 1, label: "Earlier this week" },
] as const;

const TODAY = "Today";

export interface AgeGroup<Row> {
  readonly label: string;
  readonly items: ReadonlyArray<Row>;
}

function ageOf(savedAt: number, now: number): string {
  const days = daysBetween(savedAt, now);

  return AGES.find(({ from }) => days >= from)?.label ?? TODAY;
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
