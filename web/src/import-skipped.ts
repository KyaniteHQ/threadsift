import {
  type ImportList,
  SKIP_REASONS,
  type SkipReason,
} from "../../src/core/contract/import-list.ts";

const SHOWN = 5;

export interface SkippedNotice {
  readonly reason: SkipReason;
  readonly count: number;
  readonly first: readonly Readonly<{ row: number; text: string }>[];
}

export function skippedNotices(
  skipped: ImportList["skipped"],
  draftLine: number | null,
): readonly SkippedNotice[] {
  return SKIP_REASONS.flatMap((reason) => {
    const finished = skipped[reason].filter(
      ({ lines }) => draftLine === null || draftLine < lines.first || draftLine > lines.last,
    );

    if (finished.length === 0) return [];

    const first = finished.slice(0, SHOWN).map(({ lines, text }) => ({ row: lines.first, text }));

    return [{ reason, count: finished.length, first }];
  });
}
