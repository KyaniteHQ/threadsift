import type { BudgetSpent } from "../../../core/contract/agent-token-contract.ts";
import type { BatchLink } from "../../../core/contract/batch-wire.ts";
import type { ImportWrite, StoredCursor } from "../../../core/contract/import-contract.ts";
import { isRefusedLink, needsResolving, parseLink } from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import { PAGE_SIZE } from "../../../core/contract/paging.ts";
import { unsavedCodeOf } from "../../../core/contract/waiting-contract.ts";
import type { UnsavedCode } from "../../../core/contract/waiting-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import {
  CLOSED,
  isClosed,
  libraryHoldRead,
  whileOpen,
} from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { tryStands } from "../../../core/waiting-links/waiting-rows.ts";
import type { LinkClaim } from "../../../core/waiting-links/waiting-rows.ts";
import { budgetAnswered } from "../../access/core/agent-token-budget.ts";
import type { Budgeted } from "../../access/core/agent-token-budget.ts";
import { tokenIdOf } from "../../access/core/caller.ts";
import type { Caller } from "../../access/core/caller.ts";
import { itemRead } from "../../item/core/item-selection.ts";
import { admitted } from "./admission.ts";
import { saveImport } from "./import-cursor.ts";
import type { RunEntry, RunLink } from "./item-queue.ts";
import { saveRun } from "./item-save.ts";
import { linksBegun } from "./links-held.ts";
import { openedLinks } from "./open-link.ts";
import type { Opening } from "./open-link.ts";
import { saveItem, saveOpened, saveUnopened } from "./save-link.ts";
import type { LinkPaste, SaveResult } from "./save-link.ts";

type BatchEntry = RunEntry | { readonly outcome: "refused"; readonly code?: UnsavedCode };

interface Entries {
  readonly kind: "done";
  readonly entries: ReadonlyArray<BatchEntry>;
}

interface BatchDone extends Entries {
  readonly import: StoredCursor | null;
}

interface CutShort extends BudgetSpent {
  readonly cutShort: true;
}

function prefixWhile<Value, Kept extends Value>(
  values: ReadonlyArray<Value>,
  keep: (value: Value) => value is Kept,
): ReadonlyArray<Kept> {
  const kept: Array<Kept> = [];

  for (const value of values) {
    if (!keep(value)) break;
    kept.push(value);
  }

  return kept;
}

interface NamedLink {
  readonly sent: BatchLink;
  readonly link: Link;
  readonly held: string | null;
  readonly opening: Opening | null;
}

interface Batch {
  readonly ports: Ports;
  readonly named: ReadonlyArray<NamedLink>;
  readonly caller: Caller;
  readonly trying: LinkClaim;
}

function pasteOf({ url, digest }: BatchLink, caller: Caller): LinkPaste {
  return { pasted: url, digest, existing: "keep", addedByToken: tokenIdOf(caller) };
}

function entryOf(saved: Exclude<SaveResult, Closed>): BatchEntry {
  switch (saved.kind) {
    case "saved":
      return { outcome: saved.created ? "added" : "known", item: saved.item };
    case "unsaved":
      return { outcome: "refused", code: unsavedCodeOf(saved.state) };
    case "refused":
    case "overtaken":
      return { outcome: "refused" };
    default:
      return saved satisfies never;
  }
}

function savedEntry(
  { ports, caller, trying }: Batch,
  { sent, opening }: NamedLink,
): Promise<Budgeted<BatchEntry | Closed>> {
  const paste = pasteOf(sent, caller);

  const save = async () => {
    const saved = await whileOpen(() =>
      opening === null ? saveItem(ports, paste) : saveOpened(ports, paste, opening, trying),
    );

    return saved.kind === "restoring" ? saved : entryOf(saved);
  };

  return budgetAnswered(ports.db, tokenIdOf(caller), save);
}

async function openedBatch(
  ports: Ports,
  links: ReadonlyArray<BatchLink>,
  caller: Caller,
): Promise<Batch> {
  const urls = links.flatMap(({ url }) => (isRefusedLink(url) ? [] : [url]));
  const { trying, held } = await linksBegun(ports.db, urls);
  const heldAt = (url: string) => held.get(parseLink(url).normalizedUrl)?.normalizedUrl ?? null;
  const openingOf = await openedLinks(
    ports,
    urls.filter((url) => heldAt(url) === null),
    ports.config.openingRequestLimit,
  );

  const named = links.map((sent): NamedLink => {
    const { url } = sent;
    const link = parseLink(url);

    if (isRefusedLink(url)) return { sent, link, held: null, opening: null };

    const at = heldAt(url);

    return { sent, link, held: at, opening: at === null ? openingOf(url) : null };
  });

  return { ports, caller, trying, named };
}

async function unsavedEntries({
  ports,
  caller,
  trying,
  named,
}: Batch): Promise<ReadonlyMap<number, BatchEntry> | Closed> {
  const unsaved = named.flatMap(({ sent, opening }, at) =>
    opening?.kind === "unsaved" ? [{ at, paste: pasteOf(sent, caller), opening }] : [],
  );
  const settled = await saveUnopened(ports, unsaved, trying);

  return isClosed(settled)
    ? settled
    : new Map(settled.map(([{ at }, saved]) => [at, entryOf(saved)]));
}

