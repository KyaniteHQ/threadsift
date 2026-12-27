import { BatchInvalidSchema, BatchResponseSchema } from "../../../src/core/contract/batch-wire.ts";
import { isTimeout } from "../../../src/core/contract/deadline.ts";
import { ImportStateSchema } from "../../../src/core/contract/import-contract.ts";
import type { ImportState } from "../../../src/core/contract/import-contract.ts";
import type { ImportRequest } from "../../../src/core/contract/import-list.ts";
import { call, parsedBody, parsedOrNull, post } from "../base/calls.ts";
import { RESTORING, isRestoring, unlessRestoring } from "../base/unavailable.ts";
import type { Restoring } from "../base/unavailable.ts";
import { IMPORT_BATCH_DEADLINE_MS } from "../base/write-deadlines.ts";

export interface Counts {
  readonly added: number;
  readonly known: number;
  readonly refused: number;
}

type Fault =
  | { readonly kind: "none" }
  | { readonly kind: "position" }
  | { readonly kind: "link"; readonly index: number };

export interface BatchRefusal {
  readonly kind: "rejected";
  readonly status: number;
  readonly fault: Fault;
}

type BatchAnswer =
  | { readonly kind: "saved"; readonly counts: Counts; readonly stored: string | null }
  | { readonly kind: "network" }
  | BatchRefusal
  | Restoring
  | { readonly kind: "unanswered" };

export const NO_COUNTS: Counts = { added: 0, known: 0, refused: 0 };

export function readImportState(
  name: string,
  signal: AbortSignal | undefined,
): Promise<ImportState | null> {
  return parsedOrNull("GET", `/api/imports/${name}`, ImportStateSchema, 404, { signal });
}

function countsOf(outcomes: ReadonlyArray<keyof Counts>): Counts {
  const tally = { added: 0, known: 0, refused: 0 };

  for (const outcome of outcomes) {
    tally[outcome] += 1;
  }

  return tally;
}

function faultOf(field: number | "import" | undefined, from: number): Fault {
  if (field === undefined) return { kind: "none" };

  return field === "import" ? { kind: "position" } : { kind: "link", index: from + field };
}

async function batchRefusal(response: Response, from: number): Promise<BatchRefusal> {
  const { status } = response;
  const body: unknown = status === 400 ? await response.json().catch(() => null) : null;

  return {
    kind: "rejected",
    status,
    fault: faultOf(BatchInvalidSchema.safeParse(body).data?.field, from),
  };
}

export async function postBatch(
  request: Readonly<ImportRequest>,
  from: number,
): Promise<BatchAnswer> {
  try {
    const response = await unlessRestoring(
      await call(post(IMPORT_BATCH_DEADLINE_MS), "/api/items/batch", { json: request }),
    );

    if (isRestoring(response)) return RESTORING;

    if (!response.ok) return await batchRefusal(response, from);

    const { results, import: stored } = await parsedBody(response, BatchResponseSchema);

    return {
      kind: "saved",
      counts: countsOf(results.map(({ outcome }) => outcome)),
      stored: stored?.cursor ?? null,
    };
  } catch (error) {
    return {
      kind: isTimeout(error) ? "unanswered" : "network",
    };
  }
}
