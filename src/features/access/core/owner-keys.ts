import { eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { OWNER_KEY_BYTES, OWNER_KEY_PREFIX } from "../../../core/contract/access-contract.ts";
import { digestMatches, digestOf, randomSecret } from "../../../core/contract/encoding.ts";
import {
  RESET_CODE_MIN,
  SETUP_CODE_MIN,
  checkConfiguredCode,
  codeProof,
} from "../../../core/contract/setup-code.ts";
import type { Database } from "../../../core/kernel/database.ts";
import {
  answeringRefusal,
  evenIfOvertaken,
  guardedBatch,
  insertGuard,
} from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { owner, pendingOwnerKeys, spentResetCodes } from "../../../core/schema/schema.ts";
import { refused } from "./access-refusal.ts";
import type { Refused } from "./access-refusal.ts";
import type { LogRecovery } from "./log-recovery.ts";
import { checkSetupCode, keyDigestIs, login, ownerKeyState, verifyOwnerKey } from "./owner.ts";
import type { SetupRefusal, SignedIn } from "./owner.ts";
import {
  prepareSession,
  replaceSessionWrites,
  sessionDigestIsLive,
  sessionWrites,
} from "./sessions.ts";
import { revokeAllTokens } from "./tokens.ts";

const OWNER_ABSENT = sql`not exists (select 1 from ${owner})`;
const OWNER_PRESENT = sql`exists (select 1 from ${owner})`;

export interface IssuedKey {
  readonly kind: "issued";
  readonly ownerKey: string;
}

export interface TimedKey {
  readonly kind: "timed";
  readonly ownerKey: string;
  readonly activateWithinMs: number;
}

type PendingOwnerKey = typeof pendingOwnerKeys.$inferSelect;
type Issuance = Omit<PendingOwnerKey, "keyDigest">;

function unusedResetCode(digest: string) {
  return sql`not exists (select 1 from ${spentResetCodes} where ${spentResetCodes.digest} = ${digest})`;
}

async function issueKey(
  ports: Ports,
  proof: Issuance,
  guard: Readonly<SQLWrapper>,
  unchangedOwner?: Readonly<SQLWrapper>,
) {
  const { db, crypto } = ports;
  const ownerKey = OWNER_KEY_PREFIX + randomSecret(OWNER_KEY_BYTES);
  const saved = { ...proof, keyDigest: digestOf(crypto, ownerKey) };
  const issued = await guardedBatch(db, guard, [
    ...(unchangedOwner === undefined ? [] : [insertGuard(db, unchangedOwner, "outcome")]),
    db.insert(pendingOwnerKeys).values(saved).onConflictDoUpdate({
      target: pendingOwnerKeys.flow,
      set: saved,
    }),
  ]);

  return issued ? ({ kind: "issued", ownerKey } as const) : null;
}

export async function setUpOwner(ports: Ports, code: string): Promise<IssuedKey | SetupRefusal> {
  const block = await checkSetupCode(ports, code);

  if (block !== null) return block;

  return (
    (await issueKey(
      ports,
      {
        flow: "setup",
        proofDigest: digestOf(ports.crypto, code),
        revokeTokens: false,
      },
      OWNER_ABSENT,
    )) ?? refused("owner-exists")
  );
}

export async function changeOwnerKey(
  ports: Ports,
  sessionId: string,
  currentKey: string,
): Promise<IssuedKey | Refused<"wrong-current-key" | "owner-key-required" | "owner-key-changed">> {
  const verified = await verifyOwnerKey(ports, currentKey, "wrong-current-key");

  if (verified.kind === "refused") return verified;

  const proofDigest = digestOf(ports.crypto, sessionId);
  const guard = sql`${keyDigestIs(verified.digest)} and ${sessionDigestIsLive(proofDigest)}`;

  return (
    (await issueKey(ports, { flow: "change", proofDigest, revokeTokens: false }, guard)) ??
    refused("owner-key-changed")
  );
}

function resetKeyAnswer(
  ports: Ports,
  issued: IssuedKey,
  recovery: LogRecovery | null,
  fromLog: boolean,
): IssuedKey | TimedKey {
  if (!fromLog || recovery === null) {
    recovery?.closeActivation();
    return issued;
  }

  const keyDigest = digestOf(ports.crypto, issued.ownerKey);
  const activateWithinMs = recovery.openActivation(keyDigest);

  return { kind: "timed", ownerKey: issued.ownerKey, activateWithinMs };
}

export async function resetOwnerKey(
  ports: Ports,
  code: string,
  revokeTokens: boolean,
  recovery: LogRecovery | null,
): Promise<
  | IssuedKey
  | TimedKey
  | Refused<
      | "no-owner"
      | "reset-missing"
      | "reset-short"
      | "wrong-reset-code"
      | "reset-used"
      | "owner-key-changed"
    >
> {
  const observed = await ownerKeyState(ports.db);

  if (observed.kind === "no-owner") return refused("no-owner");

  const configured = checkConfiguredCode(ports.config.resetCode, RESET_CODE_MIN);
  const proofDigest = digestOf(ports.crypto, code);
  const isConfigured =
    configured.status === "set" && codeProof(ports.crypto, code, configured.code) !== null;
  const fromLog = !isConfigured && recovery?.admits(proofDigest) === true;

  if (!isConfigured && !fromLog) {
    return configured.status === "set" || recovery !== null
      ? refused("wrong-reset-code")
      : refused(`reset-${configured.status}`);
  }

  const currentDigest = observed.kind === "has-key" ? observed.digest : null;
  const issued = await answeringRefusal(
    "outcome",
    () =>
      issueKey(
        ports,
        { flow: "reset", proofDigest, revokeTokens },
        unusedResetCode(proofDigest),
        keyDigestIs(currentDigest),
      ),
    refused("owner-key-changed"),
  );

  if (issued === null) return refused("reset-used");

  return issued.kind === "issued" ? resetKeyAnswer(ports, issued, recovery, fromLog) : issued;
}

function configuredCodeMatches(
  ports: Ports,
  code: string | undefined,
  minimum: number,
  digest: string,
): boolean {
  const configured = checkConfiguredCode(code, minimum);
  return configured.status === "set" && digestMatches(ports.crypto, configured.code, digest);
}

function resetProof(
  ports: Ports,
  { keyDigest, proofDigest }: PendingOwnerKey,
  recovery: LogRecovery | null,
) {
  const guard = sql`${OWNER_PRESENT} and ${unusedResetCode(proofDigest)}`;
  const fromLog = recovery?.activationGuard(keyDigest) ?? null;

  if (fromLog === "expired") return refused("reset-expired");

  if (fromLog !== null) return sql`${guard} and ${fromLog}`;

  return configuredCodeMatches(ports, ports.config.resetCode, RESET_CODE_MIN, proofDigest)
    ? guard
    : null;
}

function activationProof(ports: Ports, pending: PendingOwnerKey, recovery: LogRecovery | null) {
  const { flow, proofDigest } = pending;

  if (flow === "setup") {
    return configuredCodeMatches(ports, ports.config.setupCode, SETUP_CODE_MIN, proofDigest)
      ? OWNER_ABSENT
      : null;
  }

  if (flow === "reset") return resetProof(ports, pending, recovery);

  return sql`${OWNER_PRESENT} and ${sessionDigestIsLive(proofDigest)}`;
}

function activationWrites(
  db: Database,
  { keyDigest, flow, proofDigest, revokeTokens }: PendingOwnerKey,
  session: ReturnType<typeof prepareSession>,
) {
  if (flow === "setup") {
    return [
      db.insert(owner).values({ id: 1, keyDigest, createdAt: Date.now() }),
      ...sessionWrites(db, session),
    ];
  }

  return [
    db.update(owner).set({ keyDigest }).where(eq(owner.id, 1)),
    ...replaceSessionWrites(db, session),
    ...(flow === "reset"
      ? [db.insert(spentResetCodes).values({ digest: proofDigest, spentAt: Date.now() })]
      : []),
    ...(revokeTokens ? [revokeAllTokens(db)] : []),
  ];
}

async function activatePending(
  ports: Ports,
  pending: PendingOwnerKey,
  recovery: LogRecovery | null,
): Promise<SignedIn | Refused<"reset-expired"> | null> {
  const { crypto, db } = ports;
  const session = prepareSession(crypto);
  const proof = activationProof(ports, pending, recovery);
  if (proof === null) return null;
  if ("kind" in proof) return proof;

  const saved = sql`exists (select 1 from ${pendingOwnerKeys} where ${pendingOwnerKeys.keyDigest} = ${pending.keyDigest})`;
  const retired =
    pending.flow === "change" ? eq(pendingOwnerKeys.flow, pending.flow) : evenIfOvertaken(sql`1`);
  const committed = await guardedBatch(db, sql`${saved} and ${proof}`, [
    ...activationWrites(db, pending, session),
    db.delete(pendingOwnerKeys).where(retired),
  ]);

  if (!committed) {
    return recovery?.activationGuard(pending.keyDigest) === "expired"
      ? refused("reset-expired")
      : null;
  }

  if (pending.flow !== "change") recovery?.closeActivation();

  return { kind: "signed-in", session };
}

export async function activateOwnerKey(
  ports: Ports,
  key: string,
  recovery: LogRecovery | null,
): Promise<SignedIn | Refused<"owner-key-changed" | "reset-expired">> {
  const digest = digestOf(ports.crypto, key);
  const [pending] = await ports.db
    .select()
    .from(pendingOwnerKeys)
    .where(eq(pendingOwnerKeys.keyDigest, digest));

  if (pending !== undefined) {
    const activated = await activatePending(ports, pending, recovery);
    if (activated !== null) return activated;
  }

  const existing = await login(ports, key);
  return existing.kind === "signed-in" ? existing : refused("owner-key-changed");
}
