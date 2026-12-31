import type { SealedCredentialState } from "../../../src/core/contract/sealed-credential.ts";
import { SECRET_INPUT_MAX } from "../../../src/core/contract/secret-input.ts";

export const TOKEN = {
  name: "token",
  type: "password",
  autoComplete: "off",
  required: true,
  maxLength: SECRET_INPUT_MAX,
} as const;

const SAVED = "A token is saved. Enter a new one to replace it.";

export function tokenHint(state: SealedCredentialState): string | undefined {
  return state === "saved" ? SAVED : undefined;
}

export function credentialOffers(state: SealedCredentialState) {
  return { check: state === "saved" ? "verify" : null, removable: state !== "none" } as const;
}
