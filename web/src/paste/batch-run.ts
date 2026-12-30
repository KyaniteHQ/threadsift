import type { ImportState } from "../../../src/core/contract/import-contract.ts";
import { doneOf, nextBatch } from "../../../src/core/contract/import-list.ts";
import { postBatch, readImportState } from "./batch-api.ts";
import type { BatchRefusal, Counts } from "./batch-api.ts";
import { batchLanding } from "./batch-landing.ts";

export const LINKS_AT_ONCE = 20;

export interface Progress {
  readonly done: number;
  readonly counts: Counts;
  readonly uncounted: number;
}

export type Ending =
  | { readonly kind: "finished" | "stopped" | "network" | "unconfirmed" | "restoring" }
  | BatchRefusal;

export type Outcome = Progress & { readonly ending: Ending };

interface Run {
  readonly report: (progress: Progress) => void;
  readonly signal: AbortSignal;
}

type Step =
  | { readonly kind: "advanced"; readonly progress: Progress }
  | { readonly kind: "ended"; readonly ending: Ending };

function summed(before: Counts, batch: Counts): Counts {
  return {
    added: before.added + batch.added,
    known: before.known + batch.known,
    unopened: before.unopened + batch.unopened,
    refused: before.refused + batch.refused,
  };
}

const ended = (ending: Ending): Step => ({ kind: "ended", ending });

const stateOf = (name: string, { signal }: Run) =>
  readImportState(name, signal).catch(() => "failed" as const);

const unread = ({ signal }: Run): Ending => ({ kind: signal.aborted ? "stopped" : "network" });

async function stepOf(
  links: ReadonlyArray<string>,
  name: string,
  progress: Progress,
  before: Readonly<ImportState> | null,
  run: Run,
): Promise<Step> {
  const request = nextBatch(links, progress.done, name, before, LINKS_AT_ONCE);
  const done = progress.done + request.links.length;
  const answer = await postBatch(request);

  if (answer.kind === "saved") {
    return answer.stored === request.import.cursor
      ? {
          kind: "advanced",
          progress: { ...progress, done, counts: summed(progress.counts, answer.counts) },
        }
      : ended({ kind: "stopped" });
  }

  if (answer.kind !== "unanswered") return ended(answer);

  const landing = await batchLanding({ name, through: done, before }, run.signal);

  if (landing !== "landed") return ended({ kind: landing });

  return {
    kind: "advanced",
    progress: { ...progress, done, uncounted: progress.uncounted + request.links.length },
  };
}

export async function runBatches(
  links: ReadonlyArray<string>,
  name: string,
  from: Progress,
  run: Run,
): Promise<Outcome> {
  let before = await stateOf(name, run);

  if (before === "failed") return { ...from, ending: unread(run) };

  const saved = Math.min(doneOf(before?.cursor ?? null), links.length);
  const isOver = from.done === 0 && saved === links.length;
  let progress = isOver
    ? from
    : { ...from, done: saved, uncounted: from.uncounted + Math.max(0, saved - from.done) };

  while (progress.done < links.length) {
    if (run.signal.aborted) return { ...progress, ending: { kind: "stopped" } };

    run.report(progress);

    // oxlint-disable-next-line eslint/no-await-in-loop -- Batches go one after the other, so the saved cursor is the last batch that finished.
    const step = await stepOf(links, name, progress, before, run);

    if (step.kind === "ended") return { ...progress, ending: step.ending };

    progress = step.progress;

    if (progress.done === links.length) break;

    // oxlint-disable-next-line eslint/no-await-in-loop -- The next batch names the cursor that this read finds.
    before = await stateOf(name, run);

    if (before === "failed") return { ...progress, ending: unread(run) };

    if (before?.cursor !== String(progress.done)) {
      return { ...progress, ending: { kind: "stopped" } };
    }
  }

  return { ...progress, ending: { kind: "finished" } };
}
