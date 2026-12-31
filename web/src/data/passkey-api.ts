import {
  AskPasskeySchema,
  MakePasskeySchema,
  PasskeyListSchema,
} from "../../../src/core/contract/passkey-wire.ts";
import type {
  OwnerProof,
  Passkey,
  PasskeyList,
  PasskeySignIn,
} from "../../../src/core/contract/passkey-wire.ts";
import { del, parsedFrom, patch } from "../base/calls.ts";
import { DATABASE_WRITE_DEADLINE } from "../base/write-deadlines.ts";
import { askAccess, noContentAnswer } from "./access-api.ts";
import {
  askDevice,
  browserCan,
  forgetPasskey,
  keepOnlyPasskeys,
  makeOnDevice,
} from "./passkey-browser.ts";

export type OwnerSays = { readonly currentKey: string } | "with-passkey";

let adding = 0;
let addsSeen = 0;

export function siteHere({ sites }: PasskeyList) {
  return sites.find(({ origin }) => origin === location.origin);
}

export async function fetchPasskeys(signal?: AbortSignal): Promise<PasskeyList> {
  const before = addsSeen;
  const list = await parsedFrom("GET", "/api/passkeys", PasskeyListSchema, { signal });
  const site = siteHere(list);
  if (site !== undefined && adding === 0 && before === addsSeen) {
    const here = list.passkeys.filter(({ origin }) => origin === site.origin);
    void keepOnlyPasskeys(
      site,
      here.map(({ credentialId }) => credentialId),
    );
  }

  return list;
}

const askedOf = async (response: Response) => ({
  kind: "asked" as const,
  options: AskPasskeySchema.parse(await response.json()),
});

async function answerFrom(
  asked: Awaited<ReturnType<typeof askedOf>>,
  autofill?: AbortSignal,
): Promise<
  | Extract<Awaited<ReturnType<typeof askDevice>>, { kind: "already" | "stopped" }>
  | { readonly kind: "made"; readonly answer: PasskeySignIn }
> {
  const { options } = asked;
  if (autofill?.aborted === true) return { kind: "stopped" };
  const made = await askDevice(options, autofill);
  if (made.kind !== "made") return made;
  const { challenge } = options;

  return {
    kind: "made",
    answer: { challenge, credential: made.credential },
  };
}

export async function signInWithPasskey(autofill?: AbortSignal) {
  const asked = await askAccess("/api/login/passkey/challenge", {}, askedOf);
  if (asked.kind === "failed") return { kind: "not-asked" } as const;
  if (asked.kind !== "asked") return asked;
  const made = await answerFrom(asked, autofill);
  if (made.kind !== "made") return made;

  const result = await askAccess("/api/login/passkey", made.answer, noContentAnswer);
  if (result.kind === "passkey-removed") {
    await forgetPasskey(asked.options.rpId, made.answer.credential.id);
  }

  return result;
}

async function proofOf(owner: OwnerSays, removes: number | null) {
  if (owner !== "with-passkey") return { kind: "proven", proof: owner } as const;

  const asked = await askAccess("/api/passkeys/confirm", { removes }, askedOf, { signsOut: true });
  if (asked.kind === "failed") return { kind: "not-asked" } as const;
  if (asked.kind !== "asked") return asked;
  const made = await answerFrom(asked);

  return made.kind === "made"
    ? ({ kind: "proven", proof: { passkey: made.answer } } as const)
    : ({ kind: "stopped" } as const);
}

async function isListed(id: string): Promise<boolean> {
  try {
    return (await fetchPasskeys()).passkeys.some(({ credentialId }) => credentialId === id);
  } catch {
    return false;
  }
}

async function makeAndStore(proof: OwnerProof, quiet: boolean) {
  const signsOut = { signsOut: !quiet };
  const asked = await askAccess(
    "/api/passkeys/challenge",
    { proof, quiet },
    async (response) => ({
      kind: "asked" as const,
      options: MakePasskeySchema.parse(await response.json()),
    }),
    signsOut,
  );
  if (asked.kind === "failed") return { kind: "not-asked" } as const;
  if (asked.kind !== "asked") return asked;

  const { options } = asked;
  const made = await makeOnDevice(options, quiet);
  if (made.kind !== "made") return made;

  const { challenge } = options;
  const { credential } = made;
  const { id } = credential;
  const stored = await askAccess(
    "/api/passkeys",
    { proof, quiet, challenge, credential },
    noContentAnswer,
    signsOut,
  );
  if (stored.kind === "ok") return stored;
  if (stored.kind === "failed") return { kind: (await isListed(id)) ? "ok" : "failed" } as const;

  await forgetPasskey(options.rp.id, id);

  return { kind: "not-stored" } as const;
}

async function whileAdding<Result>(add: () => Promise<Result>): Promise<Result> {
  adding += 1;
  addsSeen += 1;

  try {
    return await add();
  } finally {
    adding -= 1;
    addsSeen += 1;
  }
}

export function addPasskey(owner: OwnerSays) {
  return whileAdding(async () => {
    const proven = await proofOf(owner, null);

    return proven.kind === "proven" ? makeAndStore(proven.proof, false) : proven;
  });
}

export async function addPasskeyQuietly(currentKey: string): Promise<void> {
  if ((await browserCan("conditionalCreate")) !== true) return;

  await whileAdding(() => makeAndStore({ currentKey }, true));
}

export async function removePasskey(
  { id, credentialId }: Passkey,
  rpId: string | undefined,
  owner: OwnerSays,
) {
  const proven = await proofOf(owner, id);
  if (proven.kind !== "proven") return proven;

  const { proof } = proven;
  const removed = await askAccess(`/api/passkeys/${id}`, { proof }, noContentAnswer, {
    method: del(DATABASE_WRITE_DEADLINE),
    signsOut: true,
  });
  if (removed.kind === "ok" && rpId !== undefined) await forgetPasskey(rpId, credentialId);

  return removed;
}

export function renamePasskey(id: number, name: string) {
  return askAccess(`/api/passkeys/${id}`, { name }, noContentAnswer, {
    method: patch(DATABASE_WRITE_DEADLINE),
    signsOut: true,
  });
}
