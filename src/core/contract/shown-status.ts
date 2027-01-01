import { z } from "zod";

import { DigestFailureSchema } from "./digest-failure.ts";
import type { DigestFailure } from "./digest-failure.ts";
import { FAILURE_REASONS } from "./item-contract.ts";
import type { DigestOutcome, ItemStatus } from "./item-contract.ts";
import { offersReadRetry, readOutcomeOf } from "./read-outcome.ts";
import type { ReadColumns } from "./read-outcome.ts";
import { isXPostGone } from "./x-read-note.ts";

const NO_DIGEST_ACTIVITY = { digestOutcome: z.literal("none"), digestFailure: z.null() };

const PENDING_DIGEST = { digestOutcome: z.literal("pending"), digestFailure: z.null() };

const FAILED_DIGEST = { digestOutcome: z.literal("failed"), digestFailure: DigestFailureSchema };

type DigestShown =
  | { readonly digestOutcome: "none" | "pending"; readonly digestFailure: null }
  | { readonly digestOutcome: "failed"; readonly digestFailure: DigestFailure };

function shownDigest(outcome: DigestOutcome, failure: DigestFailure | null): DigestShown {
  if (outcome === "failed") {
    if (failure === null) throw new Error("A failed Digest comes with its failure");

    return { digestOutcome: outcome, digestFailure: failure };
  }

  if (failure !== null) throw new Error("A Digest that has not failed comes with no failure");

  return { digestOutcome: outcome, digestFailure: null };
}

const FAILED = {
  status: z.literal("failed"),
  reason: z.enum(FAILURE_REASONS),
  retry: z.literal("paste"),
};

const PROCESSING = { status: z.literal("processing"), reason: z.null(), retry: z.null() };

const READY = { status: z.literal("ready"), reason: z.null() };

export const ShownStatusSchema = z
  .union([
    z.object({ ...FAILED, ...NO_DIGEST_ACTIVITY }),
    z.object({ ...FAILED, ...PENDING_DIGEST }),
    z.object({ ...FAILED, ...FAILED_DIGEST }),
    z.object({ ...PROCESSING, ...NO_DIGEST_ACTIVITY }),
    z.object({ ...PROCESSING, ...PENDING_DIGEST }),
    z.object({ ...PROCESSING, ...FAILED_DIGEST }),
    z.object({ ...READY, retry: z.enum(["digest", "paste"]), ...FAILED_DIGEST }),
    z.object({ ...READY, retry: z.literal("paste"), ...NO_DIGEST_ACTIVITY }),
    z.object({ ...READY, retry: z.null(), ...NO_DIGEST_ACTIVITY }),
  ])
  .describe(
    "`digestOutcome` is `pending` while a Digest is being made and `failed` when the last try failed. `none` does not mean that the Item has no Digest. `retry` is the call that can repair the Item, or null: `paste` is `POST /api/v1/items` with its link, and `digest` is `POST /api/v1/items/{id}/digest`.",
  );

export type ShownStatus = z.infer<typeof ShownStatusSchema>;

export interface ShownStatusInput extends ReadColumns {
  readonly status: ItemStatus;
  readonly digestOutcome: DigestOutcome;
  readonly digestFailure: DigestFailure | null;
  readonly digestSource: boolean;
}

export function shownStatus({
  status,
  reason,
  fetch,
  xNote,
  linkOnly,
  digestOutcome,
  digestFailure,
  digestSource,
}: Readonly<ShownStatusInput>): ShownStatus {
  const digest = shownDigest(digestOutcome, digestFailure);

  if (status === "failed") {
    if (reason === null) throw new Error("A failed status comes with its reason");

    return { status, reason, retry: "paste", ...digest };
  }

  if (status === "processing") return { status, reason: null, retry: null, ...digest };

  if (digest.digestOutcome !== "failed") {
    const read = readOutcomeOf({ reason, fetch, xNote, linkOnly });

    const retry = !isXPostGone(xNote) && offersReadRetry(read, digestSource) ? "paste" : null;

    return { status, reason: null, retry, digestOutcome: "none", digestFailure: null };
  }

  return { status, reason: null, retry: digestSource ? "digest" : "paste", ...digest };
}
