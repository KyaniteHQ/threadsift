import type { z } from "zod";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { MadePasskeySchema, PasskeyAnswerSchema } from "../../../src/core/contract/passkey-wire.ts";

type Waiting = "autofill" | "quiet-add";

const QUIET_ADD_MS = 30_000;

let waiting: { readonly kind: Waiting; readonly controller: AbortController } | null = null;

export function supportsPasskeys(): boolean {
  return (
    "PublicKeyCredential" in window &&
    "parseCreationOptionsFromJSON" in PublicKeyCredential &&
    "parseRequestOptionsFromJSON" in PublicKeyCredential
  );
}

export async function browserCan(
  capability: "conditionalGet" | "conditionalCreate" | "passkeyPlatformAuthenticator",
): Promise<boolean> {
  if (!supportsPasskeys() || !("getClientCapabilities" in PublicKeyCredential)) return false;

  try {
    return (await PublicKeyCredential.getClientCapabilities())[capability] === true;
  } catch {
    return false;
  }
}

export function stopWaiting(kind?: Waiting): void {
  if (waiting === null || (kind !== undefined && waiting.kind !== kind)) return;

  waiting.controller.abort();
  waiting = null;
}

function waitAs(kind: Waiting | undefined): AbortSignal | undefined {
  stopWaiting();
  if (kind === undefined) return undefined;

  const controller = new AbortController();
  waiting = { kind, controller };

  return kind === "autofill"
    ? controller.signal
    : AbortSignal.any([controller.signal, AbortSignal.timeout(QUIET_ADD_MS)]);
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

function backgroundOptions(kind: Waiting | undefined) {
  const signal = waitAs(kind);

  return signal === undefined ? {} : { signal, mediation: "conditional" as const };
}

export function askDevice(options: PublicKeyCredentialRequestOptionsJSON, kind?: "autofill") {
  const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(options);

  const background = backgroundOptions(kind);

  return answered(
    () => navigator.credentials.get({ publicKey, ...background }),
    PasskeyAnswerSchema,
  );
}

export function makeOnDevice(options: PublicKeyCredentialCreationOptionsJSON, kind?: "quiet-add") {
  const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(options);

  const background = backgroundOptions(kind);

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
