import type { SQLiteTable } from "drizzle-orm/sqlite-core";

import type { BOT_TASK_KINDS } from "../src/core/compose/bot-kinds.ts";
import type { WaitReason } from "../src/core/contract/job-contract.ts";
import type * as schema from "../src/core/schema/schema.ts";
import type { Exemptions, Making, QueueRule, Touched, UnitId } from "./stored-state-rules.ts";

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
  readonly naming?: string;
  readonly unaffected?: Exemptions;
}

const NO_ARTICLE = "only an article counts its words, and this Item is an X post";

const FAILED_READ = "a failed read brings no text, and the update sets only how it failed";

const DECIDED_PAIR = "a decided pair is left out when the answer is stored";

const OPEN_READ = "a job whose read the Grok Bot already does waits for that read";

const OWN_LIMIT = "the limits of the owner change nothing about the rate that X allows";

const BOT_READS_NO_API = "a fetch that waits for the X API was not given to the Grok Bot";

const DIGEST_AHEAD =
  "a Digest ahead of its Item exists only after a Restore, and the next Digest drops what was made from it";

const STORED_DIGEST = "it reads the stored Digest, whatever its generation";

const OWN_FACTS = [] as const;

export const KEPT_BY_TRIGGERS = [] as const;

const HOLDS_WHATEVER_CHANGES = null;

const BOT_INPUTS: Readonly<Record<keyof typeof BOT_TASK_KINDS.work, UnitId | null>> = {
  digest: "src/features/digest/core/digest-input.ts#digestInput",
  topic_overview: "src/features/wiki/core/topic-overview-input.ts#readOverview",
  related_pick: "src/features/related/core/related-input.ts#readPick",
  proposals: HOLDS_WHATEVER_CHANGES,
  topic_proposals: HOLDS_WHATEVER_CHANGES,
  disagreement_proposals: "src/features/wiki/core/disagreement-input.ts#readDisagreementInput",
};

interface WaitEnd {
  readonly decidedBy: ReadonlyArray<UnitId>;
  readonly alsoReads?: Making["alsoReads"];
  readonly from: ReadonlyArray<Source>;
  readonly unaffected?: Exemptions;
}

