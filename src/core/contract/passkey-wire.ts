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

const TransportsSchema = z.array(z.string().max(32)).max(10);

const CredentialFields = {
  id: EncodedSchema,
  rawId: EncodedSchema,
  type: z.literal("public-key"),
  clientExtensionResults: z.object({}),
};

export const PasskeyAnswerSchema = z.object({
  ...CredentialFields,
  response: z.object({
    clientDataJSON: EncodedSchema,
    authenticatorData: EncodedSchema,
    signature: EncodedSchema,
    userHandle: EncodedSchema.exactOptional(),
  }),
});

export const MadePasskeySchema = z.object({
  ...CredentialFields,
  response: z.object({
    clientDataJSON: EncodedSchema,
    attestationObject: EncodedSchema,
    transports: TransportsSchema.exactOptional(),
  }),
});

const KnownPasskeysSchema = z.array(
  z.object({
    id: EncodedSchema,
    type: z.literal("public-key"),
    transports: z.array(z.string()),
  }),
);

export const AskPasskeySchema = z.object({
  challenge: EncodedSchema,
  rpId: z.string(),
  timeout: z.int(),
  userVerification: z.literal("required"),
  allowCredentials: KnownPasskeysSchema,
});

export const MakePasskeySchema = z.object({
  challenge: EncodedSchema,
  timeout: z.int(),
  rp: z.object({ id: z.string(), name: z.string() }),
  user: z.object({ id: EncodedSchema, name: z.string(), displayName: z.string() }),
  pubKeyCredParams: z.array(z.object({ alg: z.int(), type: z.literal("public-key") })),
  attestation: z.literal("none"),
  excludeCredentials: KnownPasskeysSchema,
  authenticatorSelection: z.object({
    residentKey: z.literal("required"),
    requireResidentKey: z.literal(true),
    userVerification: z.enum(["required", "preferred"]),
  }),
});

export const RenamePasskeyRequestSchema = z.object({
  name: z.string().trim().min(1).max(PASSKEY_NAME_MAX),
});

export const PasskeySignInRequestSchema = z.object({
  challenge: EncodedSchema,
  credential: PasskeyAnswerSchema,
});

export const OwnerProofSchema = z
  .union([OwnerKeyProofSchema, z.object({ passkey: PasskeySignInRequestSchema })])
  .describe("The owner key, or a passkey of this address that answered `/api/passkeys/confirm`.");

export const OwnerProofRequestSchema = z.object({ proof: OwnerProofSchema });

export const ConfirmWithPasskeyRequestSchema = z.object({
  removes: z
    .int()
    .positive()
    .nullable()
    .describe("The passkey that the proof may remove, or null when the proof may add one."),
});

const QuietSchema = z
  .boolean()
  .describe(
    "Whether the browser makes the passkey by itself, right after a sign-in with the owner key. Only the owner key proves such an add.",
  );

export const AddPasskeyChallengeRequestSchema = OwnerProofRequestSchema.extend({
  quiet: QuietSchema,
});

export const AddPasskeyRequestSchema = OwnerProofRequestSchema.extend({
  quiet: QuietSchema,
  challenge: EncodedSchema,
  credential: MadePasskeySchema,
});

const PasskeySchema = z.object({
  id: z.int(),
  name: z.string(),
  origin: z.string(),
  createdAt: z.int(),
  credentialId: z.string(),
  aaguid: z.string().nullable(),
  deviceType: z.string().nullable(),
  backedUp: z.boolean().nullable(),
  lastUsedAt: z.int().nullable(),
});

const PasskeySiteSchema = z.object({ origin: z.string(), rpId: z.string(), userId: EncodedSchema });

export const PasskeyListSchema = z.object({
  sites: z
    .array(PasskeySiteSchema)
    .readonly()
    .describe("The addresses of this Instance at which a passkey can work, seen from this call."),
  passkeys: z.array(PasskeySchema).readonly(),
});

export type Passkey = z.infer<typeof PasskeySchema>;

export type PasskeyList = z.infer<typeof PasskeyListSchema>;

export type NewPasskey = z.infer<typeof AddPasskeyRequestSchema>;

export type PasskeySignIn = z.infer<typeof PasskeySignInRequestSchema>;

export type OwnerProof = z.infer<typeof OwnerProofSchema>;

export type AskPasskey = z.infer<typeof AskPasskeySchema>;

export type MakePasskey = z.infer<typeof MakePasskeySchema>;
