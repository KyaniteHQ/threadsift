import {
  base64url,
  digestOf,
  fromBase64url,
  randomSecret,
} from "../../../core/contract/encoding.ts";
import { PASSKEY_CHALLENGE_MS } from "../../../core/contract/passkey-wire.ts";
import { codeProof } from "../../../core/contract/setup-code.ts";
import type { SyncCrypto } from "../../../core/contract/sync-crypto.ts";

const NONCE_BYTES = 32;
const HMAC = { name: "HMAC", hash: "SHA-256" };

const encoder = new TextEncoder();

export type ChallengeUse =
  | "sign-in"
  | `add/${string}`
  | `add-quiet/${string}`
  | `confirm/${string}`;

export interface ReadChallenge {
  readonly digest: string;
  readonly endsAt: number;
}

async function sealOf(ownerDigest: string, use: ChallengeUse, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(ownerDigest), HMAC, false, [
    "sign",
  ]);
  const sealed = encoder.encode(`threadsift/passkey/${use}/${body}`);

  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, sealed)));
}

export async function newChallenge(ownerDigest: string, use: ChallengeUse): Promise<string> {
  const body = `${randomSecret(NONCE_BYTES)}.${Date.now() + PASSKEY_CHALLENGE_MS}`;
  const seal = await sealOf(ownerDigest, use, body);

  return base64url(encoder.encode(`${body}.${seal}`));
}

export async function readChallenge(
  hashes: SyncCrypto,
  ownerDigest: string,
  use: ChallengeUse,
  challenge: string,
): Promise<ReadChallenge | null> {
  const [nonce = "", endsAt = "", seal = "", extra] = new TextDecoder()
    .decode(fromBase64url(challenge))
    .split(".");
  const right = await sealOf(ownerDigest, use, `${nonce}.${endsAt}`);

  return extra === undefined && codeProof(hashes, seal, right) && Date.now() < Number(endsAt)
    ? { digest: digestOf(hashes, nonce), endsAt: Number(endsAt) }
    : null;
}
