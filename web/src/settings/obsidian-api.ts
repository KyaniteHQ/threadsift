import { VaultResultSchema, VaultViewSchema } from "../../../src/core/contract/vault-contract.ts";
import type { VaultInput, VaultVerifyInput } from "../../../src/core/contract/vault-contract.ts";
import { del, parsedFrom, post } from "../base/calls.ts";
import { DATABASE_WRITE_DEADLINE_MS, VAULT_VERIFY_DEADLINE_MS } from "../base/write-deadlines.ts";
import { savedSetting } from "../data/setting-save.ts";

const ENDPOINT = "/api/settings/obsidian";

export function fetchObsidian(signal?: AbortSignal) {
  return parsedFrom("GET", ENDPOINT, VaultViewSchema, { signal });
}

export function saveObsidian(input: Readonly<VaultInput>) {
  return savedSetting(ENDPOINT, VaultResultSchema, input);
}

export function verifyObsidian(input: Readonly<VaultVerifyInput>) {
  return parsedFrom(post(VAULT_VERIFY_DEADLINE_MS), `${ENDPOINT}/verify`, VaultResultSchema, {
    json: input,
    signsOut: false,
  });
}

export function removeObsidian() {
  return parsedFrom(del(DATABASE_WRITE_DEADLINE_MS), ENDPOINT, VaultResultSchema);
}
