import type { ZodType } from "zod";

import {
  XApiLimitsConflictSchema,
  XApiSaveResponseSchema,
  XApiSettingsViewSchema,
  XApiVerifyResultSchema,
} from "../../../src/core/contract/x-api-contract.ts";
import type { XApiLimitsWrite } from "../../../src/core/contract/x-api-contract.ts";
import { XSettingsViewSchema } from "../../../src/core/contract/x-settings-contract.ts";
import type { XReaderChoice } from "../../../src/core/contract/x-settings-contract.ts";
import { callOk, parsedBody, del, parsedFrom, post, put } from "../base/calls.ts";
import { callUnlessRestoring, isRestoring } from "../base/unavailable.ts";
import {
  DATABASE_WRITE_DEADLINE_MS,
  REQUEST_WRITE_DEADLINE_MS,
  PROBED_WRITE_DEADLINE_MS,
} from "../base/write-deadlines.ts";
import { savedSetting } from "../data/setting-save.ts";

const ENDPOINT = "/api/settings/x";
export const X_API_SETTINGS = "/api/settings/x-api";

export function readReader(signal?: AbortSignal) {
  return parsedFrom("GET", ENDPOINT, XSettingsViewSchema, { signal });
}

export function readSpend(signal?: AbortSignal) {
  return parsedFrom("GET", X_API_SETTINGS, XApiSettingsViewSchema, { signal });
}

export async function fetchXSettings(signal?: AbortSignal) {
  const [view, spend] = await Promise.all([readReader(signal), readSpend(signal)]);
  return { ...view, spend } as const;
}

export type XSectionView = Awaited<ReturnType<typeof fetchXSettings>>;

export function saveXReader(reader: XReaderChoice) {
  return parsedFrom(put(PROBED_WRITE_DEADLINE_MS), ENDPOINT, XSettingsViewSchema, {
    json: { reader },
  });
}

export function saveXToken(token: string) {
  return savedSetting(X_API_SETTINGS, XApiSaveResponseSchema, { token });
}

export function removeXToken() {
  return parsedFrom(del(DATABASE_WRITE_DEADLINE_MS), X_API_SETTINGS, XApiSettingsViewSchema);
}

export async function saveXLimits(limits: Readonly<XApiLimitsWrite>) {
  const response = await callOk(put(DATABASE_WRITE_DEADLINE_MS), `${X_API_SETTINGS}/limits`, {
    json: limits,
    tolerates: [409],
  });
  return response.status === 409
    ? parsedBody(response, XApiLimitsConflictSchema)
    : parsedBody(response, XApiSettingsViewSchema);
}

function postedTo<Parsed>(action: string, schema: ZodType<Parsed>) {
  return parsedFrom(post(REQUEST_WRITE_DEADLINE_MS), `${X_API_SETTINGS}/${action}`, schema);
}

export async function runXCheck() {
  const response = await callUnlessRestoring(
    post(REQUEST_WRITE_DEADLINE_MS),
    `${X_API_SETTINGS}/check`,
    { tolerates: [412] },
  );
  if (isRestoring(response)) return "restoring" as const;
  if (response.status === 412) return "library-changed" as const;
  return parsedBody(response, XApiSettingsViewSchema);
}

export function verifyXToken() {
  return postedTo("verify", XApiVerifyResultSchema);
}
