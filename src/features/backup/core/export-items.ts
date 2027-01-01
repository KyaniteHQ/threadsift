import { asc, gt, sql } from "drizzle-orm";

import { EXPORT_SLICE_BYTES, NO_STORED_FILES } from "../../../core/contract/export-contract.ts";
import type { PartialItem, StoredFiles } from "../../../core/contract/export-contract.ts";
import { itemFileKey, itemFileOf, parseFileKey } from "../../../core/contract/file-keys.ts";
import { readExactly, readPrefix } from "../../../core/kernel/capped.ts";
import { loggable, report } from "../../../core/kernel/failure-log.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { readAgainOnce } from "../../../core/kernel/read-again.ts";
import { items } from "../../../core/schema/schema.ts";
import type { ItemFilePlan, StoredFile } from "../../item-note/core/item-files.ts";
import { itemNote, noteFileName } from "../../item-note/core/item-note.ts";
import type { LinkOf } from "../../item-note/core/item-note.ts";
import { plansOfChosen } from "../../item-note/core/plan-source.ts";
import type { ItemPlanner } from "../../item-note/core/plan-source.ts";
import { storedFilesOf, withStoredFiles } from "./export-stored-files.ts";
import type { ZipFile } from "./zip.ts";

const TEXT = new TextEncoder();

export const ITEM_CALLS = 2;

class ExportFileMissing extends Error {}

export function missingFile(key: string, itemId: number | string): ExportFileMissing {
  return new ExportFileMissing(`The file ${key} is missing for Item ${String(itemId)}`);
}

type ItemPorts = Pick<Ports, "db" | "files">;

interface Place {
  readonly noteDue: boolean;
  readonly written: ReadonlyArray<string>;
  readonly used: number;
}

function placeOf(resume: PartialItem | null, used: number): Place {
  return { noteDue: resume === null, written: resume?.written ?? [], used };
}

interface Reading {
  readonly files: ReadonlyArray<ZipFile>;
  readonly gone: ReadonlyArray<string>;
  readonly damaged: string | null;
}

async function readEach(
  files: Pick<FileStore, "get">,
  stored: ReadonlyArray<StoredFile>,
): Promise<Reading> {
  const read = await Promise.all(
    stored.map(async ({ key, location, size }) => {
      const body = location === null ? null : await files.get(location);
      const bytes = body === null ? null : await readExactly(body, size);

      return { name: key, bytes, gone: location !== null && body === null };
    }),
  );

  return {
    files: read.flatMap(({ name, bytes }) => (bytes === null ? [] : [{ name, bytes }])),
    gone: read.flatMap(({ name, gone }) => (gone ? [name] : [])),
    damaged: read.find(({ bytes, gone }) => bytes === null && !gone)?.name ?? null,
  };
}

interface Chosen {
  readonly head: ReadonlyArray<ZipFile>;
  readonly stored: ReadonlyArray<StoredFile>;
  readonly written: ReadonlyArray<string> | null;
}

const besideTheNote: LinkOf = (image) => parseFileKey(image)?.name;

function noteFile(note: ItemFilePlan["note"], linkOf: LinkOf): ZipFile {
  return {
    name: itemFileKey(note.id, noteFileName(note.title)),
    bytes: TEXT.encode(itemNote(note, linkOf)),
  };
}

function headOf({ note, postText }: Readonly<ItemFilePlan>, { noteDue, written }: Readonly<Place>) {
  const post =
    postText === null || written.includes(postText.key)
      ? []
      : [{ name: postText.key, bytes: TEXT.encode(postText.text) }];

  return noteDue ? [noteFile(note, besideTheNote), ...post] : post;
}

function fitting(sizes: ReadonlyArray<number>, used: number): number {
  let total = used;

  const refused = sizes.findIndex((size) => {
    if (total !== 0 && total + size > EXPORT_SLICE_BYTES) return true;

    total += size;

    return false;
  });

  return refused === -1 ? sizes.length : refused;
}

function choose(plan: Readonly<ItemFilePlan>, place: Readonly<Place>): Chosen {
  const { written: before, used } = place;
  const pendingHead = headOf(plan, place);
  const pendingStored = plan.stored.filter(({ key }) => !before.includes(key));
  const sizes = [
    ...pendingHead.map(({ bytes }) => bytes.length),
    ...pendingStored.map(({ size }) => size),
  ];
  const at = fitting(sizes, used);
  const chosenHead = pendingHead.slice(0, at);
  const chosenStored = pendingStored.slice(0, Math.max(0, at - pendingHead.length));

  return {
    head: chosenHead,
    stored: chosenStored,
    written:
      at < sizes.length
        ? [...before, ...chosenHead.map(({ name }) => name), ...chosenStored.map(({ key }) => key)]
        : null,
  };
}

type Gathered =
  | { readonly kind: "gone" }
  | { readonly kind: "missing"; readonly key: string }
  | {
      readonly kind: "ready";
      readonly files: ReadonlyArray<ZipFile>;
      readonly written: ReadonlyArray<string> | null;
      readonly gone: ReadonlyArray<string>;
    };

