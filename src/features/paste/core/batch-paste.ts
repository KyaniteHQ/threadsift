import type { BudgetSpent } from "../../../core/contract/agent-token-contract.ts";
import type { BatchLink } from "../../../core/contract/batch-wire.ts";
import type { ImportWrite, StoredCursor } from "../../../core/contract/import-contract.ts";
import { pageOf } from "../../../core/contract/link-spellings.ts";
import { isRefusedLink, needsResolving, parseLink } from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import { PAGE_SIZE } from "../../../core/contract/paging.ts";
import { unsavedCodeOf } from "../../../core/contract/waiting-contract.ts";
import type { BatchCode } from "../../../core/contract/waiting-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { commit } from "../../../core/library-hold/change.ts";
import { showsLibrary } from "../../../core/library-hold/library-identity.ts";
import { CLOSED, isClosed } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { tryStands } from "../../../core/waiting-links/waiting-rows.ts";
import type { LinkClaim } from "../../../core/waiting-links/waiting-rows.ts";
import { budgetAnswered } from "../../access/core/agent-token-budget.ts";
import type { Budgeted } from "../../access/core/agent-token-budget.ts";
import { tokenIdOf } from "../../access/core/caller.ts";
import type { Caller } from "../../access/core/caller.ts";
import { admitted } from "./admission.ts";
import { saveImport } from "./import-cursor.ts";
import { knownItems } from "./item-queue.ts";
import type { RunEntry, RunLink } from "./item-queue.ts";
import { saveRun } from "./item-save.ts";
import { linksBegun } from "./links-held.ts";
import { openedLink, openedLinks } from "./open-link.ts";
import type { Opening } from "./open-link.ts";
import { saveOpened, saveUnopened } from "./save-link.ts";
import type { LinkPaste, SaveResult } from "./save-link.ts";

type BatchEntry = RunEntry | { readonly outcome: "refused"; readonly code?: BatchCode };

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

type NamedLink = { readonly sent: BatchLink; readonly link: Link } & (
  | { readonly kind: "refused" }
  | { readonly kind: "held"; readonly normalizedUrl: string }
  | { readonly kind: "opened"; readonly opening: Opening }
);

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
      return {
        outcome: "refused",
        code: saved.state === "unopened" ? saved.state : unsavedCodeOf(saved.state),
      };
    case "refused":
    case "overtaken":
      return { outcome: "refused" };
    default:
      return saved satisfies never;
  }
}

