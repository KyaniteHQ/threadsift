import { knownLook, LookRecord } from "../../../src/core/contract/look-contract.ts";
import type { LookValues } from "../../../src/core/contract/look-contract.ts";
import { askEarly, callOk, parsedFrom, patch, post } from "../base/calls.ts";
import { dropEarly } from "../base/early-reads.ts";
import { DATABASE_WRITE_DEADLINE } from "../base/write-deadlines.ts";

export const LOOK_PATH = "/api/settings/look";
const Answer = LookRecord.transform(knownLook);

export function readLook(signal: AbortSignal) {
  return parsedFrom("GET", LOOK_PATH, LookRecord, { signal });
}

export function askEarlyLook(database: string): void {
  askEarly(database, LOOK_PATH);
}

export function dropEarlyLook(): void {
  dropEarly((path) => path === LOOK_PATH);
}

export function initializeLook(json: LookValues, signal: AbortSignal) {
  return parsedFrom(post(DATABASE_WRITE_DEADLINE), LOOK_PATH + "/initialize", Answer, {
    json,
    signal,
  });
}

export function saveLook(json: LookValues, signal: AbortSignal) {
  return callOk(patch(DATABASE_WRITE_DEADLINE), LOOK_PATH, { json, signal });
}
