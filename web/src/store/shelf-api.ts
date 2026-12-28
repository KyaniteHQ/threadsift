import {
  OlderSwapResponseSchema,
  SHELF_WITHOUT_MAX,
  ShelfResponseSchema,
} from "../../../src/core/contract/shelf-contract.ts";
import type { OlderSwapRequest, ShelfItem } from "../../../src/core/contract/shelf-contract.ts";
import { callOk, parsedBody, post } from "../base/calls.ts";
import { callUnlessRestoring, isRestoring } from "../base/unavailable.ts";
import type { Restoring } from "../base/unavailable.ts";
import { DATABASE_WRITE_DEADLINE } from "../base/write-deadlines.ts";
import { rememberedItem } from "./remembered-item.ts";
import type { ShelfAnswer } from "./shelf.ts";

const SHELF_PATH = "/api/shelf";

export function shelfPath(database: string, deleting: ReadonlyArray<number>): string {
  const reading = rememberedItem(database);
  const query = new URLSearchParams([
    ...(reading === null ? [] : [["reading", String(reading)]]),
    ...(deleting.length === 0 ? [] : [["without", deleting.slice(0, SHELF_WITHOUT_MAX).join(",")]]),
  ]);

  return query.size === 0 ? SHELF_PATH : `${SHELF_PATH}?${query.toString()}`;
}

export async function readShelf(
  database: string,
  deleting: ReadonlyArray<number>,
  signal: AbortSignal,
): Promise<ShelfAnswer> {
  const path = shelfPath(database, deleting);
  const response = await callOk("GET", path, { signal, database, tolerates: [404, 412] });

  if (response.status === 404) return { kind: "no-route" };

  if (response.status === 412) return { kind: "library-changed" };

  return { kind: "read", shelf: await parsedBody(response, ShelfResponseSchema) };
}

export async function swapOlder(
  database: string,
  request: Readonly<OlderSwapRequest>,
): Promise<ShelfItem | Restoring> {
  const answer = await callUnlessRestoring(post(DATABASE_WRITE_DEADLINE), `${SHELF_PATH}/older`, {
    json: request,
    database,
  });
  if (isRestoring(answer)) return answer;

  const { older } = await parsedBody(answer, OlderSwapResponseSchema);

  return older;
}
