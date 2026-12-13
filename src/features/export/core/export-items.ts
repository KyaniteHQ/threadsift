import { asc, gt } from "drizzle-orm";

import { EXPORT_SLICE_BYTES } from "../../../core/contract/export-contract.ts";
import type { PartialItem } from "../../../core/contract/export-contract.ts";
import { itemFileKey } from "../../../core/contract/file-keys.ts";
import { readExactly } from "../../../core/kernel/capped.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { items } from "../../../core/kernel/schema.ts";
import type { ItemFilePlan, StoredFile } from "../../item/core/item-files.ts";
import type { PlannedItemFiles } from "../../item/core/item-files.ts";
import { itemNote, noteFileName } from "../../item/core/item-note.ts";
import { readAgainOnce, readPlannedItem } from "../../item/core/plan-source.ts";
import type { ZipFile } from "./zip.ts";

const TEXT = new TextEncoder();

class ExportFileMissing extends Error {}

function missingFile(key: string, itemId: number): ExportFileMissing {
  return new ExportFileMissing(`The file ${key} is missing for Item ${String(itemId)}`);
}

type ItemPorts = Pick<Ports, "db" | "files">;

export interface Place {
  readonly noteDue: boolean;
  readonly written: ReadonlyArray<string>;
  readonly used: number;
}

function placeOf(resume: PartialItem | null, used: number): Place {
  return { noteDue: resume === null, written: resume?.written ?? [], used };
}

type Reading =
  | { readonly kind: "missing"; readonly key: string }
  | { readonly kind: "read"; readonly files: ReadonlyArray<ZipFile> };

async function readEach(
  files: Pick<FileStore, "get">,
  pending: ReadonlyArray<StoredFile>,
  read: ReadonlyArray<ZipFile>,
): Promise<Reading> {
  const [next, ...rest] = pending;

  if (next === undefined) return { kind: "read", files: read };

  const body = await files.get(next.key);
  const bytes = body === null ? null : await readExactly(body, next.size);

  return bytes === null
    ? { kind: "missing", key: next.key }
    : readEach(files, rest, [...read, { name: next.key, bytes }]);
}

interface Chosen {
  readonly head: ReadonlyArray<ZipFile>;
  readonly stored: ReadonlyArray<StoredFile>;
  readonly written: ReadonlyArray<string> | null;
}

function noteFile(note: ItemFilePlan["note"]): ZipFile {
  return {
    name: itemFileKey(note.id, noteFileName(note.title)),
    bytes: TEXT.encode(itemNote(note, { links: [], omittedImages: [] })),
  };
}

function headOf({ note, postText }: Readonly<ItemFilePlan>, { noteDue, written }: Readonly<Place>) {
  const post =
    postText === null || written.includes(postText.key)
      ? []
      : [{ name: postText.key, bytes: TEXT.encode(postText.text) }];

  return noteDue ? [noteFile(note), ...post] : post;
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

type Gathered<Read> =
  | { readonly kind: "gone" }
  | { readonly kind: "missing"; readonly key: string }
  | {
      readonly kind: "ready";
      readonly files: ReadonlyArray<ZipFile>;
      readonly written: ReadonlyArray<string> | null;
      readonly read: Read;
    };

export type PlanSource<Read> = (
  ports: Readonly<ItemPorts>,
  itemId: number,
) => Promise<(Read & { readonly planned: PlannedItemFiles }) | null>;

async function gather<Read>(
  ports: Readonly<ItemPorts>,
  itemId: number,
  place: Readonly<Place>,
  source: PlanSource<Read>,
): Promise<Gathered<Read>> {
  const read = await source(ports, itemId);

  if (read === null) return { kind: "gone" };

  if (read.planned.kind === "missing") return read.planned;

  const chosen = choose(read.planned.plan, place);
  const images = await readEach(ports.files, chosen.stored, []);

  return images.kind === "missing"
    ? images
    : { kind: "ready", files: [...chosen.head, ...images.files], written: chosen.written, read };
}

export async function itemEntries<Read>(
  ports: Readonly<ItemPorts>,
  itemId: number,
  place: Readonly<Place>,
  source: PlanSource<Read>,
): Promise<Exclude<Gathered<Read>, { kind: "missing" }>> {
  const settled = await readAgainOnce(
    () => gather(ports, itemId, place, source),
    ({ kind }) => kind === "missing",
  );

  if (settled.kind === "missing") throw missingFile(settled.key, itemId);

  return settled;
}

interface TakenItems {
  readonly files: ReadonlyArray<ZipFile>;
  readonly count: number;
  readonly last: number;
  readonly partial: PartialItem | null;
  readonly done: boolean;
  readonly full: boolean;
  readonly usedBytes: number;
}

interface Taker {
  readonly root: string;
  readonly resume: PartialItem | null;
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
  const gathered = await itemEntries(ports, id, placeOf(resume, taking.usedBytes), readPlannedItem);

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
  const listed = await ports.db
    .select({ id: items.id })
    .from(items)
    .where(gt(items.id, after))
    .orderBy(asc(items.id))
    .limit(limit);

  const taken = await takeEach(
    ports,
    { root, resume },
    listed.map(({ id }) => id),
    { files: [], count: 0, last: after, partial: null, done: false, full: false, usedBytes: used },
  );

  return { ...taken, done: !taken.full && listed.length < limit };
}
