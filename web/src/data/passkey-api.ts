import {
  WebAuthnError,
  bufferToBase64URLString,
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";

import {
  AddPasskeyChallengeSchema,
  AddPasskeyRequestSchema,
  PASSKEY_ALGORITHMS,
  PASSKEY_CHALLENGE_MS,
  PasskeyChallengeSchema,
  PasskeyListSchema,
  PasskeyNameSchema,
  PasskeySignInRequestSchema,
} from "../../../src/core/contract/passkey-wire.ts";
import { del, parsedFrom } from "../base/calls.ts";
import { DATABASE_WRITE_DEADLINE } from "../base/write-deadlines.ts";
import { askAccess, noContentAnswer } from "./access-api.ts";

const USER_ID_BYTES = 32;

export const passkeysSupported = () => typeof PublicKeyCredential === "function";

async function fromDevice<Credential>(ask: () => Promise<Credential>) {
  try {
    return { kind: "made", credential: await ask() } as const;
  } catch (error) {
    const already =
      error instanceof WebAuthnError && error.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED";

    return { kind: already ? "already" : "stopped" } as const;
  }
}

export async function signInWithPasskey() {
  const asked = await askAccess("/api/login/passkey/challenge", {}, async (response) => ({
    kind: "asked" as const,
    ...PasskeyChallengeSchema.parse(await response.json()),
  }));
  if (asked.kind !== "asked") return asked;

  const { challenge } = asked;
  const answer = await fromDevice(() =>
    startAuthentication({
      optionsJSON: { challenge, timeout: PASSKEY_CHALLENGE_MS, userVerification: "required" },
    }),
  );
  if (answer.kind !== "made") return answer;

  return askAccess(
    "/api/login/passkey",
    PasskeySignInRequestSchema.parse({ challenge, credential: answer.credential }),
    noContentAnswer,
  );
}

function newPasskeyOf(label: string, challenge: string, known: ReadonlyArray<string>) {
  const userId = crypto.getRandomValues(new Uint8Array(USER_ID_BYTES));

  return startRegistration({
    optionsJSON: {
      challenge,
      timeout: PASSKEY_CHALLENGE_MS,
      rp: { name: "Threadsift" },
      user: { id: bufferToBase64URLString(userId.buffer), name: label, displayName: label },
      pubKeyCredParams: PASSKEY_ALGORITHMS.map((alg) => ({ alg, type: "public-key" as const })),
      attestation: "none",
      excludeCredentials: known.map((id) => ({ id, type: "public-key" as const })),
      authenticatorSelection: {
        residentKey: "required",
        requireResidentKey: true,
        userVerification: "required",
      },
    },
  });
}

export async function addPasskey(typedName: string, currentKey: string) {
  const name = PasskeyNameSchema.safeParse(typedName);
  if (!name.success) return { kind: "name-wrong" } as const;

  const asked = await askAccess(
    "/api/passkeys/challenge",
    { currentKey },
    async (response) => ({
      kind: "asked" as const,
      ...AddPasskeyChallengeSchema.parse(await response.json()),
    }),
    { signsOut: true },
  );
  if (asked.kind === "failed") return { kind: "not-asked" } as const;
  if (asked.kind !== "asked") return asked;

  const { challenge, known } = asked;
  const answer = await fromDevice(() =>
    newPasskeyOf(`${name.data} (${location.host})`, challenge, known),
  );
  if (answer.kind !== "made") return answer;

  return askAccess(
    "/api/passkeys",
    AddPasskeyRequestSchema.parse({
      name: name.data,
      currentKey,
      challenge,
      credential: answer.credential,
    }),
    noContentAnswer,
    { signsOut: true },
  );
}

export function fetchPasskeys(signal?: AbortSignal) {
  return parsedFrom("GET", "/api/passkeys", PasskeyListSchema, { signal });
}

export function removePasskey(id: number, currentKey: string) {
  return askAccess(`/api/passkeys/${id}`, { currentKey }, noContentAnswer, {
    method: del(DATABASE_WRITE_DEADLINE),
    signsOut: true,
  });
}
