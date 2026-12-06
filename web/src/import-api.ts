import { BatchInvalidSchema, BatchResponseSchema } from "../../src/core/contract/batch-wire.ts";
import {
  type BatchImportState,
  BatchImportStateSchema,
} from "../../src/core/contract/import-contract.ts";
import type { ImportRequest } from "../../src/core/contract/import-list.ts";
import { call, parsedBody, parsedOrNull, post } from "./calls.ts";
import type { BatchRefusal, Fault } from "./import-run.ts";
import { RESTORING, type Restoring, isRestoring, unlessRestoring } from "./unavailable.ts";
import { IMPORT_BATCH_DEADLINE_MS } from "./write-deadlines.ts";

export interface Counts {
  readonly added: number;
  readonly known: number;
  readonly refused: number;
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
): Promise<BatchImportState | null> {
  return parsedOrNull("GET", `/api/imports/${name}`, BatchImportStateSchema, 404, { signal });
}

function countsOf(outcomes: readonly (keyof Counts)[]): Counts {
  const tally = { added: 0, known: 0, refused: 0 };

  for (const outcome of outcomes) {
    tally[outcome] += 1;
  }

  return tally;
}

function faultOf(
  field: number | "import" | undefined,
  links: ImportRequest["links"],
): Fault | undefined {
  if (field === undefined) return undefined;
  if (field === "import") return { kind: "position" };

  const link = links[field]?.url;

  return link === undefined ? undefined : { kind: "link", index: field, link };
}

async function batchRefusal(
  response: Response,
  links: ImportRequest["links"],
): Promise<BatchRefusal> {
  const { status } = response;
  const refusal = { kind: "rejected", status } as const;
  if (status !== 400) return refusal;
  const body: unknown = await response.json().catch(() => null);
  return { ...refusal, fault: faultOf(BatchInvalidSchema.safeParse(body).data?.field, links) };
}

export async function postBatch(request: Readonly<ImportRequest>): Promise<BatchAnswer> {
  try {
    const response = await unlessRestoring(
      await call(post(IMPORT_BATCH_DEADLINE_MS), "/api/items/batch", { json: request }),
    );

    if (isRestoring(response)) return RESTORING;

    if (!response.ok) return await batchRefusal(response, request.links);

    const { results, import: stored } = await parsedBody(response, BatchResponseSchema);

    return {
      kind: "saved",
      counts: countsOf(results.map(({ outcome }) => outcome)),
      stored: stored?.cursor ?? null,
    };
  } catch (error) {
    return {
      kind:
        error instanceof DOMException && error.name === "TimeoutError" ? "unanswered" : "network",
    };
  }
}
