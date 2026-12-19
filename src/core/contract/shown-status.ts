import { z } from "zod";

import { DigestFailureSchema } from "./digest-failure.ts";
import type { DigestFailure } from "./digest-failure.ts";
import { FAILURE_REASONS } from "./item-contract.ts";
import type { DigestOutcome, ItemStatus } from "./item-contract.ts";
import { offersReadRetry, readOutcomeOf } from "./read-outcome.ts";
import type { ReadColumns } from "./read-outcome.ts";

const NO_DIGEST_ACTIVITY = { digestOutcome: z.literal("none"), digestFailure: z.null() };

const PENDING_DIGEST = { digestOutcome: z.literal("pending"), digestFailure: z.null() };

const FAILED_DIGEST = { digestOutcome: z.literal("failed"), digestFailure: DigestFailureSchema };

type DigestShown =
  | { readonly digestOutcome: "none" | "pending"; readonly digestFailure: null }
  | { readonly digestOutcome: "failed"; readonly digestFailure: DigestFailure };

export function shownDigest(outcome: DigestOutcome, failure: DigestFailure | null): DigestShown {
  if (outcome === "failed") {
    if (failure === null) throw new Error("A failed Digest comes with its failure");

    return { digestOutcome: outcome, digestFailure: failure };
  }

  if (failure !== null) throw new Error("A Digest that has not failed comes with no failure");

  return { digestOutcome: outcome, digestFailure: null };
}

export function withShownStatus<Fields extends Readonly<Record<string, z.ZodType>>>(
  base: z.ZodObject<Fields>,
) {
  const failed = base.extend({
    status: z.literal("failed"),
    reason: z.enum(FAILURE_REASONS),
    retry: z.literal("paste"),
  });
  const processing = base.extend({
    status: z.literal("processing"),
    reason: z.null(),
    retry: z.null(),
  });
  const ready = base.extend({ status: z.literal("ready"), reason: z.null() });

  return z.union([
    failed.extend(NO_DIGEST_ACTIVITY),
    failed.extend(PENDING_DIGEST),
    failed.extend(FAILED_DIGEST),
    processing.extend(NO_DIGEST_ACTIVITY),
    processing.extend(PENDING_DIGEST),
    processing.extend(FAILED_DIGEST),
    ready.extend({ retry: z.enum(["digest", "paste"]), ...FAILED_DIGEST }),
    ready.extend({ retry: z.literal("paste"), ...NO_DIGEST_ACTIVITY }),
    ready.extend({ retry: z.null(), ...NO_DIGEST_ACTIVITY }),
  ]);
}

type DigestOutcomeField = {
  readonly digestOutcome: z.ZodEnum<{ readonly [Outcome in DigestOutcome]: Outcome }>;
  readonly digestFailure: z.ZodNullable<
    z.ZodEnum<{ readonly [Failure in DigestFailure]: Failure }>
  >;
};

export type ShownStatus = z.infer<ReturnType<typeof withShownStatus<DigestOutcomeField>>>;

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

    return offersReadRetry(read, digestSource)
      ? { status, reason: null, retry: "paste", digestOutcome: "none", digestFailure: null }
      : { status, reason: null, retry: null, digestOutcome: "none", digestFailure: null };
  }

  return { status, reason: null, retry: digestSource ? "digest" : "paste", ...digest };
}
