import type { SQLiteTable } from "drizzle-orm/sqlite-core";

import type { WaitReason } from "../src/core/contract/job-contract.ts";
import type * as schema from "../src/core/schema/schema.ts";
import type { QueueRule, Touched } from "./stored-state-rules.ts";

type Schema = typeof schema;

type TableName = {
  [Name in keyof Schema]: Schema[Name] extends SQLiteTable ? Name : never;
}[keyof Schema];

type ColumnOf<Table extends TableName> = keyof Schema[Table]["$inferSelect"] & string;

type Source = { [Table in TableName]: Touched<Table, ColumnOf<Table>> }[TableName];

interface DerivedRows<Table extends TableName> extends Omit<
  Touched<Table, ColumnOf<Table>>,
  "table"
> {
  readonly from: ReadonlyArray<Source>;
  readonly because: string;
  readonly unaffected?: Readonly<Record<string, string>>;
}

const OWN_FACTS = [] as const;

const KEPT_BY_TRIGGERS = [] as const;

const WAIT_ENDS: Readonly<Record<WaitReason, ReadonlyArray<Source>>> = {
  "github-rate-limit": [
    { table: "githubSettings" },
    { table: "githubCooldown", operations: ["delete"] },
  ],
  "grok-bot": [
    { table: "grokBotSettings" },
    { table: "settings" },
    { table: "digests" },
    { table: "topicPages", columns: ["overview"] },
    { table: "items", columns: ["generation", "topicId"], operations: ["update"] },
  ],
  "reddit-limit": [{ table: "redditAccount" }],
  "x-verify": [],
  "x-api-budget": [
    { table: "grokBotSettings" },
    { table: "xApiSettings" },
    { table: "xSettings" },
    { table: "xApiSpend", columns: ["micros"], operations: ["update"] },
  ],
  "x-api-rate": [{ table: "xApiSettings", columns: ["sealedToken"] }, { table: "xSettings" }],
};

