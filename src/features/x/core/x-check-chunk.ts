import { X_API_POST_MICROS } from "../../../core/contract/x-api-contract.ts";
import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import { utcDayOf } from "./x-api-spend.ts";
import { loadXApi } from "./x-api-token.ts";
import { LOOKUP_IDS, lookedUp } from "./x-check-lookup.ts";
import { wireOf } from "./x-check-ports.ts";
import type { CheckPorts } from "./x-check-ports.ts";
import { checkReleased, checkReserved, checkRoomOn } from "./x-check-spend.ts";

export const LOOKUP_RESERVE_MS = 15_000;

export type Chunked =
  | {
      readonly kind: "looked";
      readonly chunk: ReadonlyArray<string>;
      readonly absent: ReadonlyArray<string>;
    }
  | { readonly kind: "failed"; readonly reason: XCheckFailure };

export async function lookedChunk(
  ports: Readonly<CheckPorts>,
  rest: ReadonlyArray<string>,
): Promise<Chunked> {
  const { db } = ports;
  const { auth, limits } = await loadXApi(ports);

  if (auth.kind !== "token") {
    return { kind: "failed", reason: auth.kind === "none" ? "not-configured" : "secret-missing" };
  }

  const day = utcDayOf(Date.now());
  const room = await checkRoomOn(db, day, limits.checkLimitMicros);
  const chunk = rest.slice(0, Math.min(LOOKUP_IDS, Math.floor(room / X_API_POST_MICROS)));
  const reservedMicros = chunk.length * X_API_POST_MICROS;

  if (
    chunk.length === 0 ||
    !(await checkReserved(db, day, reservedMicros, limits.checkLimitMicros))
  ) {
    return { kind: "failed", reason: "over-limit" };
  }

  const looked = await lookedUp(wireOf(ports, auth.token, LOOKUP_RESERVE_MS), chunk);

  await checkReleased(db, day, Math.max(0, reservedMicros - looked.chargedMicros));

  return looked.kind === "failed"
    ? { kind: "failed", reason: looked.reason }
    : { kind: "looked", chunk, absent: looked.absent };
}
