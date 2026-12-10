import { eq, sql } from "drizzle-orm";

import {
  OWNER_KEY_PATTERN,
  OWNER_KEY_PREFIX,
  type SetupCodeStatus,
} from "../../../core/contract/access-contract.ts";
import type { Crypto } from "../../../core/contract/crypto.ts";
import { digestOf, randomSecret } from "../../../core/contract/encoding.ts";
import {
  RESET_CODE_MIN,
  SETUP_CODE_MIN,
  checkConfiguredCode,
  codeProof,
} from "../../../core/contract/setup-code.ts";
import type { Database } from "../../../core/kernel/database.ts";
import {
  answeringRefusal,
  guardHolds,
  guardedBatch,
  insertGuard,
} from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import {
  UninitializedDatabase,
  databaseIdentity,
  items,
  owner,
  spentResetCodes,
} from "../../../core/kernel/schema.ts";
import { type Refused, refused } from "./access-refusal.ts";
import { type StartedSession, prepareSession, sessionIsLive, sessionWrites } from "./sessions.ts";
import { revokeAllTokens } from "./tokens.ts";

const OWNER_KEY_BYTES = 32;

type SetupRefusal = Refused<"owner-exists" | "setup-missing" | "setup-short" | "wrong-setup-code">;

export type IssuedKey = {
  readonly kind: "issued";
  readonly ownerKey: string;
  readonly session: StartedSession;
};

function issueOwnerKey(crypto: Crypto) {
  const ownerKey = OWNER_KEY_PREFIX + randomSecret(crypto, OWNER_KEY_BYTES);

  return { ownerKey, keyDigest: digestOf(crypto, ownerKey), session: prepareSession(crypto) };
}

async function keyDigestOf(db: Database): Promise<string | null | undefined> {
  const [row] = await db.select({ digest: owner.keyDigest }).from(owner).limit(1);

  return row?.digest;
}

function keyDigestIs(digest: string | null) {
  return sql`exists (select 1 from ${owner} where ${owner.id} = 1 and ${owner.keyDigest} is ${digest})`;
}

export function hasOwner(db: Database): Promise<boolean> {
  return guardHolds(db, sql`exists (select 1 from ${owner})`);
}

export async function anonymousState(
  ports: Ports,
): Promise<
  | { readonly state: "signed-out"; readonly needsOwnerKey: boolean }
  | { readonly state: "setup"; readonly code: SetupCodeStatus }
> {
  const digest = await keyDigestOf(ports.db);

  return digest === undefined
    ? { state: "setup", code: checkConfiguredCode(ports.config.setupCode, SETUP_CODE_MIN).status }
    : { state: "signed-out", needsOwnerKey: digest === null };
}

export async function librarySession<State extends "signed-in" | "demo">(
  db: Database,
  state: State,
): Promise<{ readonly state: State; readonly database: string; readonly noItems: boolean }> {
  const [identity] = await db
    .select({
      database: databaseIdentity.value,
      noItems: sql<boolean>`not exists (select 1 from ${items})`.mapWith(Boolean),
    })
    .from(databaseIdentity)
    .where(sql`${databaseIdentity.id} = 1`);

  if (identity === undefined) throw new UninitializedDatabase("database_identity");

  return { state, ...identity };
}

export async function checkSetupCode(ports: Ports, code: string): Promise<SetupRefusal | null> {
  if (await hasOwner(ports.db)) return refused("owner-exists");

  const configured = checkConfiguredCode(ports.config.setupCode, SETUP_CODE_MIN);

  if (configured.status !== "set") return refused(`setup-${configured.status}`);

  return codeProof(ports.crypto, code, configured.code) ? null : refused("wrong-setup-code");
}

export async function setUpOwner(ports: Ports, code: string): Promise<IssuedKey | SetupRefusal> {
  const block = await checkSetupCode(ports, code);

  if (block !== null) return block;

  const { db, crypto } = ports;
  const { ownerKey, keyDigest, session } = issueOwnerKey(crypto);
  const created = await guardedBatch(db, sql`not exists (select 1 from ${owner})`, [
    db.insert(owner).values({ id: 1, keyDigest, createdAt: Date.now() }),
    ...sessionWrites(db, session),
  ]);

  return created ? { kind: "issued", ownerKey, session } : refused("owner-exists");
}

