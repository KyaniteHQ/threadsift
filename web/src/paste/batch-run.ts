import { nextBatch } from "../../../src/core/contract/import-list.ts";
import { postBatch } from "./batch-api.ts";
import type { BatchAnswer, BatchFailure } from "./batch-api.ts";

export const LINKS_AT_ONCE = 20;

export const SENT = [
  "added",
  "known",
  "held",
  "refused",
  "gone",
  "waiting",
  "unopened",
  "too-long",
] as const;

export type Sent = (typeof SENT)[number];

export interface Progress {
  readonly left: ReadonlyArray<string>;
  readonly sent: ReadonlyArray<{ readonly url: string; readonly as: Sent }>;
  readonly doubted?: boolean;
}

export type Ending = { readonly kind: "finished" | "stopped" | "left" } | BatchFailure;

export type Outcome = Progress & { readonly ending: Ending };

interface Run {
  readonly report: (progress: Progress) => void;
  readonly signal: AbortSignal;
}

const isLost = ({ kind }: BatchAnswer): boolean => kind === "network" || kind === "unanswered";

async function sentTwice(batch: ReadonlyArray<string>) {
  const first = await postBatch(batch);

  return isLost(first)
    ? { answer: await postBatch(batch), repeated: true }
    : { answer: first, repeated: false };
}

export const unsent = (links: ReadonlyArray<string>): Progress => ({ left: links, sent: [] });

export const sentAs = ({ sent }: Progress, ...states: ReadonlyArray<Sent>): ReadonlyArray<string> =>
  sent.flatMap(({ url, as }) => (states.includes(as) ? [url] : []));

export const linksNotKept = (progress: Progress): ReadonlyArray<string> =>
  sentAs(progress, "refused", "too-long");

export async function runBatches(from: Progress, { report, signal }: Run): Promise<Outcome> {
  let { left, doubted = false } = from;
  const sent = [...from.sent];
  const reached = (): Progress => ({ left, sent: [...sent], doubted });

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
    const { answer, repeated } = await sentTwice(batch);

    doubted ||= repeated;

    if (answer.kind !== "saved") return { ...reached(), ending: answer };

    for (const [at, { outcome, code = outcome }] of answer.results.entries()) {
      sent.push({ url: batch[at] ?? "", as: code === "known" && doubted ? "held" : code });
    }

    doubted = false;

    left = left.slice(batch.length);
  }

  return { ...reached(), ending: { kind: "finished" } };
}
