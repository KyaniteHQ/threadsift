import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { selectById } from "../../../core/kernel/database.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { aiSettingsRevision } from "../../../core/schema/schema.ts";

export const CURRENT_REVISION = sql<number>`(select ${aiSettingsRevision.revision} from ${aiSettingsRevision} where ${aiSettingsRevision.id} = 1)`;

export function settingsAsLoaded(revision: number): SQL {
  return sql`${CURRENT_REVISION} = ${revision}`;
}

export function readRevision(db: Database) {
  return selectById(db.select({ revision: aiSettingsRevision.revision }), aiSettingsRevision, 1);
}
