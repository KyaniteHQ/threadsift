import { SKIP_REASONS } from "../../../src/core/contract/import-list.ts";
import type { ImportList, SkipReason } from "../../../src/core/contract/import-list.ts";

const SHOWN = 5;

export interface SkippedNotice {
  readonly reason: SkipReason;
  readonly count: number;
  readonly first: ReadonlyArray<Readonly<{ row: number; text: string }>>;
}

export function skippedNotices(
  skipped: ImportList["skipped"],
  draftLine: number | null,
): ReadonlyArray<SkippedNotice> {
  return SKIP_REASONS.flatMap((reason) => {
    const finished = skipped[reason].filter(
      ({ lines }) => draftLine === null || draftLine < lines.first || draftLine > lines.last,
    );

    if (finished.length === 0) return [];

    const first = finished.slice(0, SHOWN).map(({ lines, text }) => ({ row: lines.first, text }));

    return [{ reason, count: finished.length, first }];
  });
}