const WAIT_ENDS: Readonly<Record<WaitReason, WaitEnd>> = {
  "github-rate-limit": {
    decidedBy: ["src/features/github/core/github-reader.ts#githubReader"],
    from: [{ table: "githubSettings" }, { table: "githubCooldown", operations: ["delete"] }],
  },
  "grok-bot": {
    decidedBy: Object.values(BOT_INPUTS).filter((input) => input !== null),
    alsoReads: {
      "items.source": "it never changes",
      "items.savedAt": "it never changes",
      "disagreementPins.highDigest": DECIDED_PAIR,
      "disagreementPins.lowDigest": DECIDED_PAIR,
      "searchParts.folded": "the search only finds the candidates",
      "searchParts.kind": "the search only finds the candidates",
      "topicPages.revision": "it rises with each new overview",
      "topicPages.builtFrom": "it names the Digests of the overview",
      "topicChecks.members": "the check itself writes it when it ends",
      "proposals.kind": DECIDED_PAIR,
    },
    from: [
      { table: "grokBotSettings" },
      { table: "settings" },
      { table: "digests" },
      { table: "topicPages", columns: ["overview"] },
      {
        table: "items",
        columns: ["generation", "title", "postText", "topicId"],
        operations: ["update"],
      },
      { table: "threads" },
      { table: "threadComments" },
      { table: "itemTags" },
      { table: "tags", columns: ["name"], operations: ["update"] },
      { table: "topics", columns: ["name"], operations: ["update"] },
    ],
    unaffected: {
      "src/features/ai/core/bot-provider.ts#preparedBot":
        "a job waits for the Grok Bot only while the Grok Bot is chosen already",
      "src/features/item/core/thread-selection.ts#keptSelection":
        "the job that stores a Digest keeps its comments, so no other job waits for them",
      "src/features/paste/core/unresolved-save.ts#refreshedFailure": FAILED_READ,
      "src/features/wiki/core/tag-rewrite.ts#readRewrite":
        "planTagUnit, its only caller, wakes the jobs in the same unit",
    },
  },
  "reddit-limit": {
    decidedBy: ["src/features/reddit/core/reddit-account-queue.ts#takeTurn"],
    from: [{ table: "redditAccount" }],
    unaffected: {
      "src/features/reddit/core/reddit-account-queue.ts#takeTurn":
        "the end of the turn wakes the next fetch",
      "src/features/reddit/core/reddit-account-states.ts#clearRefusals":
        "a refusal count holds no fetch back",
      "src/features/reddit/core/reddit-account-states.ts#confirmAccount":
        "no fetch waits for an expired account",
      "src/features/reddit/core/reddit-account-states.ts#recordWindow":
        "an answer never shortens the wait it finds",
    },
  },
  "x-verify": { decidedBy: [], from: [] },
  "x-api-budget": {
    decidedBy: [
      "src/features/x/core/x-reader.ts#xRouteOf",
      "src/features/x/core/x-api-spend.ts#reserved",
    ],
    alsoReads: {
      "aiTasks.executor": OPEN_READ,
      "xApiSpend.day": "it is the key of the row",
      "xApiItemSpend.day": "it is the key of the row",
      "xApiItemSpend.micros": "it changes with the spend of the day",
    },
    from: [
      { table: "grokBotSettings" },
      { table: "xApiSettings" },
      { table: "xSettings" },
      { table: "xApiSpend", columns: ["micros"], operations: ["update"] },
    ],
    unaffected: { "src/features/ai/core/grok-bot-settings.ts#removeGrokBot": BOT_READS_NO_API },
  },
  "x-api-rate": {
    decidedBy: ["src/features/x/core/x-reader.ts#xRouteOf"],
    alsoReads: {
      "aiTasks.executor": OPEN_READ,
      "xApiSettings.itemLimitMicros": OWN_LIMIT,
      "xApiSettings.dayLimitMicros": OWN_LIMIT,
    },
    from: [
      { table: "grokBotSettings" },
      { table: "xApiSettings", columns: ["sealedToken"] },
      { table: "xSettings" },
    ],
    unaffected: {
      "src/features/ai/core/grok-bot-settings.ts#removeGrokBot": BOT_READS_NO_API,
      "src/features/x/core/x-api-token.ts#saveXApiLimits": OWN_LIMIT,
    },
  },
};

