import { eq, inArray, sql } from "drizzle-orm";

import { OWNER_KEY_PATTERN } from "../../../core/contract/access-contract.ts";
import type {
  ConfigHome,
  ResetWay,
  SetupCodeStatus,
} from "../../../core/contract/access-contract.ts";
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
import {
  UninitializedDatabase,
  databaseIdentity,
  items,
  owner,
  spentResetCodes,
} from "../../../core/kernel/schema.ts";
import { refused } from "./access-refusal.ts";
import type { Refused } from "./access-refusal.ts";
import type { LogRecovery } from "./log-recovery.ts";
import { prepareSession, sessionWrites } from "./sessions.ts";
import type { StartedSession } from "./sessions.ts";

export type SetupRefusal = Refused<
  "owner-exists" | "setup-missing" | "setup-short" | "wrong-setup-code"
>;

export interface SignedIn {
  readonly kind: "signed-in";
  readonly session: StartedSession;
}

type OwnerKeyState =
  | { readonly kind: "no-owner" }
  | { readonly kind: "needs-reset" }
  | { readonly kind: "has-key"; readonly digest: string };

export async function ownerKeyState(db: Database): Promise<OwnerKeyState> {
  const [row] = await db.select({ digest: owner.keyDigest }).from(owner).limit(1);

  if (row === undefined) {
    return { kind: "no-owner" };
  }

  return row.digest === null ? { kind: "needs-reset" } : { kind: "has-key", digest: row.digest };
}

export function keyDigestIs(digest: string | null) {
  return sql`exists (select 1 from ${owner} where ${owner.id} = 1 and ${owner.keyDigest} is ${digest})`;
}

export async function hasOwner(db: Database): Promise<boolean> {
  return (await ownerKeyState(db)).kind !== "no-owner";
}

function configHomeOf({ installTarget }: Ports["config"]): ConfigHome {
  return installTarget === "cloudflare" ? "secret" : "environment";
}

function resetWayOf(ports: Ports, recovery: LogRecovery | null): ResetWay {
  return recovery === null ? configHomeOf(ports.config) : "log";
}

export async function anonymousState(
  ports: Ports,
  recovery: LogRecovery | null,
): Promise<
  | {
      readonly state: "signed-out";
      readonly needsOwnerKey: boolean;
      readonly resetWay: ResetWay;
    }
  | { readonly state: "setup"; readonly code: SetupCodeStatus }
> {
  const state = await ownerKeyState(ports.db);

  return state.kind === "no-owner"
    ? { state: "setup", code: checkConfiguredCode(ports.config.setupCode, SETUP_CODE_MIN).status }
    : {
        state: "signed-out",
        needsOwnerKey: state.kind === "needs-reset",
        resetWay: resetWayOf(ports, recovery),
      };
}

export async function spentResetCodeIn(ports: Ports): Promise<ConfigHome | null> {
  const configured = checkConfiguredCode(ports.config.resetCode, RESET_CODE_MIN);

  if (configured.status !== "set") return null;

  const [spent] = await ports.db
    .select({ digest: spentResetCodes.digest })
    .from(spentResetCodes)
    .where(eq(spentResetCodes.digest, digestOf(ports.crypto, configured.code)));

  return spent === undefined ? null : configHomeOf(ports.config);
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

export async function verifyOwnerKey<Wrong extends "wrong-owner-key" | "wrong-current-key">(
  ports: Ports,
  submitted: string,
  wrong: Wrong,
): Promise<
  { readonly kind: "verified"; readonly digest: string } | Refused<Wrong | "owner-key-required">
> {
  const stored = await ownerKeyState(ports.db);
  if (stored.kind === "needs-reset") return refused("owner-key-required");

  const key = submitted.trim();

  return stored.kind === "has-key" &&
    OWNER_KEY_PATTERN.test(key) &&
    digestMatches(ports.crypto, key, stored.digest)
    ? { kind: "verified", digest: stored.digest }
    : refused(wrong);
}

export async function login(
  ports: Ports,
  key: string,
): Promise<SignedIn | Refused<"wrong-owner-key" | "owner-key-required" | "owner-key-changed">> {
  const verified = await verifyOwnerKey(ports, key, "wrong-owner-key");

  if (verified.kind === "refused") return verified;

  const { db, crypto } = ports;
  const session = prepareSession(crypto);
  const started = await guardedBatch(db, keyDigestIs(verified.digest), sessionWrites(db, session));

  return started ? { kind: "signed-in", session } : refused("owner-key-changed");
}

export async function newestUnspentLogCode(
  ports: Ports,
  recovery: LogRecovery,
  now: number,
): Promise<number | null> {
  const live = recovery.live(now);
  const spent = await ports.db
    .select({ digest: spentResetCodes.digest })
    .from(spentResetCodes)
    .where(
      inArray(
        spentResetCodes.digest,
        live.map(({ proofDigest }) => proofDigest),
      ),
    );
  const used = new Set(spent.map(({ digest }) => digest));

  return live.findLast(({ proofDigest }) => !used.has(proofDigest))?.issuedAt ?? null;
}
