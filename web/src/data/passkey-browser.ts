import type { z } from "zod";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { MadePasskeySchema, PasskeyAnswerSchema } from "../../../src/core/contract/passkey-wire.ts";

const QUIET_ADD_MS = 30_000;

let waiting: AbortController | null = null;

export function supportsPasskeys(): boolean {
  return (
    "PublicKeyCredential" in window &&
    "parseCreationOptionsFromJSON" in PublicKeyCredential &&
    "parseRequestOptionsFromJSON" in PublicKeyCredential
  );
}

export async function browserCan(
  capability: "conditionalGet" | "conditionalCreate" | "passkeyPlatformAuthenticator",
): Promise<boolean | undefined> {
  if (!supportsPasskeys() || !("getClientCapabilities" in PublicKeyCredential)) return undefined;

  try {
    return (await PublicKeyCredential.getClientCapabilities())[capability];
  } catch {
    return undefined;
  }
}

function backgroundOptions(until: AbortSignal | undefined) {
  waiting?.abort();
  waiting = until === undefined ? null : new AbortController();

  return waiting === null || until === undefined
    ? {}
    : { signal: AbortSignal.any([waiting.signal, until]), mediation: "conditional" as const };
}

async function answered<Answer>(ask: () => Promise<Credential | null>, answer: z.ZodType<Answer>) {
  try {
    const credential = await ask();

    return credential instanceof PublicKeyCredential
      ? ({ kind: "made", credential: answer.parse(credential.toJSON()) } as const)
      : ({ kind: "stopped" } as const);
  } catch (error) {
    const already = error instanceof DOMException && error.name === "InvalidStateError";

    return { kind: already ? "already" : "stopped" } as const;
  }
}

export function askDevice(options: PublicKeyCredentialRequestOptionsJSON, autofill?: AbortSignal) {
  const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(options);
  const background = backgroundOptions(autofill);

  return answered(
    () => navigator.credentials.get({ publicKey, ...background }),
    PasskeyAnswerSchema,
  );
}

export function makeOnDevice(options: PublicKeyCredentialCreationOptionsJSON, quiet: boolean) {
  const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(options);
  const background = backgroundOptions(quiet ? AbortSignal.timeout(QUIET_ADD_MS) : undefined);

  return answered(
    () => navigator.credentials.create({ publicKey, ...background }),
    MadePasskeySchema,
  );
}

async function signalled(send: () => Promise<void>): Promise<void> {
  await send().catch(NOTHING);
}

export async function forgetPasskey(rpId: string, credentialId: string): Promise<void> {
  if (!supportsPasskeys() || !("signalUnknownCredential" in PublicKeyCredential)) return;

  await signalled(() => PublicKeyCredential.signalUnknownCredential({ rpId, credentialId }));
}

export async function keepOnlyPasskeys(
  site: Readonly<{ rpId: string; userId: string }>,
  allAcceptedCredentialIds: Array<string>,
): Promise<void> {
  if (!supportsPasskeys() || !("signalAllAcceptedCredentials" in PublicKeyCredential)) return;
  const { rpId, userId } = site;

  await signalled(() =>
    PublicKeyCredential.signalAllAcceptedCredentials({ rpId, userId, allAcceptedCredentialIds }),
  );
}
