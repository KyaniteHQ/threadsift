import type { Scope } from "../../../src/core/contract/agent-token-contract.ts";
import { SETTINGS } from "./access-text.ts";

export const SCOPE_LABELS = {
  read: SETTINGS.scopeRead,
  add: SETTINGS.scopeAdd,
  digest: SETTINGS.scopeDigest,
  delete: SETTINGS.scopeDelete,
  reddit: SETTINGS.scopeReddit,
} as const satisfies Readonly<Record<Scope, string>>;

export function scopeList(scopes: ReadonlyArray<Scope>): string {
  return scopes.map((scope) => SCOPE_LABELS[scope]).join(", ");
}
