import { eq, lt, sql } from "drizzle-orm";

import { digestOf, fromBase64url } from "../../../core/contract/encoding.ts";
import { PASSKEY_CHALLENGE_MS } from "../../../core/contract/passkey-wire.ts";
import type { OwnerProof, PasskeySignIn } from "../../../core/contract/passkey-wire.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { readOrAssume } from "../../../core/kernel/failure-log.ts";
import { holdsNoRow } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import {
  databaseIdentity,
  owner,
  passkeys,
  spentPasskeyChallenges,
} from "../../../core/schema/schema.ts";
import { refused } from "./access-refusal.ts";
import { confirmOwner, keyDigestIs } from "./owner.ts";
import { readChallenge } from "./passkey-challenge.ts";
import type { ChallengeUse, ReadChallenge } from "./passkey-challenge.ts";
import { passkeyUserId, rpIdOf } from "./passkey-site.ts";
import { sessionIsLive } from "./sessions.ts";

export type ProvenAction = "add" | `remove/${number}`;

export const REFUSED_PROOF = { event: "passkey-refused", fields: {} } as const;

export const passkeyChecker = () => import("@simplewebauthn/server");

export function confirmUse(ports: Ports, sessionId: string, action: ProvenAction): ChallengeUse {
  return `confirm/${action}/${digestOf(ports.crypto, sessionId)}`;
}

export function spending(db: Database, { digest, endsAt }: ReadChallenge) {
  const longOver = Date.now() - PASSKEY_CHALLENGE_MS;

  return {
    unspent: holdsNoRow(db, spentPasskeyChallenges, eq(spentPasskeyChallenges.digest, digest)),
    writes: [
      db.delete(spentPasskeyChallenges).where(lt(spentPasskeyChallenges.endsAt, longOver)),
      db.insert(spentPasskeyChallenges).values({ digest, endsAt }),
    ],
  } as const;
}

async function ownerWithPasskey(db: Database, credentialId: string) {
  const [saved] = await db
    .select({
      ownerDigest: owner.keyDigest,
      identity: databaseIdentity.value,
      passkey: {
        id: passkeys.id,
        publicKey: passkeys.publicKey,
        counter: passkeys.counter,
        origin: passkeys.origin,
      },
    })
    .from(owner)
    .innerJoin(databaseIdentity, eq(databaseIdentity.id, 1))
    .leftJoin(passkeys, eq(passkeys.credentialId, credentialId))
    .where(eq(owner.id, 1));

  return saved;
}

export async function checkAssertion(
  ports: Ports,
  use: ChallengeUse,
  origin: string,
  { challenge, credential }: PasskeySignIn,
) {
  const { db, crypto } = ports;
  const saved = await ownerWithPasskey(db, credential.id);
  if (saved === undefined) return refused("passkey-refused");

  const { ownerDigest, identity, passkey } = saved;
  const read = await readChallenge(crypto, ownerDigest, use, challenge);
  if (read === null) return refused("passkey-refused");
  if (passkey?.origin !== origin) {
    const madeHere = credential.response.userHandle === passkeyUserId(crypto, identity, origin);

    return refused(passkey === null && madeHere ? "passkey-removed" : "passkey-unknown");
  }

  const publicKey = new Uint8Array(fromBase64url(passkey.publicKey));
  const { verifyAuthenticationResponse } = await passkeyChecker();
  const proof = await readOrAssume(null, REFUSED_PROOF, () =>
    verifyAuthenticationResponse({
      response: credential,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpIdOf(origin),
      requireUserVerification: true,
      credential: { id: credential.id, publicKey, counter: passkey.counter },
    }),
  );
  if (proof?.verified !== true) return refused("passkey-refused");

  const { unspent, writes } = spending(db, read);
  const { newCounter, credentialBackedUp } = proof.authenticationInfo;
  const same = sql`${passkeys.id} = ${passkey.id} and (${passkeys.counter} < ${newCounter} or (${passkeys.counter} = 0 and ${newCounter} = 0))`;

  return {
    kind: "verified",
    digest: ownerDigest,
    still: sql`${keyDigestIs(ownerDigest)} and exists (select 1 from ${passkeys} where ${same}) and ${unspent}`,
    writes: [
      ...writes,
      db
        .update(passkeys)
        .set({ counter: newCounter, backedUp: credentialBackedUp, lastUsedAt: Date.now() })
        .where(same),
    ],
  } as const;
}

export async function proveOwner(
  ports: Ports,
  sessionId: string,
  origin: string | null,
  action: ProvenAction,
  proof: OwnerProof,
) {
  if ("currentKey" in proof) {
    const confirmed = await confirmOwner(ports, sessionId, proof.currentKey);

    return confirmed.kind === "refused" ? confirmed : ({ ...confirmed, writes: [] } as const);
  }
  if (origin === null) return refused("passkey-elsewhere");

  const use = confirmUse(ports, sessionId, action);
  const checked = await checkAssertion(ports, use, origin, proof.passkey);

  return checked.kind === "refused"
    ? refused("passkey-refused")
    : ({
        ...checked,
        still: sql`${checked.still} and ${sessionIsLive(ports.crypto, sessionId)}`,
      } as const);
}
