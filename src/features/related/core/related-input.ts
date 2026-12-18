import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import { fitsAiInput } from "../../../core/contract/ai-contract.ts";
import { renamedTags } from "../../../core/contract/catalog-key.ts";
import { DigestIdSchema } from "../../../core/contract/digest-schema.ts";
import type { Digest, DigestId } from "../../../core/contract/digest-schema.ts";
import type { Database } from "../../../core/kernel/database.ts";
import {
  allStoredDigests,
  readStoredDigest,
  unchangedDigests,
} from "../../../core/kernel/digest-stored.ts";
import type { StoredDigest } from "../../../core/kernel/digest-stored.ts";
import { logFailure } from "../../../core/kernel/failure-log.ts";
import { candidateIds, relatedTerms } from "./related-candidates.ts";

export interface PickItem {
  readonly id: number;
  readonly digest: DigestId;
  readonly title: string;
  readonly topic: string;
  readonly summary: string;
  readonly tags: ReadonlyArray<string>;
  readonly storedTags: string | null;
  readonly storedTopic: string;
}

export const VersionSchema = z
  .object({
    id: z.number().int().positive(),
    digest: DigestIdSchema,
    storedTags: z.string().nullable(),
    storedTopic: z.string(),
  })
  .readonly();

export type Version = z.output<typeof VersionSchema>;

interface Versions {
  readonly source: Version;
  readonly sent: ReadonlyArray<Version>;
}

export function versionOf(item: Readonly<PickItem>): Version {
  return {
    id: item.id,
    digest: item.digest,
    storedTags: item.storedTags,
    storedTopic: item.storedTopic,
  };
}

export function versionsHold({ source, sent }: Readonly<Versions>): SQL {
  const reads = [source, ...sent].map(({ id, digest, storedTags: tags, storedTopic: topic }) => ({
    id,
    digest,
    tags,
    topic,
  }));

  return sql`(select count(*) from (${unchangedDigests(reads)})) = ${reads.length}`;
}

export type PickRead =
  | { readonly kind: "absent" }
  | { readonly kind: "indexing" }
  | { readonly kind: "changing" }
  | {
      readonly kind: "unreadable";
      readonly source: Version;
    }
  | {
      readonly kind: "read";
      readonly source: PickItem;
      readonly candidates: ReadonlyArray<PickItem>;
    };

type PickPrompt =
  | { readonly kind: "empty" }
  | { readonly kind: "refused"; readonly reason: "source-over-cap" | "none-fit" }
  | { readonly kind: "ask"; readonly input: string; readonly sent: ReadonlyArray<PickItem> };

function pickItem(row: Readonly<StoredDigest>, digest: Readonly<Digest>): PickItem {
  const { title, topic, summary, tags } = digest;

  return {
    id: row.itemId,
    digest: row.id,
    title,
    topic,
    summary,
    tags,
    storedTags: row.tags,
    storedTopic: row.topic,
  };
}

function readableCandidate(row: Readonly<StoredDigest>) {
  const read = readStoredDigest(row.digest);

  if (read.kind === "readable") return [pickItem(row, read.digest)];

  logFailure("related-candidate-unreadable", { itemId: row.itemId }, read.cause);

  return [];
}

const CANDIDATE_READS = 3;

async function candidateDigests(
  db: Database,
  sourceId: number,
  terms: ReadonlyArray<string>,
  reads = CANDIDATE_READS,
): Promise<ReadonlyArray<StoredDigest> | "indexing" | "changing"> {
  if (reads === 0) return "changing";

  const ids = await candidateIds(db, sourceId, terms);

  if (ids === "indexing") return ids;

  const rows = ids.length === 0 ? [] : await allStoredDigests(db, ids);
  const byId = new Map(rows.map((each) => [each.itemId, each]));

  return byId.size === ids.length
    ? ids.flatMap((id) => byId.get(id) ?? [])
    : candidateDigests(db, sourceId, terms, reads - 1);
}

export async function readPick(db: Database, itemId: number): Promise<PickRead> {
  const [row] = await allStoredDigests(db, [itemId]);

  if (row === undefined) return { kind: "absent" };

  const read = readStoredDigest(row.digest);

  if (read.kind === "unreadable") {
    logFailure("related-digest-unreadable", { itemId }, read.cause);

    return {
      kind: "unreadable",
      source: { id: itemId, digest: row.id, storedTags: row.tags, storedTopic: row.topic },
    };
  }

  const source = pickItem(row, read.digest);

  const terms = relatedTerms(source);

  const rows = await candidateDigests(db, itemId, terms);

  if (rows === "indexing" || rows === "changing") return { kind: rows };

  return { kind: "read", source, candidates: rows.flatMap((each) => readableCandidate(each)) };
}

function promptJson(source: PickItem, candidates: ReadonlyArray<PickItem>): string {
  return JSON.stringify({
    source: {
      id: source.id,
      title: source.title,
      topic: source.topic,
      tags: renamedTags(source.tags, () => {}),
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