const WAITING_JOBS = Object.entries(WAIT_ENDS).map(
  ([reason, { from, unaffected = {} }]) =>
    ({
      columns: ["nextAttemptAt"],
      operations: ["update"],
      naming: reason,
      because: "a waiting job runs when its reason to wait ends, not at its old retry time",
      from,
      unaffected,
    }) as const,
);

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
        "src/core/jobs/job-engine.ts#claim": "a claim starts a job",
        "src/core/jobs/job-finish.ts#queueLater": "the job stays open and keeps its task",
        "src/core/jobs/job-close.ts#closeRunJobs": "the job of an Export or a Restore has no task",
      },
    },
    {
      columns: ["state"],
      from: [{ table: "databaseIdentity", columns: ["value"], operations: ["update"] }],
      because: "a Restore replaces the library that the open tasks are about",
      unaffected: {
        "src/features/backup/core/restore-records.ts#tablesUnit":
          "a merged Restore keeps the tasks of the library it adds to",
      },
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
      unaffected: {
        "src/features/x/core/x-check-withdraw.ts#withdrawnPost": NO_ARTICLE,
        "src/features/x/core/x-passage-withdraw.ts#attempted": NO_ARTICLE,
        "src/features/x/core/x-reply-drop.ts#attempted": NO_ARTICLE,
      },
    },
  ],
  githubRepos: OWN_FACTS,
  itemRevisions: KEPT_BY_TRIGGERS,
  itemTags: OWN_FACTS,
  jobs: [
    ...WAITING_JOBS,
    {
      operations: ["insert"],
      from: [{ table: "settings" }, { table: "grokBotSettings", operations: ["insert", "update"] }],
      because: "a Digest that failed for the old connection opens again",
      unaffected: {
        "src/features/ai/core/openrouter-save.ts#committed":
          "reopenedWhileStored opens the Digests once the new key works",
        "src/features/ai/core/bot-provider.ts#preparedBot":
          "saveWithDigests opens the Digests in the batch that runs this write",
        "src/features/ai/core/ai-settings.ts#preparedSave":
          "saveWithDigests opens the Digests in the batch that runs this write",
      },
    },
  ],
  scheduledRuns: OWN_FACTS,
  fileCleaning: OWN_FACTS,
  libraryChanges: KEPT_BY_TRIGGERS,
  restoreChanges: OWN_FACTS,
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
  redditAccount: [
    {
      columns: ["limitedUntil", "windowResetsAt"],
      from: [{ table: "redditAccount", columns: ["sealedSession"] }],
      because: "the pause belongs to the session that met the limit",
    },
  ],
  redditSettings: OWN_FACTS,
  relatedItems: [
    {
      from: [
        { table: "digests", columns: ["title", "summary"] },
        { table: "itemTags" },
        { table: "items", columns: ["topicId"], operations: ["update"] },
        { table: "topics", columns: ["name"], operations: ["update"] },
        { table: "tags", columns: ["name"], operations: ["update"] },
      ],
      because:
        "the reason of a Related Item is written from the title, Topic, Tags and Summary of both Items",
      unaffected: {
        "src/features/item/core/item-publish.ts#publishFetched": DIGEST_AHEAD,
        "src/features/item/core/publish-sequence.ts#storedSequence": DIGEST_AHEAD,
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
      unaffected: { "src/features/paste/core/unresolved-save.ts#refreshedFailure": FAILED_READ },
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
      from: [
        { table: "items", columns: ["topicId"], operations: ["update", "delete"] },
        { table: "digests", columns: ["title", "summary", "keyPoints"] },
        { table: "topics", columns: ["name"], operations: ["update"] },
      ],
      because: "a Topic overview is written from the Digests of the Items of its Topic",
      unaffected: {
        "src/features/item/core/item-publish.ts#publishFetched": DIGEST_AHEAD,
        "src/features/item/core/publish-sequence.ts#storedSequence": DIGEST_AHEAD,
      },
    },
  ],
  topicChecks: OWN_FACTS,
  vaultSettings: [
    {
      columns: ["nextAttemptAt", "rateFailures"],
      from: [
        {
          table: "vaultSettings",
          columns: ["sealedToken", "repository", "branch", "mode", "folder"],
        },
      ],
      because: "the pause belongs to the credential and the place that met the limit",
    },
  ],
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
        { table: "disagreementPins" },
      ],
      because: "a Vault note repeats them",
      unaffected: {
        "src/features/paste/core/unresolved-save.ts#refreshedFailure": FAILED_READ,
        "src/features/item/core/highlight-anchoring.ts#anchoredAttempt":
          "the outcome that it extends queues the note of the Item",
        "src/features/backup/core/restore-start.ts#startRestore":
          "the end of the Restore queues every note",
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

type SourceOfNothing = { readonly [Table in TableName]?: ReadonlyArray<ColumnOf<Table>> };

export const SOURCE_OF_NOTHING: SourceOfNothing = {
  databaseIdentity: ["id", "noOlderOn"],
  digests: [
    "id",
    "itemId",
    "commentsRead",
    "taskId",
    "provider",
    "model",
    "generation",
    "createdAt",
  ],
  items: [
    "id",
    "source",
    "kind",
    "normalizedUrl",
    "originalUrl",
    "savedAt",
    "community",
    "articleWords",
    "postedAt",
    "fetchedAt",
    "digestMarker",
    "readingProgress",
    "readToEnd",
    "resurfacedOn",
    "reason",
    "fetch",
    "xNote",
    "addedByToken",
  ],
  highlights: [
    "id",
    "itemId",
    "commentId",
    "prefix",
    "suffix",
    "hint",
    "createdAt",
    "status",
    "start",
  ],
  jobs: [
    "id",
    "kind",
    "itemId",
    "topicId",
    "exportId",
    "restoreId",
    "address",
    "attempts",
    "staleRequeues",
    "attemptGeneration",
    "attemptSupplied",
    "nextAttemptAt",
    "claimExpires",
    "waitReason",
    "singleCall",
  ],
  redditAccount: [
    "id",
    "state",
    "stateAt",
    "limitedUntil",
    "busyUntil",
    "busyJob",
    "busyAttempt",
    "queueHead",
    "lastRequestAt",
    "refusedCount",
    "refusedThreads",
    "refusalsClearedAt",
    "windowRemaining",
    "windowResetsAt",
    "connectedAt",
  ],
  tags: ["id", "key"],
  topicPages: ["topicId", "revision", "builtFrom", "failure", "updatedAt"],
  topics: ["id", "key"],
  vaultSettings: [
    "id",
    "leaseClaim",
    "leaseUntil",
    "nextAttemptAt",
    "rateFailures",
    "scanPending",
    "wikiPending",
    "itemNoteFormat",
  ],
  xApiSettings: ["id", "itemLimitMicros", "dayLimitMicros", "checkLimitMicros"],
  xApiSpend: ["day", "posts", "users", "xPosts", "checkMicros"],
};

export const DECIDED_WAITS: ReadonlyArray<Omit<Making, "to">> = Object.entries(WAIT_ENDS).flatMap(
  ([naming, { decidedBy, alsoReads = {}, from }]) =>
    decidedBy.length === 0 ? [] : [{ madeBy: decidedBy, alsoReads, from, naming }],
);

type MadeRows = Omit<Making, "from" | "to"> & { readonly table: TableName };

export const MADE_ROWS: ReadonlyArray<MadeRows> = [
  {
    table: "relatedItems",
    madeBy: ["src/features/related/core/related-input.ts#readPick"],
    alsoReads: {
      "items.savedAt": "it orders the candidates and never changes",
      "digests.generation": STORED_DIGEST,
      "items.generation": STORED_DIGEST,
      "searchParts.folded": "the search only finds the candidates",
      "searchParts.kind": "the search only finds the candidates",
    },
  },
  {
    table: "topicPages",
    madeBy: ["src/features/wiki/core/topic-overview-input.ts#readOverview"],
    alsoReads: {
      "digests.createdAt": "it only orders the Items, and changes with their Digest",
      "digests.generation": STORED_DIGEST,
      "items.generation": STORED_DIGEST,
    },
  },
  {
    table: "mirrorNotes",
    madeBy: ["src/features/vault/core/vault-wiki.ts#vaultWikiContent"],
    alsoReads: { "digests.generation": STORED_DIGEST, "items.generation": STORED_DIGEST },
  },
];

export const DUE_JOBS: QueueRule = {
  due: [
    { table: "jobs", operations: ["insert"] },
    { table: "jobs", columns: ["nextAttemptAt"], operations: ["update"] },
  ],
  told: ["wake", "enqueue"],
  unaffected: {
    "src/features/backup/core/restore-job.ts#attemptUnits":
      "the job engine enqueues what a closed job opened",
    "src/features/ai/core/bot-task-rows.ts#countedRefusal":
      "the caller enqueues the job when the task is sent again",
    "src/features/backup/core/restore-start.ts#opened": "startRestore enqueues the job it returns",
    "src/features/wiki/core/digest-placed.ts#placedDigest":
      "it only builds the writes, and the job engine enqueues what they open",
    "src/features/x/core/x-api-spend.ts#settled":
      "a fetch that waits for the X API budget can wait for the next minute tick",
    "src/core/digest-state/digest-sweep.ts#sweepDigests":
      "the sweep of the next minute enqueues what this one opened",
  },
};