async function verifyOwnerKey<Wrong extends "wrong-owner-key" | "wrong-current-key">(
  ports: Ports,
  submitted: string,
  wrong: Wrong,
): Promise<
  { readonly kind: "verified"; readonly digest: string } | Refused<Wrong | "owner-key-required">
> {
  const stored = await keyDigestOf(ports.db);
  if (stored === null) return refused("owner-key-required");

  const key = submitted.trim();

  return stored !== undefined &&
    OWNER_KEY_PATTERN.test(key) &&
    ports.crypto.equal(ports.crypto.sha256(key), Uint8Array.fromHex(stored))
    ? { kind: "verified", digest: stored }
    : refused(wrong);
}

export async function login(
  ports: Ports,
  key: string,
): Promise<
  | { readonly kind: "signed-in"; readonly session: StartedSession }
  | Refused<"wrong-owner-key" | "owner-key-required" | "owner-key-changed">
> {
  const verified = await verifyOwnerKey(ports, key, "wrong-owner-key");

  if (verified.kind === "refused") return verified;

  const { db, crypto } = ports;
  const session = prepareSession(crypto);
  const started = await guardedBatch(db, keyDigestIs(verified.digest), sessionWrites(db, session));

  return started ? { kind: "signed-in", session } : refused("owner-key-changed");
}

function replacementWrites(
  db: Database,
  digest: string,
  session: ReturnType<typeof prepareSession>,
) {
  return [
    db.update(owner).set({ keyDigest: digest }).where(eq(owner.id, 1)),
    ...sessionWrites(db, session, "replace"),
  ] as const;
}

export async function changeOwnerKey(
  ports: Ports,
  sessionId: string,
  currentKey: string,
): Promise<IssuedKey | Refused<"wrong-current-key" | "owner-key-required" | "owner-key-changed">> {
  const verified = await verifyOwnerKey(ports, currentKey, "wrong-current-key");

  if (verified.kind === "refused") return verified;

  const { db, crypto } = ports;
  const { ownerKey, keyDigest, session } = issueOwnerKey(crypto);
  const committed = await guardedBatch(
    db,
    sql`${keyDigestIs(verified.digest)} and ${sessionIsLive(crypto, sessionId)}`,
    replacementWrites(db, keyDigest, session),
  );

  return committed ? { kind: "issued", ownerKey, session } : refused("owner-key-changed");
}

export async function resetOwnerKey(
  ports: Ports,
  code: string,
  revokeTokens: boolean,
): Promise<
  | IssuedKey
  | Refused<
      | "no-owner"
      | "reset-missing"
      | "reset-short"
      | "wrong-reset-code"
      | "reset-used"
      | "owner-key-changed"
    >
> {
  const { db, crypto } = ports;
  const observed = await keyDigestOf(db);

  if (observed === undefined) return refused("no-owner");

  const configured = checkConfiguredCode(ports.config.resetCode, RESET_CODE_MIN);

  if (configured.status !== "set") return refused(`reset-${configured.status}`);
  if (!codeProof(crypto, code, configured.code)) return refused("wrong-reset-code");

  const digest = digestOf(crypto, configured.code);
  const { ownerKey, keyDigest, session } = issueOwnerKey(crypto);
  const committed = await answeringRefusal(
    "outcome",
    () =>
      guardedBatch(
        db,
        sql`not exists (select 1 from ${spentResetCodes} where ${spentResetCodes.digest} = ${digest})`,
        [
          insertGuard(db, keyDigestIs(observed), "outcome"),
          db.insert(spentResetCodes).values({ digest, spentAt: Date.now() }),
          ...replacementWrites(db, keyDigest, session),
          ...(revokeTokens ? [revokeAllTokens(db)] : []),
        ],
      ),
    null,
  );

  if (committed === null) return refused("owner-key-changed");

  return committed ? { kind: "issued", ownerKey, session } : refused("reset-used");
}
