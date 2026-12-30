import { and, desc, eq, lt, sql } from "drizzle-orm";

import { base64url, digestOf, fromBase64url } from "../../../core/contract/encoding.ts";
import { PASSKEY_ALGORITHMS, PASSKEY_CHALLENGE_MS } from "../../../core/contract/passkey-wire.ts";
import type { NewPasskey, PasskeySignIn } from "../../../core/contract/passkey-wire.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { readOrAssume } from "../../../core/kernel/failure-log.ts";
import { evenIfOvertaken, guardedBatch, holdsNoRow } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { owner, passkeys, spentPasskeyChallenges } from "../../../core/schema/schema.ts";
import { refused } from "./access-refusal.ts";
import type { Refused } from "./access-refusal.ts";
import { confirmOwner, keyDigestIs, ownerKeyDigest, verifyOwnerKey } from "./owner.ts";
import type { SignedIn } from "./owner.ts";
import { newChallenge, readChallenge } from "./passkey-challenge.ts";
import type { ChallengeUse, ReadChallenge } from "./passkey-challenge.ts";
import { prepareSession, sessionWrites } from "./sessions.ts";

const addUse = (ports: Ports, sessionId: string): ChallengeUse =>
  `add/${digestOf(ports.crypto, sessionId)}`;

const hostOf = (origin: string) => new URL(origin).hostname;

function spending(db: Database, { digest, endsAt }: ReadChallenge) {
  const longOver = Date.now() - PASSKEY_CHALLENGE_MS;

  return {
    unspent: holdsNoRow(db, spentPasskeyChallenges, eq(spentPasskeyChallenges.digest, digest)),
    writes: [
      db.delete(spentPasskeyChallenges).where(lt(spentPasskeyChallenges.endsAt, longOver)),
      db.insert(spentPasskeyChallenges).values({ digest, endsAt }),
    ],
  } as const;
}

const checker = () => import("@simplewebauthn/server");

const REFUSED_PROOF = { event: "passkey-refused", fields: {} } as const;

export function listPasskeys({ db }: Ports) {
  return db
    .select({
      id: passkeys.id,
      name: passkeys.name,
      origin: passkeys.origin,
      createdAt: passkeys.createdAt,
    })
    .from(passkeys)
    .orderBy(desc(passkeys.id));
}

export function removeAllPasskeys(db: Database) {
  return db.delete(passkeys);
}

export async function challengeToAdd(
  ports: Ports,
  sessionId: string,
  origin: string,
  currentKey: string,
) {
  const verified = await verifyOwnerKey(ports, currentKey);
  if (verified.kind === "refused") return verified;

  const known = await ports.db
    .select({ id: passkeys.credentialId })
    .from(passkeys)
    .where(eq(passkeys.origin, origin));

  return {
    kind: "challenge",
    challenge: await newChallenge(verified.digest, addUse(ports, sessionId)),
    known: known.map(({ id }) => id),
  } as const;
}

export async function addPasskey(
  ports: Ports,
  sessionId: string,
  origin: string,
  { name, currentKey, challenge, credential }: NewPasskey,
): Promise<"added" | Refused<"wrong-owner-key" | "passkey-refused">> {
  const { db, crypto } = ports;
  const confirmed = await confirmOwner(ports, sessionId, currentKey);
  if (confirmed.kind === "refused") return confirmed;

  const use = addUse(ports, sessionId);
  const read = await readChallenge(crypto, confirmed.digest, use, challenge);
  if (read === null) return refused("passkey-refused");

  const { verifyRegistrationResponse } = await checker();
  const proof = await readOrAssume(null, REFUSED_PROOF, () =>
    verifyRegistrationResponse({
      response: credential,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: hostOf(origin),
      requireUserVerification: true,
      supportedAlgorithmIDs: PASSKEY_ALGORITHMS,
    }),
  );
  if (proof?.verified !== true) return refused("passkey-refused");

  const { id, publicKey, counter } = proof.registrationInfo.credential;
  const unknown = holdsNoRow(db, passkeys, eq(passkeys.credentialId, id));
  const { unspent, writes } = spending(db, read);
  const added = await guardedBatch(db, sql`${confirmed.still} and ${unspent} and ${unknown}`, [
    ...writes,
    db.insert(passkeys).values({
      credentialId: id,
      publicKey: base64url(publicKey),
      counter,
      origin,
      name,
      createdAt: Date.now(),
    }),
  ]);

  return added ? "added" : refused("passkey-refused");
}

export async function removePasskey(
  ports: Ports,
  sessionId: string,
  id: number,
  currentKey: string,
): Promise<"removed" | Refused<"wrong-owner-key" | "owner-key-changed">> {
  const confirmed = await confirmOwner(ports, sessionId, currentKey);
  if (confirmed.kind === "refused") return confirmed;

  const removed = await guardedBatch(ports.db, confirmed.still, [
    evenIfOvertaken(ports.db.delete(passkeys).where(eq(passkeys.id, id))),
  ]);

  return removed ? "removed" : refused("owner-key-changed");
}

export async function challengeToSignIn(ports: Ports) {
  const digest = await ownerKeyDigest(ports.db);

  return digest === null
    ? refused("no-owner")
    : ({
        kind: "challenge",
        challenge: await newChallenge(digest, "sign-in"),
      } as const);
}

export async function signInWithPasskey(
  ports: Ports,
  origin: string,
  { challenge, credential }: PasskeySignIn,
): Promise<SignedIn | Refused<"passkey-refused" | "passkey-unknown">> {
  const { db, crypto } = ports;
  const [saved] = await db
    .select({
      ownerDigest: owner.keyDigest,
      passkey: {
        id: passkeys.id,
        publicKey: passkeys.publicKey,
        counter: passkeys.counter,
        origin: passkeys.origin,
      },
    })
    .from(owner)
    .leftJoin(passkeys, and(eq(passkeys.credentialId, credential.id), eq(passkeys.origin, origin)))
    .where(eq(owner.id, 1));
  if (saved === undefined) return refused("passkey-refused");

  const { ownerDigest, passkey } = saved;
  const read = await readChallenge(crypto, ownerDigest, "sign-in", challenge);
  if (read === null) return refused("passkey-refused");
  if (passkey === null) return refused("passkey-unknown");

  const publicKey = new Uint8Array(fromBase64url(passkey.publicKey));
  const { verifyAuthenticationResponse } = await checker();
  const proof = await readOrAssume(null, REFUSED_PROOF, () =>
    verifyAuthenticationResponse({
      response: credential,
      expectedChallenge: challenge,
      expectedOrigin: passkey.origin,
      expectedRPID: hostOf(passkey.origin),
      requireUserVerification: true,
      credential: { id: credential.id, publicKey, counter: passkey.counter },
    }),
  );
  if (proof?.verified !== true) return refused("passkey-refused");

  const session = prepareSession(crypto);
  const { unspent, writes } = spending(db, read);
  const { newCounter } = proof.authenticationInfo;
  const same = sql`${passkeys.id} = ${passkey.id} and (${passkeys.counter} < ${newCounter} or (${passkeys.counter} = 0 and ${newCounter} = 0))`;
  const started = await guardedBatch(
    db,
    sql`${keyDigestIs(ownerDigest)} and exists (select 1 from ${passkeys} where ${same}) and ${unspent}`,
    [
      ...writes,
      db.update(passkeys).set({ counter: newCounter }).where(same),
      ...sessionWrites(db, session),
    ],
  );

  return started ? { kind: "signed-in", session } : refused("passkey-refused");
}
