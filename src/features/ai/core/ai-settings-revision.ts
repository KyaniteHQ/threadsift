import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { ReadingLanguage } from "../../../core/contract/reading-language.ts";
import { selectById } from "../../../core/kernel/database.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { UninitializedDatabase, aiSettingsRevision } from "../../../core/schema/schema.ts";

function current(column: typeof aiSettingsRevision.revision | typeof aiSettingsRevision.language) {
  return sql`(select ${column} from ${aiSettingsRevision} where ${aiSettingsRevision.id} = 1)`;
}

export function settingsAsLoaded(revision: number): SQL {
  return sql`${current(aiSettingsRevision.revision)} = ${revision}`;
}

export function languageHolds(language: ReadingLanguage): SQL {
  return sql`${current(aiSettingsRevision.language)} = ${language}`;
}

export function readRevision(db: Database) {
  return selectById(
    db.select({ revision: aiSettingsRevision.revision, language: aiSettingsRevision.language }),
    aiSettingsRevision,
    1,
  );
}

type RevisionRow = Awaited<ReturnType<typeof readRevision>>[number];

export function revisionOf([row]: ReadonlyArray<RevisionRow>): RevisionRow {
  if (row === undefined) throw new UninitializedDatabase("ai_settings_revision");

  return row;
}

export function languageSet(db: Database, language: ReadingLanguage) {
  return db
    .update(aiSettingsRevision)
    .set({ language, revision: sql`${aiSettingsRevision.revision} + 1` });
}