async function gather(
  ports: Readonly<ItemPorts>,
  planOf: ItemPlanner,
  itemId: number,
  place: Readonly<Place>,
): Promise<Gathered> {
  const planned = await planOf(itemId);

  if (planned === null) return { kind: "gone" };

  if (planned.kind === "missing") return planned;

  const { goneText } = planned.plan;
  const chosen = choose(planned.plan, place);
  const images = await readEach(ports.files, chosen.stored);

  if (images.damaged !== null) return { kind: "missing", key: images.damaged };

  const texts =
    goneText === null || chosen.written?.length === 0 || place.written.includes(goneText)
      ? []
      : [goneText];

  return {
    kind: "ready",
    files: [...chosen.head, ...images.files],
    written: chosen.written === null ? null : [...chosen.written, ...texts],
    gone: [...texts, ...images.gone],
  };
}

async function itemEntries(
  ports: Readonly<ItemPorts>,
  planOf: ItemPlanner,
  itemId: number,
  place: Readonly<Place>,
  goneBefore: ReadonlyArray<string> = [],
): Promise<Exclude<Gathered, { kind: "missing" }>> {
  const settled = await readAgainOnce(
    () => gather(ports, planOf, itemId, place),
    ({ kind }) => kind === "missing",
  );

  if (settled.kind === "missing") throw missingFile(settled.key, itemId);
  if (settled.kind === "gone") return settled;

  const { gone } = settled;

  if (!gone.every((key) => goneBefore.includes(key))) {
    return itemEntries(ports, planOf, itemId, place, [...goneBefore, ...gone]);
  }

  for (const key of gone) report("export-file-gone", { itemId, key: loggable(key) });

  return settled;
}

export async function currentNote(
  planOf: ItemPlanner,
  itemId: number,
  linkOf: LinkOf,
): Promise<ZipFile | null> {
  const settled = await readAgainOnce(
    () => planOf(itemId),
    (read) => read !== null && (read.kind === "missing" || read.plan.goneText !== null),
  );

  if (settled === null) return null;
  if (settled.kind === "missing") throw missingFile(settled.key, itemId);

  return noteFile(settled.plan.note, linkOf);
}

type StoredRead =
  | { readonly kind: "read"; readonly itemId: string; readonly bytes: Uint8Array }
  | { readonly kind: "left-out" }
  | { readonly kind: "missing"; readonly itemId: string };

export async function storedRead(
  files: ItemPorts["files"],
  key: string,
  location: string | null,
): Promise<StoredRead> {
  const file = itemFileOf(key);

  if (file === null || parseFileKey(key) === null) return { kind: "left-out" };

  const body = location === null ? null : await files.get(location);

  if (body === null) return { kind: "missing", itemId: file.itemId };

  return {
    kind: "read",
    itemId: file.itemId,
    bytes: await readPrefix(body, Number.POSITIVE_INFINITY),
  };
}

interface TakenItems {
  readonly files: ReadonlyArray<ZipFile>;
  readonly count: number;
  readonly last: number;
  readonly partial: PartialItem | null;
  readonly done: boolean;
  readonly full: boolean;
  readonly usedBytes: number;
  readonly stored: StoredFiles;
}

interface Taker {
  readonly root: string;
  readonly resume: PartialItem | null;
  readonly planOf: ItemPlanner;
}

async function takeEach(
  ports: Readonly<ItemPorts>,
  taker: Readonly<Taker>,
  pending: ReadonlyArray<number>,
  taking: Readonly<TakenItems>,
): Promise<TakenItems> {
  const [id, ...rest] = pending;

  if (id === undefined) return taking;

  const resume = taker.resume?.id === id ? taker.resume : null;
  const gathered = await itemEntries(ports, taker.planOf, id, placeOf(resume, taking.usedBytes));

  if (gathered.kind === "gone") {
    return takeEach(ports, taker, rest, { ...taking, count: taking.count + 1, last: id });
  }

  const counted = {
    ...taking,
    files: [
      ...taking.files,
      ...gathered.files.map(({ name, bytes }) => ({ name: `${taker.root}/${name}`, bytes })),
    ],
    usedBytes: gathered.files.reduce((sum, { bytes }) => sum + bytes.length, taking.usedBytes),
    count: taking.count + 1,
    stored: withStoredFiles(
      taking.stored,
      storedFilesOf(id, { files: gathered.files, gone: gathered.gone.length }),
    ),
  };

  if (gathered.written !== null) {
    return {
      ...counted,
      partial: gathered.written.length > 0 ? { id, written: gathered.written } : null,
      full: true,
    };
  }

  return takeEach(ports, taker, rest, { ...counted, last: id });
}

export async function takeItems(
  ports: Readonly<ItemPorts>,
  {
    root,
    after,
    resume,
    limit,
    used,
  }: Readonly<{
    root: string;
    after: number;
    resume: PartialItem | null;
    limit: number;
    used: number;
  }>,
): Promise<TakenItems> {
  const { itemIds, planOf } = await plansOfChosen(
    ports,
    ports.db
      .select({ id: sql<number>`${items.id}`.as("id") })
      .from(items)
      .where(gt(items.id, after))
      .orderBy(asc(items.id))
      .limit(limit)
      .as("chosen"),
  );
  const taken = await takeEach(ports, { root, resume, planOf }, itemIds, {
    files: [],
    count: 0,
    last: after,
    partial: null,
    done: false,
    full: false,
    usedBytes: used,
    stored: NO_STORED_FILES,
  });

  return { ...taken, done: !taken.full && itemIds.length < limit };
}
