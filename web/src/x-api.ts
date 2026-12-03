import {
  type XApiLimits,
  type XApiSettingsView,
  XApiSaveResponseSchema,
  XApiSettingsViewSchema,
  XApiVerifyResultSchema,
} from "../../src/core/contract/x-api-contract.ts";
import {
  type XReaderChoice,
  XSettingsViewSchema,
} from "../../src/core/contract/x-settings-contract.ts";
import { del, parsedFrom, post, put } from "./calls.ts";
import { savedSetting } from "./setting-save.ts";
import {
  DATABASE_WRITE_DEADLINE_MS,
  REQUEST_WRITE_DEADLINE_MS,
  PROBED_WRITE_DEADLINE_MS,
} from "./write-deadlines.ts";

const ENDPOINT = "/api/settings/x";
export const X_API_SETTINGS = "/api/settings/x-api";

function readReader(signal?: AbortSignal) {
  return parsedFrom("GET", ENDPOINT, XSettingsViewSchema, { signal });
}

export async function fetchXSettings(signal?: AbortSignal) {
  const [view, spend] = await Promise.all([
    readReader(signal),
    parsedFrom("GET", X_API_SETTINGS, XApiSettingsViewSchema, { signal }),
  ]);
  return { ...view, spend } as const;
}

export async function xSettingsAfterToken(spend: Readonly<XApiSettingsView>) {
  return { ...(await readReader()), spend } as const;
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

export function saveXLimits(limits: Readonly<XApiLimits>) {
  return savedSetting(`${X_API_SETTINGS}/limits`, XApiSettingsViewSchema, limits);
}

export function verifyXToken() {
  return parsedFrom(
    post(REQUEST_WRITE_DEADLINE_MS),
    `${X_API_SETTINGS}/verify`,
    XApiVerifyResultSchema,
  );
}
