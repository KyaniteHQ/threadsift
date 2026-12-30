import { asc, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import { fitsAiInput } from "../../../core/contract/ai-contract.ts";
import { DigestIdSchema } from "../../../core/contract/digest-schema.ts";
import type { ReadingLanguage } from "../../../core/contract/reading-language.ts";
import {
  digestOn,
  linkedTagIds,
  linkedTagNames,
} from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { digests, items, topics } from "../../../core/schema/schema.ts";
import { readRevision, revisionOf } from "../../ai/core/ai-settings-revision.ts";
import { similarItems } from "../../item/core/similar-items.ts";
import { relatedTerms } from "./related-candidates.ts";

export const VersionSchema = z
  .object({
    id: z.number().int().positive(),
    digest: DigestIdSchema,
    tagIds: z.string(),
    topicId: z.number().int().positive().nullable(),
  })
  .readonly();

export type Version = z.output<typeof VersionSchema>;

export interface PickItem extends Version {
  readonly title: string;
  readonly keyPoints: ReadonlyArray<string>;
  readonly topic: string | null;
  readonly tags: ReadonlyArray<string>;
}

interface Versions {
  readonly source: Version;
  readonly sent: ReadonlyArray<Version>;
}

export function versionOf({ id, digest, tagIds, topicId }: Readonly<PickItem>): Version {
  return { id, digest, tagIds, topicId };
}

function seen(field: keyof Version): SQL {
  return sql`json_extract(seen.value, ${`$.${field}`})`;
}

function unchangedDigests(reads: ReadonlyArray<Version>): SQL {
  return sql`select ${seen("id")} from json_each(${JSON.stringify(reads)}) as seen join ${items} on ${items.id} = ${seen("id")} join ${digests} on ${digestOn("current")} where ${digests.id} = ${seen("digest")} and ${items.topicId} is ${seen("topicId")} and ${linkedTagIds(seen("id"))} = ${seen("tagIds")}`;
}

export function versionsHold({ source, sent }: Readonly<Versions>): SQL {
  const reads = [source, ...sent];

  return sql`(select count(*) from (${unchangedDigests(reads)})) = ${reads.length}`;
}

function storedDigests(db: Database) {
  return db
    .select({
      id: digests.itemId,
      digest: digests.id,
      title: digests.title,
      keyPoints: digests.keyPoints,
      topicId: items.topicId,
      topic: topics.name,
      tags: linkedTagNames(digests.itemId),
      tagIds: linkedTagIds(digests.itemId),
    })
    .from(digests)
    .innerJoin(items, digestOn("current"))
    .leftJoin(topics, eq(topics.id, items.topicId));
}

export type PickRead =
  | { readonly kind: "absent" }
  | {
      readonly kind: "read";
      readonly source: PickItem;
      readonly candidates: ReadonlyArray<PickItem>;
      readonly language: ReadingLanguage;
    };

export type PickPrompt =
  | { readonly kind: "empty" }
  | { readonly kind: "refused"; readonly reason: "source-over-cap" | "none-fit" }
  | { readonly kind: "ask"; readonly input: string; readonly sent: ReadonlyArray<PickItem> };

const CANDIDATES_MAX = 20;

export function candidateDigests(
  db: Database,
  sourceId: number,
  terms: ReadonlyArray<string>,
): Promise<ReadonlyArray<PickItem>> {
  const ranked = similarItems(db, { itemId: sourceId, terms, most: CANDIDATES_MAX });

  return storedDigests(db)
    .innerJoin(ranked, eq(ranked.id, digests.itemId))
    .orderBy(asc(ranked.place));
}

export async function readPick(db: Database, itemId: number): Promise<PickRead> {
  const [[source], revision] = await db.batch([
    storedDigests(db).where(eq(digests.itemId, itemId)),
    readRevision(db),
  ]);

  if (source === undefined) return { kind: "absent" };

  const candidates = await candidateDigests(db, itemId, relatedTerms(source));

  return { kind: "read", source, candidates, language: revisionOf(revision).language };
}

function sentItem({ id, title, topic, tags, keyPoints }: PickItem) {
  return { id, title, topic, tags, keyPoints };
}

function promptJson(source: PickItem, candidates: ReadonlyArray<PickItem>): string {
  return JSON.stringify({
    source: sentItem(source),
    candidates: candidates.map((candidate) => sentItem(candidate)),
  });
}

export function pickPrompt({
  source,
  candidates,
}: Readonly<Pick<Extract<PickRead, { kind: "read" }>, "source" | "candidates">>): PickPrompt {
  if (candidates.length === 0) return { kind: "empty" };

  if (!fitsAiInput(promptJson(source, []))) {
    return { kind: "refused", reason: "source-over-cap" };
  }

  const sent: Array<PickItem> = [];

  for (const candidate of candidates) {
    if (fitsAiInput(promptJson(source, [...sent, candidate]))) sent.push(candidate);
  }

  return sent.length === 0
    ? { kind: "refused", reason: "none-fit" }
    : { kind: "ask", input: promptJson(source, sent), sent };
}
