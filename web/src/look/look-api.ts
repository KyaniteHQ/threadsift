import { knownLook, LookRecord } from "../../../src/core/contract/look-contract.ts";
import type { LookValues } from "../../../src/core/contract/look-contract.ts";
import { callOk, parsedFrom, patch, post } from "../base/calls.ts";
import { DATABASE_WRITE_DEADLINE_MS } from "../base/write-deadlines.ts";

const PATH = "/api/settings/look";
const Answer = LookRecord.transform(knownLook);

export function readLook(signal: AbortSignal) {
  return parsedFrom("GET", PATH, LookRecord, { signal });
}

export function initializeLook(json: LookValues, signal: AbortSignal) {
  return parsedFrom(post(DATABASE_WRITE_DEADLINE_MS), PATH + "/initialize", Answer, {
    json,
    signal,
  });
}

export function saveLook(json: LookValues, signal: AbortSignal) {
  return callOk(patch(DATABASE_WRITE_DEADLINE_MS), PATH, { json, signal });
}
