import { overviewText, sourcedLine } from "../../../core/contract/topic-overview-contract.ts";

function withoutGone(row: string, gone: ReadonlySet<number>): ReadonlyArray<string> {
  const sourced = sourcedLine(row);

  if (sourced === null) return [row];

  const { text, items } = sourced;

  const remaining = items.filter((id) => !gone.has(id));

  if (remaining.length === items.length) return [row];

  return remaining.length === 0 ? [] : [overviewText({ lines: [{ text, items: remaining }] })];
}

export function overviewWithout(
  overview: string | null,
  gone: ReadonlyArray<number>,
): string | null {
  if (overview === null) return null;

  const goneIds = new Set(gone);
  const rows = overview.split("\n").flatMap((row) => withoutGone(row, goneIds));

  return rows.length === 0 ? null : rows.join("\n");
}
