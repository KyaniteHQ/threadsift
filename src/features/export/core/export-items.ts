import { asc, gt } from "drizzle-orm";

import { EXPORT_SLICE_BYTES } from "../../../core/contract/export-contract.ts";
import type { PartialItem } from "../../../core/contract/export-contract.ts";
import { itemFileKey, itemFileOf, parseFileKey } from "../../../core/contract/file-keys.ts";
import { ITEM_FILE_BYTES } from "../../../core/contract/file-references.ts";
import { readCapped, readExactly } from "../../../core/kernel/capped.ts";
import type { FileStore } from "../../../core/kernel/file-store.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { readAgainOnce } from "../../../core/kernel/read-again.ts";
import { items } from "../../../core/kernel/schema.ts";
import type { ItemFilePlan, PlannedItemFiles, StoredFile } from "../../item/core/item-files.ts";
import { itemNote, noteFileName } from "../../item/core/item-note.ts";
import { readItemPlans, readPlannedItem } from "../../item/core/plan-source.ts";
import type { ZipFile } from "./zip.ts";

const TEXT = new TextEncoder();

export const ITEM_STATEMENTS = 22;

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

  const body = next.location === null ? null : await files.get(next.location);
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

type ImageLinks = Readonly<ReadonlyMap<string, string>>;

const BESIDE_THE_NOTE: ImageLinks = new Map();

function noteFile(note: ItemFilePlan["note"], imageLinks: ImageLinks): ZipFile {
  return {
    name: itemFileKey(note.id, noteFileName(note.title)),
    bytes: TEXT.encode(itemNote(note, { links: [], omittedImages: [], imageLinks })),
  };
}

function headOf({ note, postText }: Readonly<ItemFilePlan>, { noteDue, written }: Readonly<Place>) {
  const post =
    postText === null || written.includes(postText.key)
      ? []
      : [{ name: postText.key, bytes: TEXT.encode(postText.text) }];

  return noteDue ? [noteFile(note, BESIDE_THE_NOTE), ...post] : post;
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
    };

type PlanOf = (itemId: number) => Promise<PlannedItemFiles | null>;

const PLANS_AT_ONCE = 10;

function plansOf(ports: Readonly<ItemPorts>, itemIds: ReadonlyArray<number>): PlanOf {
  const held: { plans: Awaited<ReturnType<typeof readItemPlans>>; end: number } = {
    plans: new Map(),
    end: 0,
  };
  const used = new Set<number>();

  return async (itemId) => {
    if (used.has(itemId)) return (await readPlannedItem(ports, itemId))?.planned ?? null;

    const at = itemIds.indexOf(itemId);

    if (at >= held.end) {
      held.end = at + PLANS_AT_ONCE;
      held.plans = await readItemPlans(ports, itemIds.slice(at, held.end));
    }

    used.add(itemId);

    return (await held.plans.get(itemId)?.()) ?? null;
  };
}

async function gather(
  ports: Readonly<ItemPorts>,
  planOf: PlanOf,
  itemId: number,
  place: Readonly<Place>,
): Promise<Gathered> {
  const planned = await planOf(itemId);

  if (planned === null) return { kind: "gone" };

  if (planned.kind === "missing") return planned;

  const chosen = choose(planned.plan, place);
  const images = await readEach(ports.files, chosen.stored, []);

  return images.kind === "missing"
    ? images
    : { kind: "ready", files: [...chosen.head, ...images.files], written: chosen.written };
}

async function itemEntries(
  ports: Readonly<ItemPorts>,
  planOf: PlanOf,
  itemId: number,
  place: Readonly<Place>,
): Promise<Exclude<Gathered, { kind: "missing" }>> {
  const settled = await readAgainOnce(
    () => gather(ports, planOf, itemId, place),
    ({ kind }) => kind === "missing",
  );

  if (settled.kind === "missing") throw missingFile(settled.key, itemId);

  return settled;
}

export async function currentNote(
  ports: Readonly<ItemPorts>,
  itemId: number,
  linkOf: (image: string) => string,
): Promise<ZipFile | null> {
  const settled = await readAgainOnce(
    () => readPlannedItem(ports, itemId),
    (read) => read?.planned.kind === "missing",
  );

  if (settled === null) return null;
  if (settled.planned.kind === "missing") throw missingFile(settled.planned.key, itemId);

  const { note } = settled.planned.plan;

  return noteFile(note, new Map(note.storedImages.map((key) => [key, linkOf(key)])));
}

type StoredRead =
  | { readonly kind: "read"; readonly bytes: Uint8Array }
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

  const { bytes, cut } = await readCapped(body, ITEM_FILE_BYTES[file.kind]);

  return cut ? { kind: "left-out" } : { kind: "read", bytes };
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
  readonly planOf: PlanOf;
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

  const itemIds = listed.map(({ id }) => id);
  const taken = await takeEach(ports, { root, resume, planOf: plansOf(ports, itemIds) }, itemIds, {
    files: [],
    count: 0,
    last: after,
    partial: null,
    done: false,
    full: false,
    usedBytes: used,
  });

  return { ...taken, done: !taken.full && listed.length < limit };
}
