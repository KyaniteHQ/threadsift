import { TidyingsSchema, UndoneSchema } from "../../../src/core/contract/tidying-contract.ts";
import type { Tidying } from "../../../src/core/contract/tidying-contract.ts";
import { parsedFrom, post } from "../base/calls.ts";
import { DATABASE_WRITE_DEADLINE } from "../base/write-deadlines.ts";

const TIDYINGS_PATH = "/api/tidyings";

export async function fetchTidying(signal: AbortSignal): Promise<Tidying | null> {
  const { tidyings } = await parsedFrom("GET", TIDYINGS_PATH, TidyingsSchema, { signal });

  return tidyings[0] ?? null;
}

export async function undoTidying(id: number, database: string): Promise<number> {
  const undo = post(DATABASE_WRITE_DEADLINE);

  return (await parsedFrom(undo, `${TIDYINGS_PATH}/${id}/undo`, UndoneSchema, { database })).kept;
}
