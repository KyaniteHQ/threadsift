import { z } from "zod";

export const SealedCredentialStateSchema = z.enum([
  "no-sealing-key",
  "none",
  "saved",
  "unreadable",
]);

export const UnsealedCredentialStateSchema = SealedCredentialStateSchema.extract([
  "no-sealing-key",
  "none",
]);

export type SealedCredentialState = z.infer<typeof SealedCredentialStateSchema>;
