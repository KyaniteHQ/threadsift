import { z } from "zod";

import { OwnerKeyProofSchema } from "./access-wire.ts";
import { MINUTE_MS } from "./time-units.ts";

export const PASSKEY_NAME_MAX = 80;

export const PASSKEY_CHALLENGE_MINUTES = 5;

export const PASSKEY_CHALLENGE_MS = PASSKEY_CHALLENGE_MINUTES * MINUTE_MS;

const EDDSA = -8;
const ES256 = -7;
const RS256 = -257;

export const PASSKEY_ALGORITHMS = [EDDSA, ES256, RS256];

const EncodedSchema = z.base64url().min(1);

const CredentialFields = {
  id: EncodedSchema,
  rawId: EncodedSchema,
  type: z.literal("public-key"),
  clientExtensionResults: z.object({}),
};

export const PasskeyChallengeSchema = z.object({ challenge: EncodedSchema });

export const AddPasskeyChallengeSchema = PasskeyChallengeSchema.extend({
  known: z.array(EncodedSchema).readonly(),
});

export const PasskeyNameSchema = z.string().trim().min(1).max(PASSKEY_NAME_MAX);

export const AddPasskeyRequestSchema = OwnerKeyProofSchema.extend({
  name: PasskeyNameSchema,
  challenge: EncodedSchema,
  credential: z.object({
    ...CredentialFields,
    response: z.object({ clientDataJSON: EncodedSchema, attestationObject: EncodedSchema }),
  }),
});

export const PasskeySignInRequestSchema = z.object({
  challenge: EncodedSchema,
  credential: z.object({
    ...CredentialFields,
    response: z.object({
      clientDataJSON: EncodedSchema,
      authenticatorData: EncodedSchema,
      signature: EncodedSchema,
    }),
  }),
});

const PasskeySchema = z.object({
  id: z.int(),
  name: z.string(),
  origin: z.string(),
  createdAt: z.int(),
});

export const PasskeyListSchema = z.object({
  usable: z.boolean(),
  passkeys: z.array(PasskeySchema).readonly(),
});

export type PasskeyList = z.infer<typeof PasskeyListSchema>;

export type NewPasskey = z.infer<typeof AddPasskeyRequestSchema>;

export type PasskeySignIn = z.infer<typeof PasskeySignInRequestSchema>;
