import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import { check, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { z } from "zod";

import { listed, literal } from "./schema-checks.ts";
import { isLogMonthColumn } from "./vault-log-month.ts";
import { VAULT_KINDS } from "./vault-subject.ts";
import type { VaultKind } from "./vault-subject.ts";

export const vaultSettings = sqliteTable(
  "vault_settings",
  {
    id: integer("id").primaryKey(),
    mode: text("mode", { enum: ["github", "folder"] })
      .notNull()
      .default("github"),
    folder: text("folder"),
    repository: text("repository"),
    branch: text("branch"),
    sealedToken: text("sealed_token"),
    leaseClaim: text("lease_claim").notNull().default(""),
    leaseUntil: integer("lease_until").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at").notNull().default(0),
    rateFailures: integer("rate_failures").notNull().default(0),
    scanPending: integer("scan_pending", { mode: "boolean" }).notNull().default(true),
    wikiPending: integer("wiki_pending", { mode: "boolean" }).notNull().default(true),
    itemNoteFormat: integer("item_note_format").notNull().default(0),
  },
  (table) => [
    check("vault_settings_one_row", sql`${table.id} = 1`),
    check(
      "vault_settings_target",
      sql`(${table.mode} = 'github' and ${table.repository} is not null and ${table.branch} is not null and ${table.sealedToken} is not null and ${table.folder} is null)
        or (${table.mode} = 'folder' and ${table.folder} is not null and substr(${table.folder}, 1, 1) = '/' and ${table.repository} is null and ${table.branch} is null and ${table.sealedToken} is null)`,
    ),
  ],
);

const GithubDestinationSchema = z.object({
  mode: z.literal("github"),
  repository: z.string(),
  branch: z.string(),
});
const FolderDestinationSchema = z.object({
  mode: z.literal("folder"),
  folder: z.string().startsWith("/"),
});

export type VaultDestination =
  | z.infer<typeof GithubDestinationSchema>
  | z.infer<typeof FolderDestinationSchema>;

const SavedVaultSchema = z.discriminatedUnion("mode", [
  GithubDestinationSchema.extend({ sealedToken: z.string() }),
  FolderDestinationSchema,
]);

export type SavedVault = z.infer<typeof SavedVaultSchema>;

export function savedVault(
  row: Readonly<
    Pick<
      typeof vaultSettings.$inferSelect,
      "mode" | "folder" | "repository" | "branch" | "sealedToken"
    >
  >,
): SavedVault {
  return SavedVaultSchema.parse(row);
}

export function sameDestination(destination: Readonly<VaultDestination>) {
  return destination.mode === "folder"
    ? sql`${vaultSettings.mode} = 'folder' and ${vaultSettings.folder} = ${destination.folder}`
    : sql`${vaultSettings.mode} = 'github' and ${vaultSettings.repository} = ${destination.repository} and ${vaultSettings.branch} = ${destination.branch}`;
}

const KEY_RULE = {
  item: (key) => sql`${key} > 0`,
  topic: (key) => sql`${key} > 0`,
  index: (key) => sql`${key} = 0`,
  log: (key) => sql`${key} = 0`,
  "log-month": isLogMonthColumn,
} as const satisfies Readonly<Record<VaultKind, (key: Readonly<SQLWrapper>) => SQL>>;

function keyMatchesKind(kind: Readonly<SQLWrapper>, key: Readonly<SQLWrapper>) {
  const branches = VAULT_KINDS.map(
    (each) => sql`when ${literal(each)} then ${KEY_RULE[each](key)}`,
  );

  return sql`typeof(${key}) = 'integer' and case ${kind} ${sql.join(branches, sql` `)} end`;
}

export const mirrorNotes = sqliteTable(
  "mirror_notes",
  {
    sequence: integer("sequence").primaryKey({ autoIncrement: true }),
    kind: text("kind", { enum: VAULT_KINDS }).notNull(),
    subjectKey: integer("subject_key").notNull(),
    retryAt: integer("retry_at").notNull().default(0),
    conflictPath: text("conflict_path"),
  },
  (table) => [
    uniqueIndex("mirror_notes_subject").on(table.kind, table.subjectKey),
    check("mirror_notes_kind", sql`${table.kind} in (${listed(VAULT_KINDS)})`),
    check("mirror_notes_subject_key", keyMatchesKind(table.kind, table.subjectKey)),
    check("mirror_notes_retry", sql`${table.retryAt} >= 0`),
  ],
);

export const mirrorFiles = sqliteTable(
  "mirror_files",
  {
    path: text("path").primaryKey(),
    kind: text("kind", { enum: VAULT_KINDS }).notNull(),
    subjectKey: integer("subject_key").notNull(),
    sequence: integer("sequence").notNull(),
    sha: text("sha"),
  },
  (table) => [
    check("mirror_files_kind", sql`${table.kind} in (${listed(VAULT_KINDS)})`),
    check("mirror_files_subject_key", keyMatchesKind(table.kind, table.subjectKey)),
  ],
);
