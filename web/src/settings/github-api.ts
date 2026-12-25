import {
  GithubSaveResponseSchema,
  GithubSettingsViewSchema,
  GithubVerifyResultSchema,
} from "../../../src/core/contract/github-contract.ts";
import type { GithubTokenInput } from "../../../src/core/contract/github-contract.ts";
import { del, parsedFrom, post } from "../base/calls.ts";
import { DATABASE_WRITE_DEADLINE_MS, HOP_WRITE_DEADLINE_MS } from "../base/write-deadlines.ts";
import { savedSetting } from "../data/setting-save.ts";

const ENDPOINT = "/api/settings/github";

export function fetchGithubSettings(signal?: AbortSignal) {
  return parsedFrom("GET", ENDPOINT, GithubSettingsViewSchema, { signal });
}

export function saveGithubToken(input: Readonly<GithubTokenInput>) {
  return savedSetting(ENDPOINT, GithubSaveResponseSchema, input);
}

export function removeGithubToken() {
  return parsedFrom(del(DATABASE_WRITE_DEADLINE_MS), ENDPOINT, GithubSettingsViewSchema);
}

export function verifyGithubToken() {
  return parsedFrom(post(HOP_WRITE_DEADLINE_MS), `${ENDPOINT}/verify`, GithubVerifyResultSchema);
}
