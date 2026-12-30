import { BatchResponseSchema } from "../../../src/core/contract/batch-wire.ts";
import { isTimeout } from "../../../src/core/contract/deadline.ts";
import { ImportStateSchema } from "../../../src/core/contract/import-contract.ts";
import type { ImportState } from "../../../src/core/contract/import-contract.ts";
import type { ImportRequest } from "../../../src/core/contract/import-list.ts";
import { call, parsedBody, parsedOrNull, post } from "../base/calls.ts";
import { RESTORING, isRestoring, unlessRestoring } from "../base/unavailable.ts";
import type { Restoring } from "../base/unavailable.ts";
import { BATCH_DEADLINE } from "../base/write-deadlines.ts";

export interface Counts {
  readonly added: number;
  readonly known: number;
  readonly unopened: number;
  readonly refused: number;
}

export interface BatchRefusal {
  readonly kind: "rejected";
  readonly status: number;
}

type BatchAnswer =
  | { readonly kind: "saved"; readonly counts: Counts; readonly stored: string | null }
  | { readonly kind: "network" }
  | { readonly kind: "unanswered" }
  | BatchRefusal
  | Restoring;

export const NO_COUNTS: Counts = { added: 0, known: 0, unopened: 0, refused: 0 };

export function readImportState(
  name: string,
  signal: AbortSignal | undefined,
): Promise<ImportState | null> {
  return parsedOrNull("GET", `/api/imports/${name}`, ImportStateSchema, 404, { signal });
}

export async function postBatch(request: Readonly<ImportRequest>): Promise<BatchAnswer> {
  try {
    const response = await unlessRestoring(
      await call(post(BATCH_DEADLINE), "/api/items/batch", { json: request }),
    );

    if (isRestoring(response)) return RESTORING;

    if (!response.ok) return { kind: "rejected", status: response.status };

    const { results, import: stored } = await parsedBody(response, BatchResponseSchema);
    const counts = { ...NO_COUNTS };

    for (const { outcome, code } of results) {
      counts[code === undefined ? outcome : "unopened"] += 1;
    }

    return { kind: "saved", counts, stored: stored?.cursor ?? null };
  } catch (error) {
    return { kind: isTimeout(error) ? "unanswered" : "network" };
  }
}
