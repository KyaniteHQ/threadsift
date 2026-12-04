import { sql } from "drizzle-orm";

import { hashPassword, passwordLength } from "../../../core/contract/passwords.ts";
import {
  RESET_CODE_MIN,
  checkConfiguredCode,
  codeProof,
} from "../../../core/contract/setup-code.ts";
import { guardedBatch } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { type LockedOut, type Refused, badPassword, refused } from "./access-refusal.ts";
import { passwordHashIs, passwordHashOf, setPasswordHash, verifyOwnerPassword } from "./owner.ts";
import { commitReset } from "./password-reset.ts";
import {
  type StartedSession,
  endAllSessions,
  prepareSession,
  sessionIsLive,
  sessionWrites,
} from "./sessions.ts";
import { settleAttempt } from "./throttle.ts";

type ChangeResult =
  | { readonly kind: "changed"; readonly session: StartedSession }
  | ReturnType<typeof badPassword>
  | Refused<"wrong-current-password" | "password-changed">
  | LockedOut;

export async function changePassword(
  ports: Ports,
  sessionId: string,
  current: string,
  next: string,
): Promise<ChangeResult> {
  const length = passwordLength(next);

  if (length !== "ok") {
    return badPassword(length);
  }

  const verified = await verifyOwnerPassword(ports, current, "wrong-current-password");

  if (verified.kind !== "ok") {
    return verified;
  }

  const { db, crypto } = ports;
  const passwordHash = await hashPassword(crypto, next);
  const session = prepareSession(crypto);

  const committed = await guardedBatch(
    db,
    sql`${passwordHashIs(verified.proof)} and ${sessionIsLive(crypto, sessionId)}`,
    [setPasswordHash(db, passwordHash), endAllSessions(db), ...sessionWrites(db, session)],
  );

  return committed ? { kind: "changed", session } : refused("password-changed");
}

type ResetResult =
  | { readonly kind: "reset" }
  | Refused<
      | "no-owner"
      | "reset-missing"
      | "reset-short"
      | "wrong-reset-code"
      | "reset-used"
      | "password-changed"
    >
  | ReturnType<typeof badPassword>
  | LockedOut;

export async function resetPassword(
  ports: Ports,
  code: string,
  password: string,
  revokeTokens: boolean,
): Promise<ResetResult> {
  const { db, crypto } = ports;

  const observed = await passwordHashOf(db);

  if (observed === undefined) {
    return refused("no-owner");
  }

  const configured = checkConfiguredCode(ports.config.resetCode, RESET_CODE_MIN);

  if (configured.status !== "set") {
    return refused(`reset-${configured.status}`);
  }

  const length = passwordLength(password);

  if (length !== "ok") {
    return badPassword(length);
  }

  const attempt = await settleAttempt(
    db,
    "reset",
    () => codeProof(crypto, code, configured.code),
    "wrong-reset-code",
  );

  if (attempt.kind !== "ok") {
    return attempt;
  }

  return commitReset(ports, observed, configured.code, password, revokeTokens);
}
