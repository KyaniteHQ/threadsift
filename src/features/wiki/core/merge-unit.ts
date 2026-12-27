import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import type { MergeKind } from "../../../core/contract/proposal-contract.ts";
import type { OpeningWrite } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { CatalogTable } from "../../../core/schema/catalog-tables.ts";
import type { SUBJECT_TABLE, mergeRuns, pins, tags, topics } from "../../../core/schema/schema.ts";
import type { OwnSubjects } from "./proposal-lifecycle.ts";

export type Side = Readonly<CatalogTable["$inferSelect"]>;

export interface MergeSides {
  readonly from: Side;
  readonly into: Side;
}

export interface MergeRow
  extends MergeSides, Readonly<Pick<typeof mergeRuns.$inferSelect, "cursor" | "revision">> {
  readonly kind: MergeKind;
}

type Writes = ReadonlyArray<BatchItem<"sqlite">>;

interface Link {
  readonly entry: SQLiteColumn;
  readonly item: SQLiteColumn;
}

export interface UnitContext extends MergeSides, Pick<MergeRow, "cursor"> {
  readonly db: Database;
  readonly gone: SQL;
}

export interface UnitPlan {
  readonly moving: SQL;
  readonly moves: Writes;
  readonly cursor: number | null;
  readonly before: Writes;
  readonly wakes: ReadonlyArray<OpeningWrite>;
}

interface MergeTables {
  readonly "tag-merge": typeof tags;
  readonly "topic-merge": typeof topics;
}

interface MergeLists {
  readonly "tag-merge": "tags";
  readonly "topic-merge": "topics";
}

interface MergeEnds {
  readonly "tag-merge": readonly ["fromTagId", "intoTagId"];
  readonly "topic-merge": readonly ["fromTopicId", "intoTopicId"];
}

interface MergeLogs {
  readonly "tag-merge": "merge";
  readonly "topic-merge": "merge-topic";
}

type Subject = Readonly<SQLWrapper>;

type SubjectTable<Kind extends MergeKind> = (typeof SUBJECT_TABLE)[Kind];

interface Spec<Kind extends MergeKind> {
  readonly table: MergeTables[Kind];
  readonly listed: MergeLists[Kind];
  readonly subject: SubjectTable<Kind>;
  readonly from: SubjectTable<Kind>[Extract<keyof SubjectTable<Kind>, MergeEnds[Kind][0]>];
  readonly into: SubjectTable<Kind>[Extract<keyof SubjectTable<Kind>, MergeEnds[Kind][1]>];
  readonly subjects: (from: Subject, into: Subject) => OwnSubjects<Kind>;
  readonly pin: {
    readonly column: (typeof pins)[MergeEnds[Kind][1]];
    readonly set: (id: number) => { readonly [Key in MergeEnds[Kind][1]]: number };
  };
  readonly itemLink: Link;
  readonly alsoLinked: ReadonlyArray<SQLiteColumn>;
  readonly log: MergeLogs[Kind];
  readonly plan: (context: Readonly<UnitContext>) => Promise<UnitPlan>;
  readonly stage: string;
  readonly label: string;
  readonly event: string;
  readonly instructions: string;
}

export type MergeSpecs = { readonly [Kind in MergeKind]: Spec<Kind> };

export type MergeKindSpec = MergeSpecs[MergeKind];
