import { REPLACED_ATTEMPTS, TASK_ROLE } from "../../../core/contract/export-contract.ts";
import type { ChangedPartial, IndexEntry } from "../../../core/contract/export-contract.ts";
import { ExportReplacementRefused, paused } from "./export-end-slice.ts";
import type { EndProgress } from "./export-end-slice.ts";

export type ItemOutcome =
  | { readonly kind: "paused"; readonly progress: EndProgress }
  | { readonly kind: "consumed"; readonly progress: EndProgress };

function allowed(id: number, tries: number): number {
  if (tries > REPLACED_ATTEMPTS) throw new ExportReplacementRefused("attempts", id);

  return tries;
}

export function firstAttempt(id: number, listedAt: number, missed: number): ChangedPartial {
  return {
    id,
    attempt: 1,
    tries: allowed(id, 1 + missed),
    missed,
    listedAt,
    stamp: null,
    tOld: 0,
    stage: "note",
    written: [],
    table: 0,
    after: null,
    refs: [0, 0, 0],
  };
}

export function againAttempt(partial: Readonly<ChangedPartial>): ChangedPartial {
  if (partial.tries >= REPLACED_ATTEMPTS || partial.attempt >= REPLACED_ATTEMPTS) {
    throw new ExportReplacementRefused("attempts", partial.id);
  }

  return {
    ...firstAttempt(partial.id, partial.listedAt, 0),
    attempt: partial.attempt + 1,
    tries: partial.tries + 1,
    missed: partial.missed,
  };
}

export function chargedPartial(partial: Readonly<ChangedPartial>, missed: number): ChangedPartial {
  const owed = Math.max(0, missed - partial.missed);

  return {
    ...partial,
    tries: allowed(partial.id, partial.tries + owed),
    missed: partial.missed + owed,
  };
}

export function pausedAt(
  progress: Readonly<EndProgress>,
  partial: Readonly<ChangedPartial>,
): ItemOutcome {
  const unwritten =
    partial.attempt === 1 && partial.stage === "note" && partial.written.length === 0;

  return {
    kind: "paused",
    progress: paused({
      ...progress,
      replaced: { ...progress.replaced, partial: unwritten ? null : partial },
    }),
  };
}

export function consumed(progress: Readonly<EndProgress>, id: number): ItemOutcome {
  return {
    kind: "consumed",
    progress: { ...progress, cursor: id, replaced: { ...progress.replaced, partial: null } },
  };
}

export function triplesOf([id, , tOld, tNew]: IndexEntry): ReadonlyArray<ReadonlyArray<number>> {
  if (tOld > 0 && tOld === tNew) return [[tOld, id, TASK_ROLE.kept]];

  return [
    ...(tOld > 0 ? [[tOld, id, TASK_ROLE.superseded]] : []),
    ...(tNew > 0 ? [[tNew, id, TASK_ROLE.winning]] : []),
  ];
}

function refusedTask(
  partial: Readonly<ChangedPartial>,
  tNew: number,
  reads: Readonly<{ tNew: number; tOld: number; owner: number | null }>,
) {
  const { id, tOld } = partial;

  if (reads.tOld > 1 || (tNew > 0 && tNew !== tOld && reads.tNew > 0)) {
    throw new ExportReplacementRefused("task-shared", id);
  }

  if (reads.owner !== null && reads.owner !== id) {
    throw new ExportReplacementRefused("task-owner", id);
  }
}

export function refusedPublication(
  { replaced }: Readonly<EndProgress>,
  partial: Readonly<ChangedPartial>,
  { tNew, owner }: Readonly<{ tNew: number; owner: number | null }>,
): void {
  if (replaced.unstorable !== null) {
    throw new ExportReplacementRefused("file-key", replaced.unstorable);
  }

  const [, newRefs, oldRefs] = partial.refs;

  refusedTask(partial, tNew, { tNew: newRefs, tOld: oldRefs, owner });
}
