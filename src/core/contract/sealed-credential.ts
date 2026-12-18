import { z } from "zod";

export const SEALED_CREDENTIAL_STATES = ["no-sealing-key", "none", "saved", "unreadable"] as const;

export const SealedCredentialStateSchema = z.enum(SEALED_CREDENTIAL_STATES);

export const UnsealedCredentialStateSchema = SealedCredentialStateSchema.extract([
  "no-sealing-key",
  "none",
]);

export type SealedCredentialState = z.infer<typeof SealedCredentialStateSchema>;

export function holdsCredential(state: SealedCredentialState): boolean {
  return state === "saved" || state === "unreadable";
}
