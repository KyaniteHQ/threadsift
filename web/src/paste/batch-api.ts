import type { z } from "zod";

import { BatchResponseSchema } from "../../../src/core/contract/batch-wire.ts";
import { isTimeout } from "../../../src/core/contract/deadline.ts";
import { batchOf } from "../../../src/core/contract/import-list.ts";
import { call, parsedBody, post } from "../base/calls.ts";
import { RESTORING, isRestoring, unlessRestoring } from "../base/unavailable.ts";
import type { Restoring } from "../base/unavailable.ts";
import { BATCH_DEADLINE } from "../base/write-deadlines.ts";

type Results = z.infer<typeof BatchResponseSchema>["results"];

export type BatchFailure =
  | { readonly kind: "rejected"; readonly status: number }
  | { readonly kind: "network" | "unanswered" }
  | Restoring;

export type BatchAnswer = { readonly kind: "saved"; readonly results: Results } | BatchFailure;

export async function postBatch(links: ReadonlyArray<string>): Promise<BatchAnswer> {
  try {
    const response = await unlessRestoring(
      await call(post(BATCH_DEADLINE), "/api/v1/items/batch", { json: batchOf(links) }),
    );

    if (isRestoring(response)) return RESTORING;

    if (!response.ok) return { kind: "rejected", status: response.status };

    const { results } = await parsedBody(response, BatchResponseSchema);

    return { kind: "saved", results };
  } catch (error) {
    return { kind: isTimeout(error) ? "unanswered" : "network" };
  }
}
