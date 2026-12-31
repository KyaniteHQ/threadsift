import { TidyingsSchema, UndoneSchema } from "../../../src/core/contract/tidying-contract.ts";
import type { Tidying } from "../../../src/core/contract/tidying-contract.ts";
import { parsedFrom, post } from "../base/calls.ts";
import { DATABASE_WRITE_DEADLINE } from "../base/write-deadlines.ts";

export const TIDYINGS_PATH = "/api/tidyings";

export async function fetchTidyings(signal: AbortSignal): Promise<ReadonlyArray<Tidying>> {
  return (await parsedFrom("GET", TIDYINGS_PATH, TidyingsSchema, { signal })).tidyings;
}

export async function undoTidying(id: number, database: string): Promise<number> {
  const undo = post(DATABASE_WRITE_DEADLINE);

  return (await parsedFrom(undo, `${TIDYINGS_PATH}/${id}/undo`, UndoneSchema, { database })).kept;
}
