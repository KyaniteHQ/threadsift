import { DatabaseSync } from "node:sqlite";

import { getTableColumns, getTableName } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

import { MERGE_KINDS, PROPOSAL_KINDS } from "../src/core/contract/proposal-contract.ts";
import type {
  MergeKind,
  ProposalKind,
  ProposalState,
} from "../src/core/contract/proposal-contract.ts";
import { SUBJECT_TABLE } from "../src/core/schema/schema.ts";
import type { proposals } from "../src/core/schema/schema.ts";
import type { Instance } from "./instance.ts";

export type SeedState = ProposalState | "applying";

interface Seed extends Readonly<
  Partial<Pick<typeof proposals.$inferSelect, "id" | "reason" | "createdAt">>
> {
  readonly state?: SeedState;
  readonly run?: Readonly<{ cursor: number; moved: number; revision: number }>;
}

const MERGES: ReadonlySet<ProposalKind> = new Set(MERGE_KINDS);

function seedReason(kind: ProposalKind, state: SeedState = "open"): string | null {
  return MERGES.has(kind) || (kind === "items-disagree" && state !== "accepted")
    ? "A reason."
    : null;
}

const DECLINED_TABLE = {
  "tag-merge": "declined_tag_pairs",
  "topic-merge": "declined_topic_pairs",
} as const satisfies Readonly<Record<MergeKind, string>>;

function subjectTable(kind: ProposalKind): string {
  return getTableName(SUBJECT_TABLE[kind]);
}

type SubjectOf<Kind extends ProposalKind> = Kind extends ProposalKind
  ? Readonly<Omit<(typeof SUBJECT_TABLE)[Kind]["$inferInsert"], "proposalId" | "kind">>
  : never;

export function seedProposal<Kind extends ProposalKind>(
  instance: Instance,
  kind: Kind,
  subject: SubjectOf<Kind>,
  { id, state = "open", reason = seedReason(kind, state), createdAt = 1, run }: Readonly<Seed> = {},
): number {
  const given: Readonly<Partial<Record<string, number>>> = subject;
  const columns = Object.entries(getTableColumns<SQLiteTable>(SUBJECT_TABLE[kind])).flatMap(
    ([key, { name }]) => {
      const value = given[key];

      return value === undefined ? [] : [{ name, value }];
    },
  );

  using database = new DatabaseSync(instance.databaseFile);

  database.exec("begin immediate");

  const head = database
    .prepare(
      "insert into proposals (id, kind, reason, state, created_at) values (?, ?, ?, ?, ?) returning id",
    )
    .get(id ?? null, kind, reason, state === "applying" ? "accepted" : state, createdAt);

  const proposalId = Number(head?.["id"]);

  database
    .prepare(
      `insert into ${subjectTable(kind)} (proposal_id, kind, ${columns.map(({ name }) => name).join(", ")}) values (?, ?, ${columns.map(() => "?").join(", ")})`,
    )
    .run(proposalId, kind, ...columns.map(({ value }) => value));

  if (state === "applying") {
    database
      .prepare(
        "insert into merge_runs (proposal_id, kind, cursor, moved, revision) values (?, ?, ?, ?, ?)",
      )
      .run(proposalId, kind, run?.cursor ?? null, run?.moved ?? 0, run?.revision ?? 0);
  }

  database.exec("commit");

  return proposalId;
}

export function seedDeclined(
  instance: Instance,
  kind: MergeKind,
  [first, second]: readonly [number, number],
): void {
  instance.database.exec(
    `insert into ${DECLINED_TABLE[kind]} (low_id, high_id) values (?, ?)`,
    Math.min(first, second),
    Math.max(first, second),
  );
}

export function headsOf(instance: Instance): ReadonlyArray<readonly [number, string]> {
  using database = new DatabaseSync(instance.databaseFile, { readOnly: true });

  return database
    .prepare("select id, state from proposals order by id")
    .all()
    .map((row) => [Number(row["id"]), String(row["state"])] as const);
}

export function removeProposals(instance: Instance): void {
  instance.database.script(
    [
      "delete from merge_runs;",
      ...PROPOSAL_KINDS.map((kind) => `delete from ${subjectTable(kind)};`),
      "delete from proposals;",
      ...Object.values(DECLINED_TABLE).map((table) => `delete from ${table};`),
    ].join("\n"),
  );
}
