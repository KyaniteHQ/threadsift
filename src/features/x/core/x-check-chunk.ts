import { REQUEST_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { X_API_POST_MICROS } from "../../../core/contract/x-api-contract.ts";
import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import { bestEffort } from "../../../core/kernel/failure-log.ts";
import { utcDayOf } from "./x-api-spend.ts";
import { loadXApi } from "./x-api-token.ts";
import { LeaseLost } from "./x-check-lease.ts";
import type { CheckLease } from "./x-check-lease.ts";
import { LOOKUP_IDS, lookedUp } from "./x-check-lookup.ts";
import type { Looked } from "./x-check-lookup.ts";
import { wireOf } from "./x-check-ports.ts";
import type { CheckPorts } from "./x-check-ports.ts";
import { checkReleased, checkReserved, checkRoomOn } from "./x-check-spend.ts";
import type { Wire } from "./x-check-wire.ts";

export const LOOKUP_RESERVE_MS = REQUEST_DEADLINE_MS;

type Chunked =
  | {
      readonly kind: "looked";
      readonly chunk: ReadonlyArray<string>;
      readonly absent: ReadonlyArray<string>;
    }
  | { readonly kind: "failed"; readonly reason: XCheckFailure };

async function lookedOrReleased(
  wire: Readonly<Wire>,
  chunk: ReadonlyArray<string>,
  release: () => Promise<void>,
): Promise<Looked> {
  try {
    return await lookedUp(wire, chunk);
  } catch (error) {
    await bestEffort({ event: "x-check-reservation-not-released", fields: {} }, release);

    throw error;
  }
}

export async function lookedChunk(
  ports: Readonly<CheckPorts>,
  rest: ReadonlyArray<string>,
  lease: Readonly<CheckLease>,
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

  if (chunk.length === 0) return { kind: "failed", reason: "over-limit" };

  const reserving = await checkReserved(db, day, reservedMicros, limits.checkLimitMicros, lease);

  if (reserving === "lost") throw new LeaseLost();

  if (reserving === "over-limit") return { kind: "failed", reason: "over-limit" };

  const looked = await lookedOrReleased(
    wireOf(ports, auth.token, lease, LOOKUP_RESERVE_MS),
    chunk,
    () => checkReleased(db, day, reservedMicros),
  );

  await checkReleased(db, day, Math.max(0, reservedMicros - looked.chargedMicros));

  return looked.kind === "failed"
    ? { kind: "failed", reason: looked.reason }
    : { kind: "looked", chunk, absent: looked.absent };
}
