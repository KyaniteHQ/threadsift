import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { catalogKey, renamedTags } from "../../../core/contract/catalog-key.ts";
import type { Digest } from "../../../core/contract/digest-schema.ts";
import type { MergeKind } from "../../../core/contract/proposal-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { pins, tags } from "../../../core/schema/schema.ts";
import { MERGE, acrossKinds } from "./merge-kinds.ts";
import type { Side } from "./merge-unit.ts";

interface Resolution {
  readonly kind: MergeKind;
  readonly key: string;
  readonly pin: string;
}

interface PinnedDigest {
  readonly tags: ReadonlyArray<string>;
  readonly topic: string;
  readonly renamed: boolean;
  readonly current: SQL;
}

export function mergePinWrites(
  db: Database,
  kind: MergeKind,
  { from, into }: Readonly<{ from: Side; into: Side }>,
) {
  const { pin } = MERGE[kind];
  const target = pin.set(into.id);

  return [
    db
      .insert(pins)
      .values({
        kind,
        fromKey: from.key,
        fromName: from.name,
        ...target,
        createdAt: Date.now(),
      })
      .onConflictDoUpdate({ target: [pins.kind, pins.fromKey], set: target }),
    db.update(pins).set(target).where(eq(pin.column, from.id)),
  ];
}

function pinToken(id: number, target: number): string {
  return `${String(id)}:${String(target)}`;
}

function resolutionHolds(resolutions: ReadonlyArray<Readonly<Resolution>>): SQL {
  const wanted = JSON.stringify(resolutions);

  return sql`not exists (select 1 from json_each(${wanted}) as wanted where coalesce((select ${pins.id} || ':' || ${acrossKinds((spec) => spec.pin.column)} from ${pins} where ${pins.kind} = json_extract(wanted.value, '$.kind') and ${pins.fromKey} = json_extract(wanted.value, '$.key')), '') <> json_extract(wanted.value, '$.pin'))`;
}

function resolutionOf(
  kind: MergeKind,
  key: string,
  row: Readonly<{ id: number; target: number }> | undefined,
): Resolution {
  return { kind, key, pin: row === undefined ? "" : pinToken(row.id, row.target) };
}

function pinsFor(db: Database, tagKeys: ReadonlyArray<string>, topicKey: string) {
  return db
    .select({
      kind: pins.kind,
      key: pins.fromKey,
      id: pins.id,
      target: acrossKinds<number>((spec) => spec.pin.column),
      intoName: acrossKinds<string>(
        ({ table, pin }) =>
          sql`(select ${table.name} from ${table} where ${table.id} = ${pin.column})`,
      ),
    })
    .from(pins)
    .where(
      or(
        and(eq(pins.kind, "tag-merge"), among(pins.fromKey, tagKeys)),
        and(eq(pins.kind, "topic-merge"), eq(pins.fromKey, topicKey)),
      ),
    );
}

export async function survivorOf(db: Database, kind: MergeKind, key: string): Promise<Side | null> {
  const { table, pin } = MERGE[kind];

  const [survivor] = await db
    .select({ id: table.id, key: table.key, name: table.name })
    .from(pins)
    .innerJoin(table, eq(table.id, pin.column))
    .where(and(eq(pins.kind, kind), eq(pins.fromKey, key)));

  return survivor ?? null;
}

type Named = Readonly<Pick<Digest, "tags" | "topic">>;

function keysOf(digest: Named) {
  return {
    tagKeys: [...new Set(digest.tags.map((name) => catalogKey(name)))],
    topicKey: catalogKey(digest.topic),
  };
}

export function pinReads(db: Database, digest: Named) {
  const { tagKeys, topicKey } = keysOf(digest);

  return [
    pinsFor(db, tagKeys, topicKey),
    db
      .select({ key: tags.key, name: tags.name })
      .from(tags)
      .where(
        or(
          among(tags.key, tagKeys),
          inArray(
            tags.id,
            db
              .select({ id: sql<number>`${pins.intoTagId}` })
              .from(pins)
              .where(and(eq(pins.kind, "tag-merge"), among(pins.fromKey, tagKeys))),
          ),
        ),
      ),
  ] as const;
}

export function pinnedDigest(
  digest: Named,
  found: Awaited<ReturnType<typeof pinsFor>>,
): PinnedDigest {
  const { tagKeys, topicKey } = keysOf(digest);

  const tagPins = new Map(
    found.filter(({ kind }) => kind === "tag-merge").map((row) => [row.key, row]),
  );

  const topicPin = found.find(({ kind }) => kind === "topic-merge");

  const resolutions = [
    ...tagKeys.map((key) => resolutionOf("tag-merge", key, tagPins.get(key))),
    resolutionOf("topic-merge", topicKey, topicPin),
  ];

  return {
    tags:
      tagPins.size > 0
        ? renamedTags(digest.tags, (key) => tagPins.get(key)?.intoName)
        : digest.tags,
    topic: topicPin?.intoName ?? digest.topic,
    renamed: found.length > 0,
    current: resolutionHolds(resolutions),
  };
}