async function knownEntries(
  db: Database,
  links: ReadonlyArray<NamedLink>,
): Promise<ReadonlyArray<BatchEntry> | Closed> {
  const run = prefixWhile(
    links.slice(0, PAGE_SIZE).map(({ held }) => held),
    (key) => key !== null,
  );

  if (run.length === 0) return [];

  const [restoring, rows] = await db.batch([
    libraryHoldRead(db),
    itemRead(db, { normalizedUrls: run }),
  ]);

  if (restoring.length > 0) return CLOSED;

  const byKey = new Map(rows.map((row) => [row.normalizedUrl, row]));

  return prefixWhile(
    run.map((key) => byKey.get(key)),
    (item) => item !== undefined,
  ).map((item) => ({ outcome: "known", item }));
}

const SAVED_TOGETHER = 25;

function runOf(
  links: ReadonlyArray<NamedLink>,
  entries: ReadonlyArray<BatchEntry>,
): ReadonlyArray<RunLink> {
  const saved = new Set(
    entries.flatMap((entry) => (entry.outcome === "refused" ? [] : [entry.item.normalizedUrl])),
  );
  const added = new Set<string>();

  return prefixWhile(
    links
      .slice(0, PAGE_SIZE)
      .map(({ sent: { url, digest }, link, held, opening }): RunLink | null => {
        const normalizedUrl = held ?? link.normalizedUrl;

        if (held !== null || saved.has(normalizedUrl)) return { kind: "held", normalizedUrl };
        if (needsResolving(url) || opening?.kind !== "exists") return null;
        if (added.has(normalizedUrl)) return { kind: "repeated", normalizedUrl };
        if (added.size === SAVED_TOGETHER) return null;

        added.add(normalizedUrl);

        return { kind: "new", link, paste: { originalUrl: url, address: url, digest } };
      }),
    (link) => link !== null,
  );
}

async function pasteEach(batch: Batch): Promise<Budgeted<Entries | Closed | CutShort>> {
  const { ports, caller, trying, named } = batch;
  const entries: Array<BatchEntry> = [];
  let oneByOneUntil = 0;

  for (let link = named[0]; link !== undefined; link = named[entries.length]) {
    const left = named.slice(entries.length);
    const run = entries.length < oneByOneUntil ? [] : runOf(left, entries);

    if (run.length > 1 && run.some(({ kind }) => kind === "new")) {
      const stands = tryStands(
        trying,
        left.slice(0, run.length).map(({ link: { normalizedUrl } }) => normalizedUrl),
      );
      // oxlint-disable-next-line eslint/no-await-in-loop -- Links are saved in the order given.
      const saved = await whileOpen(() => saveRun(ports, run, tokenIdOf(caller), stands));

      if (saved !== null && "kind" in saved) return saved;

      if (saved === null) oneByOneUntil = entries.length + run.length;
      else entries.push(...saved);

      continue;
    }

    // oxlint-disable-next-line eslint/no-await-in-loop -- Links are saved in the order given.
    const known = await knownEntries(ports.db, left);

    if ("kind" in known) return known;

    if (known.length > 0) {
      entries.push(...known);
      continue;
    }

    // oxlint-disable-next-line eslint/no-await-in-loop -- Links are saved in the order given.
    const entry = await savedEntry(batch, link);

    if (!("kind" in entry)) entries.push(entry);
    else if (entry.kind === "budget-spent") return { ...entry, cutShort: true };
    else return entry;
  }

  return { kind: "done", entries };
}

async function pasteAll(
  ports: Ports,
  links: ReadonlyArray<BatchLink>,
  caller: Caller,
): Promise<Budgeted<Entries | Closed | CutShort>> {
  const batch = await whileOpen(() => openedBatch(ports, links, caller));

  if (isClosed(batch)) return batch;

  const unsaved = await whileOpen(() => unsavedEntries(batch));

  if (isClosed(unsaved)) return unsaved;

  const pasted = await pasteEach({
    ...batch,
    named: batch.named.filter((_, at) => !unsaved.has(at)),
  });

  if (pasted.kind !== "done") return pasted;

  const entries = [...pasted.entries];

  for (const [at, entry] of unsaved) entries.splice(at, 0, entry);

  return { kind: "done", entries };
}

export async function pasteLinksThenSaveCursor(
  ports: Ports,
  links: ReadonlyArray<BatchLink>,
  caller: Caller,
  cursor: Readonly<ImportWrite> | undefined,
): Promise<Budgeted<BatchDone | Closed | CutShort> | Closed> {
  const pasted = await admitted(
    ports,
    caller,
    links.map(({ url }) => url),
    () => pasteAll(ports, links, caller),
  );

  if (pasted.kind !== "done") return pasted;

  const saved = cursor === undefined ? null : await saveImport(ports.db, cursor);

  if (saved !== null && "kind" in saved) return saved;

  return { ...pasted, import: saved };
}
