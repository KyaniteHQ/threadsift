import { drawnRows } from "./list-state.ts";
import type { ListState } from "./list-state.ts";

export interface Reading {
  readonly back: string | null;
  readonly start: number | null;
}

export const NO_READING: Reading = { back: null, start: null };

export function readingAfter(
  was: Reading,
  { openId, back }: Readonly<{ openId: number | null; back: string | null }>,
): Reading {
  if (openId === null) return NO_READING;

  return was.start !== null && was.back === back ? was : { back, start: openId };
}

export function survivorOf(list: ListState, id: number): number | null {
  const ids = list.status === "ready" ? drawnRows(list).map((item) => item.id) : [];
  const at = ids.indexOf(id);

  return at < 0 ? null : (ids[at + 1] ?? ids[at - 1] ?? null);
}
