import type { BudgetSpent } from "../../../core/contract/agent-token-contract.ts";
import type { Digest } from "../../../core/contract/digest-schema.ts";
import type { ImportCursor, ImportWrite } from "../../../core/contract/import-contract.ts";
import { isRefusedLink, needsResolving, parseLink } from "../../../core/contract/links.ts";
import type { Link } from "../../../core/contract/links.ts";
import { PAGE_SIZE } from "../../../core/contract/paging.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { startedAhead } from "../../../core/kernel/in-order.ts";
import { storedAddresses } from "../../../core/kernel/link-naming.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { libraryHoldRead, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { budgetAnswered } from "../../access/core/agent-token-budget.ts";
import type { Budgeted } from "../../access/core/agent-token-budget.ts";
import { tokenIdOf } from "../../access/core/caller.ts";
import type { Caller } from "../../access/core/caller.ts";
import { itemRead } from "../../item/core/item-selection.ts";
import type { ListedItemRow } from "../../item/core/item-selection.ts";
import { admitted } from "./admission.ts";
import { saveImport } from "./import-cursor.ts";
import type { RunLink } from "./item-queue.ts";
import { saveRun } from "./item-save.ts";
import { saveItem } from "./save-link.ts";
import { resolvedAhead } from "./short-links-ahead.ts";
import type { Resolve } from "./short-links-ahead.ts";

interface BatchLink {
  readonly url: string;
  readonly digest?: Digest | undefined;
}

export type BatchEntry =
  | { readonly outcome: "added" | "known"; readonly item: ListedItemRow }
  | { readonly outcome: "refused"; readonly url: string };

interface Entries {
  readonly kind: "done";
  readonly entries: ReadonlyArray<BatchEntry>;
}

interface BatchDone extends Entries {
  readonly import: ImportCursor | null;
}

export interface CutShort extends BudgetSpent {
  readonly entries: ReadonlyArray<BatchEntry>;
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

function savedEntry(
  ports: Ports,
  link: Readonly<BatchLink>,
  caller: Caller,
  resolve: Resolve,
): Promise<Budgeted<BatchEntry | Closed>> {
  return caller.kind === "owner"
    ? pasteOne(ports, link, caller, resolve)
    : budgetAnswered(ports.db, caller.id, () => pasteOne(ports, link, caller, resolve));
}

async function pasteOne(
  ports: Ports,
  { url, digest }: Readonly<BatchLink>,
  caller: Caller,
  resolve: Resolve,
): Promise<BatchEntry | Closed> {
  const saved = await whileOpen(() => saveItem(ports, url, digest, "keep", caller, resolve));

  if (saved.kind === "restoring") return saved;

  return saved.kind === "refused"
    ? { outcome: "refused", url }
    : { outcome: saved.created ? "added" : "known", item: saved.item };
}

interface NamedLink {
  readonly sent: BatchLink;
  readonly link: Link | null;
  readonly held: boolean;
}

function identityOf(url: string): Link | null {
  return isRefusedLink(url) || needsResolving(url) ? null : parseLink(url);
}

async function namedLinks(
  db: Database,
  links: ReadonlyArray<BatchLink>,
): Promise<ReadonlyArray<NamedLink>> {
  const identities = links.map(({ url }) => identityOf(url));
  const stored = await storedAddresses(
    db,
    identities.filter((link) => link !== null),
  );

  return links.map((sent, at) => {
    const link = identities[at] ?? null;
    const key = link === null ? undefined : stored.get(link.normalizedUrl);

    return {
      sent,
      link: link === null || key === undefined ? link : { ...link, normalizedUrl: key },
      held: key !== undefined,
    };
  });
}

async function knownEntries(
  db: Database,
  links: ReadonlyArray<NamedLink>,
): Promise<ReadonlyArray<BatchEntry>> {
  const run = prefixWhile(
    links.slice(0, PAGE_SIZE).map(({ link, held }) => (held ? link?.normalizedUrl : undefined)),
    (key) => key !== undefined,
  );

  if (run.length === 0) return [];

  const [restoring, rows] = await db.batch([
    libraryHoldRead(db),
    itemRead(db, { normalizedUrls: run }),
  ]);

  if (restoring.length > 0) return [];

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
    links.slice(0, PAGE_SIZE).map(({ sent: { url, digest }, link, held }): RunLink | null => {
      if (link === null) return null;

      const { normalizedUrl } = link;

      if (held || saved.has(normalizedUrl)) return { kind: "held", normalizedUrl };
      if (added.has(normalizedUrl)) return { kind: "repeated", normalizedUrl };
      if (added.size === SAVED_TOGETHER) return null;

      added.add(normalizedUrl);

      return { kind: "new", link, paste: { originalUrl: url, address: url, digest } };
    }),
    (link) => link !== null,
  );
}

async function pasteEach(
  ports: Ports,
  links: ReadonlyArray<BatchLink>,
  named: ReadonlyArray<NamedLink>,
  caller: Caller,
  resolve: Resolve,
): Promise<Budgeted<Entries | Closed | CutShort>> {
  const entries: Array<BatchEntry> = [];
  let oneByOneUntil = 0;

  for (let link = links[0]; link !== undefined; link = links[entries.length]) {
    const left = named.slice(entries.length);
    const run = entries.length < oneByOneUntil ? [] : runOf(left, entries);

    if (run.length > 1 && run.some(({ kind }) => kind === "new")) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Links are saved in the order given.
      const saved = await whileOpen(() => saveRun(ports, run, tokenIdOf(caller)));

      if (saved !== null && "kind" in saved) return saved;

      if (saved === null) oneByOneUntil = entries.length + run.length;
      else entries.push(...saved);

      continue;
    }

    // oxlint-disable-next-line eslint/no-await-in-loop -- Links are saved in the order given.
    const known = await knownEntries(ports.db, left);

    if (known.length > 0) {
      entries.push(...known);
      continue;
    }

    // oxlint-disable-next-line eslint/no-await-in-loop -- Links are saved in the order given.
    const entry = await savedEntry(ports, link, caller, resolve);

    if (!("kind" in entry)) entries.push(entry);
    else if (entry.kind === "budget-spent") return { ...entry, entries };
    else return entry;
  }

  return { kind: "done", entries };
}

async function pasteAll(
  ports: Ports,
  links: ReadonlyArray<BatchLink>,
  caller: Caller,
): Promise<Budgeted<Entries | Closed | CutShort>> {
  const naming = startedAhead(namedLinks(ports.db, links));
  const ahead = await resolvedAhead(
    ports,
    links.map(({ url }) => url),
  );

  try {
    return await pasteEach(ports, links, await naming, caller, ahead.resolve);
  } finally {
    ahead.stop();
  }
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