export const DERIVED_ROWS: {
  readonly [Table in TableName]: ReadonlyArray<DerivedRows<Table>>;
} = {
  owner: OWN_FACTS,
  databaseIdentity: OWN_FACTS,
  sessions: OWN_FACTS,
  spentResetCodes: OWN_FACTS,
  pendingOwnerKeys: OWN_FACTS,
  agentTokens: OWN_FACTS,
  instanceLook: OWN_FACTS,
  settings: OWN_FACTS,
  aiSettingsRevision: KEPT_BY_TRIGGERS,
  aiTasks: [
    {
      columns: ["state"],
      from: [{ table: "jobs", columns: ["state"], operations: ["update", "delete"] }],
      because: "a task ends with the job that waits for its answer",
      unaffected: {
        claim: "a claim starts a job",
        queueLater: "the job stays open and keeps its task",
        deleteExport: "an Export job has no task",
        cancelledUnwritten: "a Restore job has no task",
        undoing: "a Restore job has no task",
      },
    },
    {
      columns: ["state"],
      from: [{ table: "databaseIdentity", columns: ["value"], operations: ["update"] }],
      because: "a Restore replaces the library that the open tasks are about",
      unaffected: { tablesUnit: "a merged Restore keeps the tasks of the library it adds to" },
    },
  ],
  itemAliases: OWN_FACTS,
  topics: OWN_FACTS,
  tags: OWN_FACTS,
  catalogVersion: OWN_FACTS,
  digests: OWN_FACTS,
  digestXPosts: OWN_FACTS,
  exportRuns: OWN_FACTS,
  githubSettings: OWN_FACTS,
  githubCooldown: [
    {
      from: [{ table: "githubSettings" }],
      because: "GitHub counts requests for each token, so a cooldown belongs to the token it met",
    },
  ],
  grokBotSettings: OWN_FACTS,
  guards: OWN_FACTS,
  highlights: OWN_FACTS,
  imports: OWN_FACTS,
  bookmarkWindow: OWN_FACTS,
  items: [
    {
      columns: ["readingProgress"],
      from: [{ table: "items", columns: ["generation"], operations: ["update"] }],
      because: "the Reading progress is a place in the text that a new generation replaces",
    },
    {
      columns: ["articleWords"],
      from: [{ table: "items", columns: ["postText", "postTextKey"], operations: ["update"] }],
      because: "it counts the words of the text",
      unaffected: { withdrawnPost: "only an article counts its words, and this Item is an X post" },
    },
  ],
  githubRepos: OWN_FACTS,
  itemRevisions: KEPT_BY_TRIGGERS,
  itemTags: OWN_FACTS,
  jobs: [
    {
      columns: ["nextAttemptAt"],
      operations: ["update"],
      from: Object.values(WAIT_ENDS).flat(),
      because: "a waiting job runs when its reason to wait ends, not at its old retry time",
      unaffected: {
        clearRefusals: "a refusal count holds no fetch back",
        confirmAccount: "no fetch waits for an expired account",
        preparedBot: "saveWithDigests wakes the jobs in the batch that runs this write",
        recordWindow: "an answer never shortens the wait it finds",
        takeTurn: "the end of the turn wakes the next fetch",
      },
    },
    {
      operations: ["insert"],
      from: [{ table: "settings" }, { table: "grokBotSettings", operations: ["insert", "update"] }],
      because: "a Digest that failed for the old connection opens again",
      unaffected: {
        committed: "reopenedWhileStored opens the Digests once the new key works",
        preparedBot: "saveWithDigests opens the Digests in the batch that runs this write",
        preparedSave: "saveWithDigests opens the Digests in the batch that runs this write",
      },
    },
  ],
  scheduledRuns: OWN_FACTS,
  fileCleaning: OWN_FACTS,
  libraryChanges: KEPT_BY_TRIGGERS,
  restoreChanges: KEPT_BY_TRIGGERS,
  logEntries: OWN_FACTS,
  logStart: OWN_FACTS,
  media: OWN_FACTS,
  notes: OWN_FACTS,
  openrouterConnectTransactions: OWN_FACTS,
  pendingPages: OWN_FACTS,
  pins: OWN_FACTS,
  disagreementPins: OWN_FACTS,
  proposals: OWN_FACTS,
  mergeRuns: OWN_FACTS,
  declinedTagPairs: OWN_FACTS,
  declinedTopicPairs: OWN_FACTS,
  tagMergeProposals: OWN_FACTS,
  topicMergeProposals: OWN_FACTS,
  highlightLostProposals: OWN_FACTS,
  overviewGapProposals: OWN_FACTS,
  itemsDisagreeProposals: OWN_FACTS,
  redditAccount: OWN_FACTS,
  redditSettings: OWN_FACTS,
  relatedItems: [
    {
      from: [
        { table: "digests", columns: ["title", "summary"] },
        { table: "itemTags" },
        { table: "items", columns: ["topicId"], operations: ["update"] },
      ],
      because:
        "the reason of a Related Item is written from the title, Topic, Tags and Summary of both Items",
      unaffected: {
        publishFetched:
          "a Digest ahead of its Item exists only after a Restore, and the next Digest drops the links",
        storedSequence:
          "a Digest ahead of its Item exists only after a Restore, and the next Digest drops the links",
      },
    },
  ],
  restoreRuns: OWN_FACTS,
  itemFileObjects: OWN_FACTS,
  searchParts: [
    {
      from: [
        { table: "digests", columns: ["title", "summary", "keyPoints"] },
        { table: "items", columns: ["title", "author", "postText"], operations: ["update"] },
        { table: "itemTags" },
        { table: "notes" },
        { table: "highlights", columns: ["exact"] },
      ],
      because: "the search index holds a copy of them",
    },
  ],
  suppliedDigests: OWN_FACTS,
  threads: OWN_FACTS,
  threadComments: OWN_FACTS,
  xPosts: OWN_FACTS,
  xAuthors: OWN_FACTS,
  threadsiftBot: OWN_FACTS,
  topicPages: [
    {
      from: [{ table: "items", columns: ["topicId"], operations: ["update", "delete"] }],
      because: "a Topic overview cites the Items of its Topic",
    },
  ],
  topicChecks: OWN_FACTS,
  vaultSettings: OWN_FACTS,
  mirrorNotes: [
    {
      from: [
        { table: "digests", columns: ["title", "summary", "keyPoints"] },
        { table: "items", columns: ["title", "topicId"] },
        { table: "itemTags" },
        { table: "notes" },
        { table: "highlights" },
        { table: "relatedItems" },
        { table: "topicPages", columns: ["overview"] },
        { table: "topics", columns: ["name"], operations: ["update", "delete"] },
        { table: "logEntries" },
      ],
      because: "a Vault note repeats them",
      unaffected: {
        anchoredAttempt: "the outcome that it extends queues the note of the Item",
        startRestore: "the end of the Restore queues every note",
      },
    },
  ],
  mirrorFiles: OWN_FACTS,
  xApiSettings: OWN_FACTS,
  xApiSpend: OWN_FACTS,
  xApiItemSpend: OWN_FACTS,
  xChecks: [
    {
      from: [{ table: "databaseIdentity", columns: ["value"], operations: ["update"] }],
      because: "the progress of a check belongs to the library that a Restore replaces",
    },
  ],
  xSettings: OWN_FACTS,
  xVerifications: OWN_FACTS,
};

export const DUE_JOBS: QueueRule = {
  due: [
    { table: "jobs", operations: ["insert"] },
    { table: "jobs", columns: ["nextAttemptAt"], operations: ["update"] },
  ],
  told: ["wake", "enqueue"],
  unaffected: {
    attemptUnits: "the job engine enqueues what a closed job opened",
    countedRefusal: "the caller enqueues the job when the task is sent again",
    opened: "startRestore enqueues the job it returns",
    placedDigest: "it only builds the writes, and the job engine enqueues what they open",
    settled: "a fetch that waits for the X API budget can wait for the next minute tick",
    sweepDigests: "the sweep of the next minute enqueues what this one opened",
  },
};
