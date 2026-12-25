import { and, eq, gt, lte, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { z } from "zod";

import { EXPORT_SLICE_ITEMS } from "../../../core/contract/export-contract.ts";
import { items, libraryChanges, media } from "../../../core/schema/schema.ts";
import { resolvedFile } from "../../../core/stored-files/item-file-objects.ts";
import { PLAN_BYTES, sizedItemPlanner } from "../../item-note/core/plan-source.ts";
import type { ItemPlanner } from "../../item-note/core/plan-source.ts";
import { hasRoom, within } from "./export-change-slice.ts";
import type { ChangeSlice, Pass, Staged } from "./export-change-slice.ts";
import { passFolder } from "./export-format.ts";
import { ITEM_CALLS, currentNote, missingFile, storedRead } from "./export-items.ts";
import { FILE_CHANGES, ITEM_KEYED_TABLES } from "./library-changes.ts";

const FILE_PAGE_KEYS = 200;

const ITEM_OF_KEY = sql<number>`cast(json_extract(${libraryChanges.rowKey}, '$[0]') as integer)`;

const ITEM_TABLES = sql.join(
  ITEM_KEYED_TABLES.map((table) => sql`${table}`),
  sql`, `,
);

type Logged = Readonly<ReadonlyMap<string, number>>;

async function loggedImages(
  slice: Readonly<ChangeSlice>,
  pass: Readonly<Pass>,
  last: number,
): Promise<Logged> {
  slice.writer.spend(1);

  const logged = await slice.ports.db
    .select({ key: media.fileKey, last: sql<number>`max(${libraryChanges.seq})` })
    .from(libraryChanges)
    .innerJoin(media, sql`${media.fileKey} = json_extract(${libraryChanges.rowKey}, '$[0]')`)
    .where(
      and(
        within({ from: slice.floor, upto: pass.upto }),
        sql`${libraryChanges.tableName} = ${FILE_CHANGES}`,
        gt(media.itemId, pass.after),
        lte(media.itemId, last),
      ),
    )
    .groupBy(media.fileKey);

  return new Map(logged.flatMap((file) => (file.key === null ? [] : [[file.key, file.last]])));
}

function holderOf(pass: Readonly<Pass>, last: number | undefined): string {
  if (last === undefined) return "";

  const earlier = pass.ends.findIndex((end) => last <= end);

  return passFolder(earlier === -1 ? pass.pass : earlier + 1);
}

function linkFrom(pass: Readonly<Pass>, logged: Logged) {
  return (image: string): string =>
    `${"../".repeat(image.split("/").length + 1)}${holderOf(pass, logged.get(image))}${image}`;
}

async function notes(
  slice: Readonly<ChangeSlice>,
  planOf: ItemPlanner,
  pass: Readonly<Pass>,
  pending: ReadonlyArray<number>,
  logged: Logged,
): Promise<Staged> {
  const [id, ...rest] = pending;

  if (id === undefined) return { changes: pass, paused: false };

  slice.writer.spend(ITEM_CALLS);

  const note = await currentNote(planOf, id, linkFrom(pass, logged));

  if (note !== null && !slice.writer.file(`${passFolder(pass.pass)}${note.name}`, note.bytes)) {
    return { changes: pass, paused: true };
  }

  return notes(slice, planOf, { ...pass, after: id }, rest, logged);
}

export async function notesStage(
  slice: Readonly<ChangeSlice>,
  pass: Readonly<Pass>,
): Promise<Staged> {
  const limit = Math.min(
    EXPORT_SLICE_ITEMS,
    Math.floor((slice.writer.callsLeft() - 2) / ITEM_CALLS),
  );

  if (limit < 1 || !hasRoom(slice, 2)) return { changes: pass, paused: true };

  slice.writer.spend(1);

  const { db } = slice.ports;
  const changed = db
    .selectDistinct({ id: ITEM_OF_KEY.as("changed_id") })
    .from(libraryChanges)
    .where(
      and(
        within(pass),
        sql`${libraryChanges.tableName} in (${ITEM_TABLES})`,
        sql`${ITEM_OF_KEY} > ${pass.after}`,
      ),
    )
    .orderBy(ITEM_OF_KEY)
    .limit(limit)
    .as("changed");
  const touched = await db
    .select({ id: changed.id, bytes: sql<number>`coalesce(${PLAN_BYTES}, 0)` })
    .from(changed)
    .leftJoin(items, eq(items.id, changed.id))
    .orderBy(sql`${changed.id}`);
  const last = touched.at(-1);
  const written = await notes(
    slice,
    sizedItemPlanner(slice.ports, touched),
    pass,
    touched.map(({ id }) => id),
    last === undefined ? new Map() : await loggedImages(slice, pass, last.id),
  );

  if (written.paused) return written;

  return touched.length < limit
    ? { changes: { ...written.changes, stage: "files", after: pass.from }, paused: false }
    : notesStage(slice, { ...written.changes, upto: pass.upto });
}

const FileKey = z.tuple([z.string()]);

interface ChangedFile {
  readonly key: string;
  readonly last: number;
  readonly named: number;
  readonly location: string | null;
}

function namedBy(key: SQL) {
  return sql<number>`exists (select 1 from ${media} where ${media.fileKey} = ${key}) or exists (select 1 from ${items} where ${items.postTextKey} = ${key})`;
}

async function namedBytes(
  slice: Readonly<ChangeSlice>,
  { key, location }: ChangedFile,
): Promise<Uint8Array | null> {
  const read = await storedRead(slice.ports.files, key, location);

  if (read.kind !== "missing") return read.kind === "read" ? read.bytes : null;

  slice.writer.spend(1);

  const [still] = await slice.ports.db
    .select({ named: namedBy(sql`${key}`) })
    .from(sql`(select 1)`);

  if (still?.named === 1) throw missingFile(key, read.itemId);

  return null;
}

async function files(
  slice: Readonly<ChangeSlice>,
  pass: Readonly<Pass>,
  pending: ReadonlyArray<ChangedFile>,
): Promise<Staged> {
  const [next, ...rest] = pending;

  if (next === undefined) return { changes: pass, paused: false };

  if (next.named !== 0 && !hasRoom(slice, 1)) return { changes: pass, paused: true };
  const bytes = next.named === 0 ? null : await namedBytes(slice, next);

  if (bytes !== null && !slice.writer.file(`${passFolder(pass.pass)}${next.key}`, bytes)) {
    return { changes: pass, paused: true };
  }

  return files(slice, { ...pass, after: next.last }, rest);
}

export async function filesStage(
  slice: Readonly<ChangeSlice>,
  pass: Readonly<Pass>,
): Promise<Staged> {
  if (!hasRoom(slice, 1)) return { changes: pass, paused: true };

  slice.writer.spend(1);

  const last = sql<number>`max(${libraryChanges.seq})`;
  const key = sql`json_extract(${libraryChanges.rowKey}, '$[0]')`;
  const changed = await slice.ports.db
    .select({
      key: libraryChanges.rowKey,
      last,
      named: namedBy(key),
      location: resolvedFile(key).as("location"),
    })
    .from(libraryChanges)
    .where(and(within(pass), sql`${libraryChanges.tableName} = ${FILE_CHANGES}`))
    .groupBy(libraryChanges.rowKey)
    .having(sql`${last} > ${pass.after}`)
    .orderBy(last)
    .limit(FILE_PAGE_KEYS);
  const written = await files(
    slice,
    pass,
    changed.map((file) => ({ ...file, key: FileKey.parse(JSON.parse(file.key))[0] })),
  );

  if (written.paused) return written;

  return changed.length < FILE_PAGE_KEYS
    ? {
        changes: {
          ...pass,
          from: pass.upto,
          upto: null,
          stage: "records",
          table: 0,
          after: 0,
          ends: [...pass.ends, pass.upto],
        },
        paused: false,
      }
    : filesStage(slice, { ...written.changes, upto: pass.upto });
}
