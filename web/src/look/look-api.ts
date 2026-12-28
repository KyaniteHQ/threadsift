import { LookValuesSchema } from "../../../src/core/contract/look-contract.ts";
import type { LookValues } from "../../../src/core/contract/look-contract.ts";
import { askEarly, callOk, parsedFrom, patch, post } from "../base/calls.ts";
import { dropEarly } from "../base/early-reads.ts";
import { DATABASE_WRITE_DEADLINE } from "../base/write-deadlines.ts";

const PATH = "/api/settings/look";

export function readLook(signal: AbortSignal) {
  return parsedFrom("GET", PATH, LookValuesSchema, { signal });
}

export function askEarlyLook(database: string): void {
  askEarly(database, PATH);
}

export function dropEarlyLook(): void {
  dropEarly((path) => path === PATH);
}

export function initializeLook(json: LookValues, signal: AbortSignal) {
  return parsedFrom(post(DATABASE_WRITE_DEADLINE), PATH + "/initialize", LookValuesSchema, {
    json,
    signal,
  });
}

export function saveLook(json: LookValues, signal: AbortSignal) {
  return callOk(patch(DATABASE_WRITE_DEADLINE), PATH, { json, signal });
}
