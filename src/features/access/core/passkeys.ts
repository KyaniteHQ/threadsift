import { and, desc, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { base64url, digestOf } from "../../../core/contract/encoding.ts";
import { passkeyProvider } from "../../../core/contract/passkey-providers.ts";
import { PASSKEY_ALGORITHMS, PASSKEY_CHALLENGE_MS } from "../../../core/contract/passkey-wire.ts";
import type {
  AskPasskey,
  MakePasskey,
  NewPasskey,
  OwnerProof,
  PasskeyList,
  PasskeySignIn,
} from "../../../core/contract/passkey-wire.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { readOrAssume } from "../../../core/kernel/failure-log.ts";
import { evenIfOvertaken, guardedBatch, holdsNoRow } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { UninitializedDatabase, databaseIdentity, passkeys } from "../../../core/schema/schema.ts";
import { refused } from "./access-refusal.ts";
import type { Refused } from "./access-refusal.ts";
import { ownerKeyDigest } from "./owner.ts";
import type { SignedIn } from "./owner.ts";
import {
  REFUSED_PROOF,
  checkAssertion,
  confirmUse,
  passkeyChecker,
  proveOwner,
  spending,
} from "./passkey-assertion.ts";
import type { ProvenAction } from "./passkey-assertion.ts";
import { newChallenge, readChallenge } from "./passkey-challenge.ts";
import type { ChallengeUse } from "./passkey-challenge.ts";
import { passkeyUserId, rpIdOf } from "./passkey-site.ts";
import { prepareSession, sessionIsLive, sessionWrites } from "./sessions.ts";

const OWNER_NAME = "Threadsift";
const UNNAMED = "Passkey";

type ProofRefusal = Refused<"wrong-owner-key" | "passkey-refused" | "passkey-elsewhere">;

const addUse = (ports: Ports, sessionId: string, quiet: boolean): ChallengeUse =>
  `${quiet ? "add-quiet" : "add"}/${digestOf(ports.crypto, sessionId)}`;

async function savedPasskeys(db: Database, matching: SQL) {
  const rows = await db
    .select({ identity: databaseIdentity.value, passkey: passkeys })
    .from(databaseIdentity)
    .leftJoin(passkeys, matching)
    .where(eq(databaseIdentity.id, 1))
    .orderBy(desc(passkeys.id));
  const [first] = rows;
  if (first === undefined) throw new UninitializedDatabase("database_identity");

  return {
    identity: first.identity,
    saved: rows.flatMap(({ passkey }) => (passkey === null ? [] : [passkey])),
  };
}

async function passkeysAt(db: Database, origin: string) {
  const { identity, saved } = await savedPasskeys(db, sql`${passkeys.origin} = ${origin}`);

  return {
    identity,
    known: saved.map(({ credentialId, transports }) => ({
      id: credentialId,
      type: "public-key" as const,
      transports: [...(transports ?? [])],
    })),
  };
}

export async function listPasskeys(
  { db, crypto }: Ports,
  origins: ReadonlyArray<string>,
): Promise<PasskeyList> {
  const { identity, saved } = await savedPasskeys(db, sql`true`);

  return {
    sites: origins.map((origin) => ({
      origin,
      rpId: rpIdOf(origin),
      userId: passkeyUserId(crypto, identity, origin),
    })),
    passkeys: saved.map((passkey) => ({
      id: passkey.id,
      name: passkey.name,
      origin: passkey.origin,
      createdAt: passkey.createdAt,
      credentialId: passkey.credentialId,
      aaguid: passkey.aaguid,
      deviceType: passkey.deviceType,
      backedUp: passkey.backedUp,
      lastUsedAt: passkey.lastUsedAt,
    })),
  };
}

export function removeAllPasskeys(db: Database) {
  return db.delete(passkeys);
}

function askWith(
  challenge: string,
  origin: string,
  allowCredentials: AskPasskey["allowCredentials"],
): AskPasskey {
  return {
    challenge,
    rpId: rpIdOf(origin),
    timeout: PASSKEY_CHALLENGE_MS,
    userVerification: "required",
    allowCredentials,
  };
}

export async function challengeToConfirm(
  ports: Ports,
  sessionId: string,
  origin: string,
  action: ProvenAction,
) {
  const digest = await ownerKeyDigest(ports.db);
  if (digest === null) return refused("no-owner");
  const { known } = await passkeysAt(ports.db, origin);
  const challenge = await newChallenge(digest, confirmUse(ports, sessionId, action));

  return { kind: "asked", options: askWith(challenge, origin, known) } as const;
}

export async function challengeToAdd(
  ports: Ports,
  sessionId: string,
  origin: string,
  { proof, quiet }: Pick<NewPasskey, "proof" | "quiet">,
): Promise<{ readonly kind: "asked"; readonly options: MakePasskey } | ProofRefusal> {
  if (quiet && !("currentKey" in proof)) return refused("passkey-refused");
  const proven = await proveOwner(ports, sessionId, origin, "add", proof);
  if (proven.kind === "refused") return proven;

  const { identity, known } = await passkeysAt(ports.db, origin);
  const named = `${OWNER_NAME} (${new URL(origin).host})`;

  return {
    kind: "asked",
    options: {
      challenge: await newChallenge(proven.digest, addUse(ports, sessionId, quiet)),
      timeout: PASSKEY_CHALLENGE_MS,
      rp: { id: rpIdOf(origin), name: OWNER_NAME },
      user: {
        id: passkeyUserId(ports.crypto, identity, origin),
        name: quiet ? OWNER_NAME : named,
        displayName: named,
      },
      pubKeyCredParams: PASSKEY_ALGORITHMS.map((alg) => ({ alg, type: "public-key" })),
      attestation: "none",
      excludeCredentials: known,
      authenticatorSelection: {
        residentKey: "required",
        requireResidentKey: true,
        userVerification: quiet ? "preferred" : "required",
      },
    },
  };
}

export async function addPasskey(
  ports: Ports,
  sessionId: string,
  origin: string,
  { proof, quiet, challenge, credential }: NewPasskey,
): Promise<"added" | ProofRefusal> {
  if (quiet && !("currentKey" in proof)) return refused("passkey-refused");
  const { db, crypto } = ports;
  const proven = await proveOwner(ports, sessionId, origin, "add", proof);
  if (proven.kind === "refused") return proven;

  const read = await readChallenge(
    crypto,
    proven.digest,
    addUse(ports, sessionId, quiet),
    challenge,
  );
  if (read === null) return refused("passkey-refused");

  const { verifyRegistrationResponse } = await passkeyChecker();
  const made = await readOrAssume(null, REFUSED_PROOF, () =>
    verifyRegistrationResponse({
      response: credential,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpIdOf(origin),
      requireUserPresence: !quiet,
      requireUserVerification: !quiet,
      supportedAlgorithmIDs: PASSKEY_ALGORITHMS,
    }),
  );
  if (made?.verified !== true) return refused("passkey-refused");

  const { aaguid, credentialDeviceType, credentialBackedUp } = made.registrationInfo;
  const { id, publicKey, counter } = made.registrationInfo.credential;
  const unknown = holdsNoRow(db, passkeys, eq(passkeys.credentialId, id));
  const { unspent, writes } = spending(db, read);
  const added = await guardedBatch(db, sql`${proven.still} and ${unspent} and ${unknown}`, [
    ...proven.writes,
    ...writes,
    db.insert(passkeys).values({
      credentialId: id,
      publicKey: base64url(publicKey),
      counter,
      origin,
      name: passkeyProvider(aaguid) ?? UNNAMED,
      createdAt: Date.now(),
      aaguid,
      transports: credential.response.transports ?? [],
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
    }),
  ]);

  return added ? "added" : refused("passkey-refused");
}

export async function removePasskey(
  ports: Ports,
  sessionId: string,
  origin: string | null,
  id: number,
  proof: OwnerProof,
): Promise<"removed" | ProofRefusal | Refused<"owner-key-changed">> {
  const proven = await proveOwner(ports, sessionId, origin, `remove/${id}`, proof);
  if (proven.kind === "refused") return proven;

  const removed = await guardedBatch(ports.db, proven.still, [
    ...proven.writes,
    evenIfOvertaken(ports.db.delete(passkeys).where(eq(passkeys.id, id))),
  ]);

  if (removed) return "removed";

  return "passkey" in proof ? refused("passkey-refused") : refused("owner-key-changed");
}

export async function renamePasskey(
  { db, crypto }: Ports,
  sessionId: string,
  id: number,
  name: string,
): Promise<boolean> {
  const renamed = await db
    .update(passkeys)
    .set({ name })
    .where(and(eq(passkeys.id, id), sessionIsLive(crypto, sessionId)))
    .returning({ id: passkeys.id });

  return renamed.length === 1;
}

export async function challengeToSignIn(ports: Ports, origin: string) {
  const digest = await ownerKeyDigest(ports.db);

  return digest === null
    ? refused("no-owner")
    : ({
        kind: "asked",
        options: askWith(await newChallenge(digest, "sign-in"), origin, []),
      } as const);
}

export async function signInWithPasskey(
  ports: Ports,
  origin: string,
  answer: PasskeySignIn,
): Promise<SignedIn | Refused<"passkey-refused" | "passkey-unknown" | "passkey-removed">> {
  const checked = await checkAssertion(ports, "sign-in", origin, answer);
  if (checked.kind === "refused") return checked;

  const session = prepareSession(ports.crypto);
  const started = await guardedBatch(ports.db, checked.still, [
    ...checked.writes,
    ...sessionWrites(ports.db, session),
  ]);

  return started ? { kind: "signed-in", session } : refused("passkey-refused");
}
