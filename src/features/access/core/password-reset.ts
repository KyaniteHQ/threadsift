import { eq, sql } from "drizzle-orm";

import { digestOf } from "../../../core/contract/encoding.ts";
import { hashPassword } from "../../../core/contract/passwords.ts";
import { guardHolds, guardedBatch } from "../../../core/kernel/guards.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { spentResetCodes, throttles } from "../../../core/kernel/schema.ts";
import { type Refused, refused } from "./access-refusal.ts";
import { passwordHashIs, setPasswordHash } from "./owner.ts";
import { endAllSessions } from "./sessions.ts";
import { revokeAllTokens } from "./tokens.ts";

function codeIsSpent(digest: string) {
  return sql`exists (select 1 from ${spentResetCodes} where ${spentResetCodes.digest} = ${digest})`;
}

export async function commitReset(
  ports: Ports,
  observed: string,
  code: string,
  password: string,
  revokeTokens: boolean,
): Promise<{ readonly kind: "reset" } | Refused<"reset-used" | "password-changed">> {
  const { db, crypto } = ports;
  const digest = digestOf(crypto, code);
  const passwordHash = await hashPassword(crypto, password);

  const committed = await guardedBatch(
    db,
    sql`${passwordHashIs(observed)} and not ${codeIsSpent(digest)}`,
    [
      db.insert(spentResetCodes).values({ digest, spentAt: Date.now() }),
      setPasswordHash(db, passwordHash),
      endAllSessions(db),
      ...(revokeTokens ? [revokeAllTokens(db)] : []),
      db.delete(throttles).where(eq(throttles.kind, "login")),
    ],
  );

  if (committed) {
    return { kind: "reset" };
  }

  return refused((await guardHolds(db, codeIsSpent(digest))) ? "reset-used" : "password-changed");
}
