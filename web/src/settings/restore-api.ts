import type { z } from "zod";

import {
  RestoreErrorSchema,
  RestoreStatusSchema,
  StartedRestoreSchema,
} from "../../../src/core/contract/restore-contract.ts";
import type { RestoreErrorCode } from "../../../src/core/contract/restore-contract.ts";
import { call, callOk, del, parsedBody, parsedFrom, post, put, unexpected } from "../base/calls.ts";
import {
  DATABASE_WRITE_DEADLINE,
  RESTORE_START_DEADLINE,
  uploadDeadline,
} from "../base/write-deadlines.ts";

const ENDPOINT = "/api/restore";

export type Refused = Readonly<{ kind: "refused"; code: RestoreErrorCode }>;

export function fetchRestoreStatus(signal: AbortSignal) {
  return parsedFrom("GET", ENDPOINT, RestoreStatusSchema, { signal });
}

async function refusalOf(response: Response): Promise<Refused> {
  const { code } = await parsedBody(response, RestoreErrorSchema);

  if (code === undefined) throw new Error(`${ENDPOINT} refused without a code`);

  return { kind: "refused", code };
}

export async function createRestore(
  bytes: number,
  parts: number,
): Promise<Readonly<{ kind: "created" } & z.infer<typeof StartedRestoreSchema>> | Refused> {
  const response = await callOk(post(DATABASE_WRITE_DEADLINE), ENDPOINT, {
    json: { bytes, parts },
    tolerates: [409],
  });

  if (response.status === 409) return refusalOf(response);

  return { kind: "created", ...(await parsedBody(response, StartedRestoreSchema)) };
}

export type PartAnswer = Readonly<{ kind: "sent" }> | Readonly<{ kind: "proxy-limit" }> | Refused;

export async function sendPart(
  id: number,
  part: number,
  bytes: Readonly<Blob>,
): Promise<PartAnswer> {
  const response = await callOk(
    put(uploadDeadline(bytes.size)),
    `${ENDPOINT}/${String(id)}/parts/${String(part)}`,
    {
      bytes,
      tolerates: [409, 413],
    },
  );

  if (response.status === 413) return { kind: "proxy-limit" };

  return response.status === 409 ? refusalOf(response) : { kind: "sent" };
}

export async function startRestore(id: number): Promise<Readonly<{ kind: "started" }> | Refused> {
  const method = post(RESTORE_START_DEADLINE);
  const path = `${ENDPOINT}/${String(id)}/start`;
  const response = await call(method, path);

  if (response.ok) return { kind: "started" };

  if (response.status === 400 || response.status === 409) return refusalOf(response);

  throw unexpected(method, path, response.status);
}

export async function cancelRestore(id: number): Promise<void> {
  await callOk(del(DATABASE_WRITE_DEADLINE), `${ENDPOINT}/${String(id)}`, {
    tolerates: [404, 409],
  });
}

export async function resumeRestore(id: number): Promise<void> {
  await callOk(post(DATABASE_WRITE_DEADLINE), `${ENDPOINT}/${String(id)}/resume`, {
    tolerates: [400, 409],
  });
}
