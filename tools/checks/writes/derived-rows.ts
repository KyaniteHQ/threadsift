import type { SQLiteTable } from "drizzle-orm/sqlite-core";

import type { BOT_TASK_KINDS } from "../../../src/core/compose/bot-kinds.ts";
import type { WaitReason } from "../../../src/core/contract/job-contract.ts";
import type * as schema from "../../../src/core/schema/schema.ts";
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

const OPEN_READ = "a job whose read the Grok Bot already does waits for that read";

const OWN_LIMIT = "the limits of the owner change nothing about the rate that X allows";

const BOT_READS_NO_API = "a fetch that waits for the X API was not given to the Grok Bot";

const DIGEST_AHEAD =
  "a Digest ahead of its Item exists only after a Restore, and the next Digest drops what was made from it";

const READ_BESIDE_LANGUAGE = "it is read beside the language and decides nothing here";

const FILED_ANEW = "the post is the same, and a new pick would cost an AI call for each Item";

const NEXT_QUESTION =
  "a tidying reads it again before it writes, so no waiting question goes stale";

const OWN_FACTS = [] as const;

export const KEPT_BY_TRIGGERS = [] as const;

const BOT_INPUTS: Readonly<Record<keyof typeof BOT_TASK_KINDS.work, UnitId>> = {
  digest: "src/features/digest/core/digest-input.ts#digestInput",
  related_pick: "src/features/related/core/related-input.ts#readPick",
  tidy: "src/features/catalog/core/tidy-kind.ts#readLibrary",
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
    decidedBy: Object.values(BOT_INPUTS),
    alsoReads: {
      "items.source": "it never changes",
      "items.savedAt": "it never changes",
      "searchParts.kind": "the search only finds the candidates",
      "aiSettingsRevision.revision": READ_BESIDE_LANGUAGE,
      "itemRevisions.revision": NEXT_QUESTION,
      "tidyings.caller": NEXT_QUESTION,
      "tidyings.steps": NEXT_QUESTION,
      "tidyings.undoneAt": NEXT_QUESTION,
    },
    from: [
      { table: "grokBotSettings" },
      { table: "settings", columns: ["provider"] },
      { table: "aiSettingsRevision", columns: ["language"] },
      { table: "digests" },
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
  passkeys: OWN_FACTS,
  spentPasskeyChallenges: OWN_FACTS,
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
        "src/core/jobs/job-engine.ts#runningGivenBack": "the job stays open and keeps its task",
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
  waitingLinks: OWN_FACTS,
  topics: OWN_FACTS,
  tags: OWN_FACTS,
  tidyings: OWN_FACTS,
  tidiedItems: OWN_FACTS,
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
  items: OWN_FACTS,
  githubRepos: OWN_FACTS,
  itemRevisions: KEPT_BY_TRIGGERS,
  itemTags: OWN_FACTS,
  jobs: [
    ...WAITING_JOBS,
    {
      operations: ["insert"],
      from: [
        {
          table: "settings",
          columns: ["provider", "model", "effort", "cliChoice"],
        },
        { table: "grokBotSettings", operations: ["insert", "update"] },
      ],
      because: "a Digest that failed for the old connection opens again",
      unaffected: {
        "src/features/ai/core/bot-provider.ts#preparedBot":
          "saveWithDigests opens the Digests in the batch that runs this write",
        "src/features/ai/core/ai-settings.ts#preparedCli":
          "saveWithDigests opens the Digests in the batch that runs this write",
      },
    },
  ],
  scheduledRuns: OWN_FACTS,
  fileCleaning: OWN_FACTS,
  libraryChanges: KEPT_BY_TRIGGERS,
  restoreChanges: OWN_FACTS,
  media: OWN_FACTS,
  notes: OWN_FACTS,
  pendingPages: OWN_FACTS,
  relatedItems: [
    {
      from: [
        { table: "digests", columns: ["title", "keyPoints"] },
        { table: "itemTags" },
        { table: "items", columns: ["topicId"], operations: ["update"] },
        { table: "topics", columns: ["name"], operations: ["update"] },
        { table: "tags", columns: ["name"], operations: ["update"] },
      ],
      because:
        "the reason of a Related Item is written from the title, Topic, Tags and key points of both Items",
      unaffected: {
        "src/features/item/core/item-publish.ts#publishFetched": DIGEST_AHEAD,
        "src/features/item/core/publish-sequence.ts#storedSequence": DIGEST_AHEAD,
        "src/features/catalog/core/tidy-kind.ts#tidyWrites": FILED_ANEW,
        "src/features/catalog/core/tidyings.ts#undoTidying": FILED_ANEW,
        "src/features/catalog/core/correction.ts#correctItems": FILED_ANEW,
      },
    },
  ],
  restoreRuns: OWN_FACTS,
  itemFileObjects: OWN_FACTS,
  searchParts: [
    {
      from: [
        { table: "digests", columns: ["title", "keyPoints", "fromComments"] },
        {
          table: "items",
          columns: ["title", "author", "community", "topicId", "postText", "postTextKey"],
          operations: ["update"],
        },
        { table: "itemTags" },
        { table: "topics", columns: ["name"], operations: ["update"] },
        { table: "tags", columns: ["name"], operations: ["update"] },
        { table: "threadComments" },
        { table: "githubRepos" },
        { table: "notes" },
        { table: "highlights", columns: ["exact", "note"] },
      ],
      because: "the search index holds a copy of them",
      unaffected: {
        "src/features/backup/core/restore-files.ts#filesUnit":
          "the search phase of the Restore comes next and indexes every Item again",
      },
    },
  ],
  suppliedDigests: OWN_FACTS,
  threads: OWN_FACTS,
  threadComments: OWN_FACTS,
  xPosts: OWN_FACTS,
  xAuthors: OWN_FACTS,
  threadsiftBot: OWN_FACTS,
  xApiSettings: OWN_FACTS,
  xApiSpend: OWN_FACTS,
  xApiAnswers: OWN_FACTS,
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
  aiSettingsRevision: ["id", "revision"],
  databaseIdentity: ["id"],
  digests: ["id", "itemId", "commentsRead", "generation", "createdAt"],
  items: [
    "id",
    "source",
    "kind",
    "normalizedUrl",
    "originalUrl",
    "savedAt",
    "postedAt",
    "fetchedAt",
    "digestMarker",
    "readingProgress",
    "opened",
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
    "noteRevision",
  ],
  jobs: [
    "id",
    "kind",
    "itemId",
    "exportId",
    "restoreId",
    "address",
    "attempts",
    "claims",
    "staleRequeues",
    "attemptGeneration",
    "attemptSupplied",
    "nextAttemptAt",
    "claimExpires",
    "waitReason",
  ],
  settings: ["id"],
  tags: ["id", "key"],
  topics: ["id", "key"],
  xApiSettings: ["id", "itemLimitMicros", "dayLimitMicros", "checkLimitMicros"],
  xApiSpend: ["day", "posts", "users", "checkMicros"],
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
      "items.generation": "advancing the Item keeps every previously eligible Digest current",
      "digests.generation":
        "a replacement has a new Digest id and the answer checks the id and generation",
      "items.savedAt": "it orders the candidates and never changes",
      "searchParts.kind": "the search only finds the candidates",
      "aiSettingsRevision.language": "a new language counts from the next comparison",
      "aiSettingsRevision.revision": READ_BESIDE_LANGUAGE,
    },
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
    "src/features/digest/core/digest-kind.ts#digestKind":
      "the job engine enqueues what a closed job opened",
    "src/features/ai/core/bot-task-rows.ts#countedRefusal":
      "the caller enqueues the job when the task is sent again",
    "src/features/backup/core/restore-start.ts#opened": "startRestore enqueues the job it returns",
    "src/features/x/core/x-api-spend.ts#settled":
      "a fetch that waits for the X API budget can wait for the next minute tick",
    "src/core/digest-state/digest-sweep.ts#sweepDigests":
      "the sweep of the next minute enqueues what this one opened",
  },
};
