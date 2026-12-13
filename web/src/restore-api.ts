import {
  RestoreErrorSchema,
  RestoreStatusSchema,
  StartedRestoreSchema,
} from "../../src/core/contract/restore-contract.ts";
import type { RestoreErrorCode } from "../../src/core/contract/restore-contract.ts";
import {
  NO_DEADLINE,
  call,
  callOk,
  del,
  parsedBody,
  parsedFrom,
  post,
  put,
  unexpected,
} from "./calls.ts";
import type { Method } from "./calls.ts";
import { DATABASE_WRITE_DEADLINE_MS } from "./write-deadlines.ts";

const ENDPOINT = "/api/restore";

export type Refused = Readonly<{ kind: "refused"; code: RestoreErrorCode }>;

export const LOST = { kind: "lost" } as const;

export type Lost = typeof LOST;

const ANSWERED = { kind: "answered" } as const;

export type ControlAnswer = typeof ANSWERED | Lost;

function answerOf(method: Method, path: string): Promise<Response | null> {
  return call(method, path).catch(() => null);
}

export function fetchRestoreStatus(signal?: AbortSignal) {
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
): Promise<Readonly<{ kind: "created"; id: number; partBytes: number }> | Refused> {
  const response = await callOk(post(DATABASE_WRITE_DEADLINE_MS), ENDPOINT, {
    json: { bytes, parts },
    tolerates: [409],
  });

  if (response.status === 409) return refusalOf(response);

  return { kind: "created", ...(await parsedBody(response, StartedRestoreSchema)) };
}

export async function sendPart(
  id: number,
  part: number,
  bytes: Readonly<Blob>,
): Promise<Readonly<{ kind: "sent" }> | Refused> {
  const response = await callOk(
    put(NO_DEADLINE),
    `${ENDPOINT}/${String(id)}/parts/${String(part)}`,
    {
      bytes,
      tolerates: [409],
    },
  );

  return response.status === 409 ? refusalOf(response) : { kind: "sent" };
}

export async function startRestore(
  id: number,
): Promise<Readonly<{ kind: "started" }> | Refused | Lost> {
  const method = post(NO_DEADLINE);
  const path = `${ENDPOINT}/${String(id)}/start`;
  const response = await answerOf(method, path);

  if (response === null) return LOST;

  if (response.ok) return { kind: "started" };

  if (response.status === 400 || response.status === 409) return refusalOf(response);

  throw unexpected(method, path, response.status);
}

async function control(
  method: Method,
  path: string,
  tolerates: ReadonlyArray<number>,
): Promise<ControlAnswer> {
  const response = await answerOf(method, path);

  if (response === null) return LOST;

  if (!response.ok && !tolerates.includes(response.status)) {
    throw unexpected(method, path, response.status);
  }

  return ANSWERED;
}

export function cancelRestore(id: number): Promise<ControlAnswer> {
  return control(del(DATABASE_WRITE_DEADLINE_MS), `${ENDPOINT}/${String(id)}`, [404, 409]);
}

export function resumeRestore(id: number): Promise<ControlAnswer> {
  return control(post(DATABASE_WRITE_DEADLINE_MS), `${ENDPOINT}/${String(id)}/resume`, [400, 409]);
}
