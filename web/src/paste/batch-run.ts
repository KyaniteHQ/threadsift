import { nextBatch } from "../../../src/core/contract/import-list.ts";
import { postBatch } from "./batch-api.ts";
import type { BatchFailure } from "./batch-api.ts";

export const LINKS_AT_ONCE = 20;

export type Sent = "added" | "known" | "refused" | "gone" | "waiting" | "unopened" | "too-long";

export interface Progress {
  readonly left: ReadonlyArray<string>;
  readonly sent: ReadonlyArray<{ readonly url: string; readonly as: Sent }>;
}

export type Ending = { readonly kind: "finished" | "stopped" } | BatchFailure;

export type Outcome = Progress & { readonly ending: Ending };

interface Run {
  readonly report: (progress: Progress) => void;
  readonly signal: AbortSignal;
}

async function sentTwice(batch: ReadonlyArray<string>) {
  const answer = await postBatch(batch);

  return answer.kind === "network" || answer.kind === "unanswered" ? postBatch(batch) : answer;
}

export const unsent = (links: ReadonlyArray<string>): Progress => ({ left: links, sent: [] });

export const sentAs = ({ sent }: Progress, ...states: ReadonlyArray<Sent>): ReadonlyArray<string> =>
  sent.flatMap(({ url, as }) => (states.includes(as) ? [url] : []));

export const linksNotKept = (progress: Progress): ReadonlyArray<string> =>
  sentAs(progress, "refused", "too-long");

export async function runBatches(from: Progress, { report, signal }: Run): Promise<Outcome> {
  let { left } = from;
  const sent = [...from.sent];
  const reached = (): Progress => ({ left, sent: [...sent] });

  while (left[0] !== undefined) {
    if (signal.aborted) return { ...reached(), ending: { kind: "stopped" } };

    report(reached());

    const batch = nextBatch(left, LINKS_AT_ONCE);

    if (batch.length === 0) {
      sent.push({ url: left[0], as: "too-long" });
      left = left.slice(1);
      continue;
    }

    // oxlint-disable-next-line eslint/no-await-in-loop -- Batches go one after the other, so Stop ends the run after the batch that is being saved.
    const answer = await sentTwice(batch);

    if (answer.kind !== "saved") return { ...reached(), ending: answer };

    for (const [at, { outcome, code = outcome }] of answer.results.entries()) {
      sent.push({ url: batch[at] ?? "", as: code });
    }

    left = left.slice(batch.length);
  }

  return { ...reached(), ending: { kind: "finished" } };
}
