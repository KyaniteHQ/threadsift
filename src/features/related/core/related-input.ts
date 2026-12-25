import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import { fitsAiInput } from "../../../core/contract/ai-contract.ts";
import { DigestIdSchema } from "../../../core/contract/digest-schema.ts";
import { linkedTagIds, linkedTagNames } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { digests, items, topics } from "../../../core/schema/schema.ts";
import { candidateIds, relatedTerms } from "./related-candidates.ts";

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
  readonly summary: string;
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
  return sql`select ${seen("id")} from json_each(${JSON.stringify(reads)}) as seen where (select ${digests.id} from ${digests} where ${digests.itemId} = ${seen("id")}) is ${seen("digest")} and (select ${items.topicId} from ${items} where ${items.id} = ${seen("id")}) is ${seen("topicId")} and ${linkedTagIds(seen("id"))} = ${seen("tagIds")}`;
}

export function versionsHold({ source, sent }: Readonly<Versions>): SQL {
  const reads = [source, ...sent];

  return sql`(select count(*) from (${unchangedDigests(reads)})) = ${reads.length}`;
}

function allStoredDigests(db: Database, itemIds: ReadonlyArray<number>) {
  return db
    .select({
      id: digests.itemId,
      digest: digests.id,
      title: digests.title,
      summary: digests.summary,
      topicId: items.topicId,
      topic: topics.name,
      tags: linkedTagNames(digests.itemId),
      tagIds: linkedTagIds(digests.itemId),
    })
    .from(digests)
    .innerJoin(items, eq(items.id, digests.itemId))
    .leftJoin(topics, eq(topics.id, items.topicId))
    .where(among(digests.itemId, itemIds));
}

export type PickRead =
  | { readonly kind: "absent" }
  | { readonly kind: "indexing" }
  | { readonly kind: "changing" }
  | {
      readonly kind: "read";
      readonly source: PickItem;
      readonly candidates: ReadonlyArray<PickItem>;
    };

type PickPrompt =
  | { readonly kind: "empty" }
  | { readonly kind: "refused"; readonly reason: "source-over-cap" | "none-fit" }
  | { readonly kind: "ask"; readonly input: string; readonly sent: ReadonlyArray<PickItem> };

const CANDIDATE_READS = 3;

async function candidateDigests(
  db: Database,
  sourceId: number,
  terms: ReadonlyArray<string>,
  reads = CANDIDATE_READS,
): Promise<ReadonlyArray<PickItem> | "indexing" | "changing"> {
  if (reads === 0) return "changing";

  const ids = await candidateIds(db, sourceId, terms);

  if (ids === "indexing") return ids;

  const rows = ids.length === 0 ? [] : await allStoredDigests(db, ids);
  const byId = new Map(rows.map((each) => [each.id, each]));

  return byId.size === ids.length
    ? ids.flatMap((id) => byId.get(id) ?? [])
    : candidateDigests(db, sourceId, terms, reads - 1);
}

export async function readPick(db: Database, itemId: number): Promise<PickRead> {
  const [source] = await allStoredDigests(db, [itemId]);

  if (source === undefined) return { kind: "absent" };

  const candidates = await candidateDigests(db, itemId, relatedTerms(source));

  if (candidates === "indexing" || candidates === "changing") return { kind: candidates };

  return { kind: "read", source, candidates };
}

function promptJson(source: PickItem, candidates: ReadonlyArray<PickItem>): string {
  return JSON.stringify({
    source: {
      id: source.id,
      title: source.title,
      topic: source.topic,
      tags: source.tags,
      summary: source.summary,
    },
    candidates: candidates.map(({ id, title, topic, summary }) => ({ id, title, topic, summary })),
  });
}

export function pickPrompt({
  source,
  candidates,
}: Readonly<Extract<PickRead, { kind: "read" }>>): PickPrompt {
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
