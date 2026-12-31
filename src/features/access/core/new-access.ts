import { desc, gt, sql } from "drizzle-orm";

import { digestOf } from "../../../core/contract/encoding.ts";
import type { SyncCrypto } from "../../../core/contract/sync-crypto.ts";
import { runsNamed } from "../../../core/jobs/scheduled-run.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { agentTokens, passkeys, scheduledRuns } from "../../../core/schema/schema.ts";
import { SIGNED_IN } from "./sessions.ts";

export function newAccessReads(
  db: Database,
  crypto: SyncCrypto,
  session: string | undefined,
  since: Readonly<ReturnType<typeof sql>>,
) {
  const own = session === undefined ? "" : `${SIGNED_IN}${digestOf(crypto, session)}`;

  return [
    db
      .select({ at: scheduledRuns.lastRunAt })
      .from(scheduledRuns)
      .where(
        sql`${runsNamed(SIGNED_IN)} and ${scheduledRuns.task} <> ${own} and ${scheduledRuns.lastRunAt} > ${since}`,
      ),
    db
      .select({ name: passkeys.name, at: passkeys.createdAt })
      .from(passkeys)
      .where(gt(passkeys.createdAt, since))
      .orderBy(desc(passkeys.createdAt)),
    db
      .select({ name: agentTokens.name, at: agentTokens.createdAt })
      .from(agentTokens)
      .where(gt(agentTokens.createdAt, since))
      .orderBy(desc(agentTokens.createdAt)),
  ] as const;
}
