import { eq, sql } from "drizzle-orm";

import { OWNER_KEY_PATTERN } from "../../../core/contract/access-contract.ts";
import type { ConfigHome, ResetWay } from "../../../core/contract/access-contract.ts";
import type { SessionState } from "../../../core/contract/access-wire.ts";
import { digestMatches, digestOf } from "../../../core/contract/encoding.ts";
import {
  RESET_CODE_MIN,
  SETUP_CODE_MIN,
  checkConfiguredCode,
  codeProof,
} from "../../../core/contract/setup-code.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardedBatch } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import {
  UninitializedDatabase,
  databaseIdentity,
  items,
  owner,
  passkeys,
  spentResetCodes,
} from "../../../core/schema/schema.ts";
import { refused } from "./access-refusal.ts";
import type { Refused } from "./access-refusal.ts";
import type { LiveLogCode, LogRecovery } from "./log-recovery.ts";
import { prepareSession, sessionIsLive, sessionWrites } from "./sessions.ts";
import type { StartedSession } from "./sessions.ts";

export type SetupRefusal = Refused<
  "owner-exists" | "setup-missing" | "setup-short" | "wrong-setup-code"
>;

export interface SignedIn {
  readonly kind: "signed-in";
  readonly session: StartedSession;
}

export async function ownerKeyDigest(db: Database): Promise<string | null> {
  const [row] = await db.select({ digest: owner.keyDigest }).from(owner).limit(1);

  return row?.digest ?? null;
}

export function keyDigestIs(digest: string) {
  return sql`exists (select 1 from ${owner} where ${owner.id} = 1 and ${owner.keyDigest} = ${digest})`;
}

export async function hasOwner(db: Database): Promise<boolean> {
  return (await ownerKeyDigest(db)) !== null;
}

function resetWayOf(ports: Ports, recovery: LogRecovery | null): ResetWay {
  return recovery === null ? ports.config.configHome : "log";
}

export async function anonymousState(
  ports: Ports,
  recovery: LogRecovery | null,
  passkeyOrigins: ReadonlyArray<string>,
): Promise<Readonly<Extract<SessionState, { state: "setup" | "signed-out" }>>> {
  const [state] = await ports.db
    .select({
      passkey:
        sql<boolean>`exists (select 1 from ${passkeys} where ${among(passkeys.origin, passkeyOrigins)})`.mapWith(
          Boolean,
        ),
    })
    .from(owner);

  return state === undefined
    ? { state: "setup", code: checkConfiguredCode(ports.config.setupCode, SETUP_CODE_MIN).status }
    : { state: "signed-out", resetWay: resetWayOf(ports, recovery), ...state };
}

export async function spentResetCodeIn(ports: Ports): Promise<ConfigHome | null> {
  const configured = checkConfiguredCode(ports.config.resetCode, RESET_CODE_MIN);

  if (configured.status !== "set") return null;

  const [spent] = await ports.db
    .select({ digest: spentResetCodes.digest })
    .from(spentResetCodes)
    .where(eq(spentResetCodes.digest, digestOf(ports.crypto, configured.code)));

  return spent === undefined ? null : ports.config.configHome;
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
  if (await hasOwner(ports.db)) {
    return refused("owner-exists");
  }

  const configured = checkConfiguredCode(ports.config.setupCode, SETUP_CODE_MIN);

  if (configured.status !== "set") {
    return refused(`setup-${configured.status}`);
  }

  return codeProof(ports.crypto, code, configured.code) ? null : refused("wrong-setup-code");
}

export async function verifyOwnerKey(
  ports: Ports,
  submitted: string,
): Promise<{ readonly kind: "verified"; readonly digest: string } | Refused<"wrong-owner-key">> {
  const digest = await ownerKeyDigest(ports.db);
  const key = submitted.trim();

  return digest !== null && OWNER_KEY_PATTERN.test(key) && digestMatches(ports.crypto, key, digest)
    ? { kind: "verified", digest }
    : refused("wrong-owner-key");
}

export async function confirmOwner(ports: Ports, sessionId: string, currentKey: string) {
  const verified = await verifyOwnerKey(ports, currentKey);

  if (verified.kind === "refused") return verified;

  const still = sql`${keyDigestIs(verified.digest)} and ${sessionIsLive(ports.crypto, sessionId)}`;

  return { ...verified, still };
}

export async function login(
  ports: Ports,
  key: string,
): Promise<SignedIn | Refused<"wrong-owner-key" | "owner-key-changed">> {
  const verified = await verifyOwnerKey(ports, key);

  if (verified.kind === "refused") return verified;

  const { db, crypto } = ports;
  const session = prepareSession(crypto);
  const started = await guardedBatch(db, keyDigestIs(verified.digest), sessionWrites(db, session));

  return started ? { kind: "signed-in", session } : refused("owner-key-changed");
}

export async function newestUnspentLogCode(
  ports: Ports,
  recovery: LogRecovery,
): Promise<LiveLogCode | null> {
  const live = recovery.live();
  const spent = await ports.db
    .select({ digest: spentResetCodes.digest })
    .from(spentResetCodes)
    .where(
      among(
        spentResetCodes.digest,
        live.map(({ proofDigest }) => proofDigest),
      ),
    );
  const used = new Set(spent.map(({ digest }) => digest));

  return live.findLast(({ proofDigest }) => !used.has(proofDigest)) ?? null;
}