function savedEntry(
  { ports, caller, trying }: Batch,
  sent: BatchLink,
  opening: Opening,
): Promise<Budgeted<BatchEntry | Closed>> {
  const paste = pasteOf(sent, caller);

  const save = async () => {
    const saved = await saveOpened(ports, paste, opening, trying);

    return isClosed(saved) ? saved : entryOf(saved);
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
  const heldAt = (url: string) => held.get(parseLink(url).normalizedUrl)?.normalizedUrl;
  const openingOf = await openedLinks(
    ports,
    urls.filter((url) => heldAt(url) === undefined),
    ports.config.openingRequestLimit,
  );

  const named = links.map((sent): NamedLink => {
    const { url } = sent;
    const link = parseLink(url);

    if (isRefusedLink(url)) return { kind: "refused", sent, link };

    const normalizedUrl = heldAt(url);

    return normalizedUrl === undefined
      ? { kind: "opened", sent, link, opening: openingOf(url) }
      : { kind: "held", sent, link, normalizedUrl };
  });

  return { ports, caller, trying, named };
}

async function unsavedEntries({
  ports,
  caller,
  trying,
  named,
}: Batch): Promise<ReadonlyMap<number, BatchEntry> | Closed> {
  const unsaved = named.flatMap((each, at) =>
    each.kind === "opened" && each.opening.kind === "unsaved"
      ? [{ at, paste: pasteOf(each.sent, caller), opening: each.opening }]
      : [],
  );
  const settled = await saveUnopened(ports, unsaved, trying);

  return isClosed(settled)
    ? settled
    : new Map(settled.map(([{ at }, saved]) => [at, entryOf(saved)]));
}

async function knownEntries(
  { ports: { db }, trying }: Batch,
  links: ReadonlyArray<NamedLink>,
): Promise<ReadonlyArray<BatchEntry> | Closed> {
  const run = prefixWhile(links.slice(0, PAGE_SIZE), (link) => link.kind === "held");
  const found = await commit(
    db,
    {
      known: knownItems(
        db,
        run.map(({ sent, normalizedUrl }) => ({ address: sent.url, normalizedUrl })),
      ),
    },
    showsLibrary(trying.library),
  );

  if (found === null) return CLOSED;

  const byKey = new Map(found.known.map((item) => [item.normalizedUrl, item]));

  return run.map(({ normalizedUrl }): BatchEntry => {
    const item = byKey.get(normalizedUrl);

    return item === undefined ? { outcome: "refused" } : { outcome: "known", item };
  });
}

const SAVED_TOGETHER = 25;

type SavedPages = ReadonlyMap<string, string>;

function savedPages(entries: ReadonlyArray<BatchEntry>): SavedPages {
  return new Map(
    entries.flatMap((entry) => {
      if (entry.outcome === "refused") return [];

      const { normalizedUrl } = entry.item;

      return [[pageOf(parseLink(normalizedUrl).normalizedUrl), normalizedUrl] as const];
    }),
  );
}

function runOf(links: ReadonlyArray<NamedLink>, saved: SavedPages): ReadonlyArray<RunLink> {
  const added = new Map<string, string>();

  return prefixWhile(
    links.slice(0, PAGE_SIZE).map((each): RunLink | null => {
      if (each.kind === "refused") return null;

      const { sent, link } = each;
      const { url, digest } = sent;

      if (each.kind === "held") {
        return { kind: "held", address: url, normalizedUrl: each.normalizedUrl };
      }

      const { normalizedUrl } = link;
      const page = pageOf(normalizedUrl);
      const [held, repeated] = [saved.get(page), added.get(page)];

      if (held !== undefined) return { kind: "held", address: url, normalizedUrl: held };
      if (needsResolving(url) || each.opening.kind !== "exists") return null;
      if (repeated !== undefined) {
        return { kind: "repeated", address: url, normalizedUrl: repeated };
      }

      if (added.size === SAVED_TOGETHER) return null;

      added.set(page, normalizedUrl);

      return {
        kind: "new",
        link: openedLink(link, each.opening),
        paste: { originalUrl: url, address: url, digest },
      };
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
    const run = entries.length < oneByOneUntil ? [] : runOf(left, savedPages(entries));

    if (run.length > 1 && run.some(({ kind }) => kind === "new")) {
      const stands = tryStands(
        trying,
        left.slice(0, run.length).map(({ link: { normalizedUrl } }) => normalizedUrl),
      );
      // oxlint-disable-next-line eslint/no-await-in-loop -- Links are saved in the order given.
      const saved = await saveRun(ports, run, tokenIdOf(caller), stands);

      if (saved === null) oneByOneUntil = entries.length + run.length;
      else entries.push(...saved);

      continue;
    }

    if (link.kind === "refused") {
      entries.push({ outcome: "refused" });
      continue;
    }

    if (link.kind === "held") {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Links are saved in the order given.
      const known = await knownEntries(batch, left);

      if ("kind" in known) return known;

      entries.push(...known);
      continue;
    }

    // oxlint-disable-next-line eslint/no-await-in-loop -- Links are saved in the order given.
    const entry = await savedEntry(batch, link.sent, link.opening);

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
  cursor: Readonly<ImportWrite> | undefined,
): Promise<Budgeted<BatchDone | Closed | CutShort>> {
  const batch = await openedBatch(ports, links, caller);
  const unsaved = await unsavedEntries(batch);

  if (isClosed(unsaved)) return unsaved;

  const pasted = await pasteEach({
    ...batch,
    named: batch.named.filter((_, at) => !unsaved.has(at)),
  });

  if (pasted.kind !== "done") return pasted;

  const entries = [...pasted.entries];

  for (const [at, entry] of unsaved) entries.splice(at, 0, entry);

  if (cursor === undefined) return { kind: "done", entries, import: null };

  const saved = await saveImport(ports.db, cursor, batch.trying.library);

  return isClosed(saved) ? saved : { kind: "done", entries, import: saved };
}

export function pasteLinksThenSaveCursor(
  ports: Ports,
  links: ReadonlyArray<BatchLink>,
  caller: Caller,
  cursor: Readonly<ImportWrite> | undefined,
): Promise<Budgeted<BatchDone | Closed | CutShort> | Closed> {
  return admitted(
    ports,
    caller,
    links.map(({ url }) => url),
    () => pasteAll(ports, links, caller, cursor),
  );
}
