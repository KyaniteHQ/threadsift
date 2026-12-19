import { is, notExists, sql } from "drizzle-orm";
import { SQLiteColumn, getTableConfig } from "drizzle-orm/sqlite-core";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

import { fileReferenceOf } from "../contract/file-references.ts";
import { BACKUP_TABLES, backupTable } from "./backup-tables.ts";
import type { Database } from "./database.ts";
import { JOB_DONE } from "./job-tables.ts";
import {
  aiTasks,
  catalogVersion,
  declinedTagPairs,
  declinedTopicPairs,
  digests,
  disagreementPins,
  exportRuns,
  githubRepos,
  highlightLostProposals,
  highlights,
  imports,
  itemAliases,
  itemTags,
  items,
  itemsDisagreeProposals,
  jobs,
  libraryChanges,
  logEntries,
  logStart,
  media,
  notes,
  overviewGapProposals,
  pendingPages,
  pins,
  proposals,
  redditSettings,
  relatedItems,
  suppliedDigests,
  tagMergeProposals,
  tags,
  threadComments,
  threads,
  topicChecks,
  topicMergeProposals,
  topicPages,
  topics,
  xAuthors,
  xPosts,
} from "./schema.ts";

export const FILE_CHANGES = "files";

const ITEMS = "items";

const ITEM_COLUMN = "item_id";

const EXPORTED_TABLES = {
  items,
  item_aliases: itemAliases,
  github_repos: githubRepos,
  threads,
  thread_comments: threadComments,
  x_posts: xPosts,
  x_authors: xAuthors,
  media,
  digests,
  supplied_digests: suppliedDigests,
  item_tags: itemTags,
  highlights,
  notes,
  related_items: relatedItems,
  ai_tasks: aiTasks,
  topics,
  tags,
  topic_pages: topicPages,
  topic_checks: topicChecks,
  log_entries: logEntries,
  log_start: logStart,
  proposals,
  tag_merge_proposals: tagMergeProposals,
  topic_merge_proposals: topicMergeProposals,
  highlight_lost_proposals: highlightLostProposals,
  overview_gap_proposals: overviewGapProposals,
  items_disagree_proposals: itemsDisagreeProposals,
  declined_tag_pairs: declinedTagPairs,
  declined_topic_pairs: declinedTopicPairs,
  pins,
  disagreement_pins: disagreementPins,
  imports,
  reddit_settings: redditSettings,
  catalog_version: catalogVersion,
} satisfies Readonly<Record<keyof typeof BACKUP_TABLES, SQLiteTable>>;

const ITEM_RECORD_TABLES = { pending_pages: pendingPages, jobs };

const TABLES: ReadonlyMap<string, SQLiteTable> = new Map(
  Object.entries({ ...EXPORTED_TABLES, ...ITEM_RECORD_TABLES }),
);

export function changeLoggingTable(name: string): SQLiteTable {
  const table = TABLES.get(name);

  if (table === undefined) throw new Error(`${name} logs no library change`);

  return table;
}

function keyColumnsOf(name: string): ReadonlyArray<string> {
  const { columns, primaryKeys, indexes } = getTableConfig(changeLoggingTable(name));
  const own = columns.filter((column) => column.primary).map((column) => column.name);

  if (own.length > 0) return own;

  const [composite] = primaryKeys;

  if (composite !== undefined) return composite.columns.map((column) => column.name);

  const unique = indexes.find(({ config }) => config.unique && config.where === undefined);
  const named = unique?.config.columns.flatMap((column) =>
    is(column, SQLiteColumn) ? [column.name] : [],
  );

  if (named === undefined || named.length === 0) {
    throw new Error(`${name} has no key that names one row`);
  }

  return named;
}

const KEY_COLUMNS: ReadonlyMap<string, ReadonlyArray<string>> = new Map(
  Object.keys(BACKUP_TABLES).map((name) => [name, keyColumnsOf(name)]),
);

export function rowKeyColumns(table: string): ReadonlyArray<string> {
  const columns = KEY_COLUMNS.get(table);

  if (columns === undefined) throw new Error(`${table} is not in the backup list`);

  return columns;
}

function namesItemFirst(table: string): boolean {
  return table === ITEMS || rowKeyColumns(table)[0] === ITEM_COLUMN;
}

export const ITEM_KEYED_TABLES: ReadonlyArray<string> = Object.entries(BACKUP_TABLES).flatMap(
  ([table, { scope }]) => (scope === "per-item" && namesItemFirst(table) ? [table] : []),
);

export interface Logged {
  readonly subject: string;
  readonly columns: ReadonlyArray<string>;
  readonly addedOnly: boolean;
}

export interface ChangeSource {
  readonly table: string;
  readonly logs: ReadonlyArray<Logged>;
  readonly updates?: Readonly<{ of: string; when: string }>;
}

const ITEM_TOUCH: Logged = { subject: ITEMS, columns: [ITEM_COLUMN], addedOnly: false };

function carriedBy(parent: string): ReadonlyArray<Logged> {
  return Object.entries(BACKUP_TABLES).flatMap(([table, { scope }]) =>
    scope !== "per-item" && scope !== "whole-table" && scope.carriedBy === parent
      ? [{ subject: table, columns: [scope.column], addedOnly: false }]
      : [],
  );
}

function exportedSource(table: string): ChangeSource {
  const file = fileReferenceOf(table);

  return {
    table,
    logs: [
      { subject: table, columns: rowKeyColumns(table), addedOnly: false },
      ...(backupTable(table).scope === "per-item" && !namesItemFirst(table) ? [ITEM_TOUCH] : []),
      ...carriedBy(table),
      ...(file === null ? [] : [{ subject: FILE_CHANGES, columns: [file.key], addedOnly: true }]),
    ],
  };
}

const ITEM_RECORD_SOURCES: ReadonlyArray<ChangeSource> = [
  { table: "pending_pages", logs: [ITEM_TOUCH] },
  {
    table: "jobs",
    logs: [ITEM_TOUCH],
    updates: {
      of: "state",
      when: `(OLD.\`state\` = '${JOB_DONE}') IS NOT (NEW.\`state\` = '${JOB_DONE}')`,
    },
  },
];

export const CHANGE_SOURCES: ReadonlyArray<ChangeSource> = [
  ...Object.keys(BACKUP_TABLES).map((table) => exportedSource(table)),
  ...ITEM_RECORD_SOURCES,
];

export function clearedLibraryChanges(db: Database) {
  return db.delete(libraryChanges).where(
    notExists(
      db
        .select({ one: sql`1` })
        .from(exportRuns)
        .where(sql`${exportRuns.state} = 'running'`),
    ),
  );
}
