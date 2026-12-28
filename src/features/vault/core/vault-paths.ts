import { CanonicalNumberTextSchema } from "../../../core/contract/canonical-number.ts";
import { ITEM_FILES_ROOT, isSweptKey, itemFileKey } from "../../../core/contract/file-keys.ts";
import type { VaultHeld } from "../../../core/kernel/vault-target.ts";
import { logMonthFile, logMonthOfFile } from "../../../core/schema/vault-log-month.ts";
import type { LogMonth } from "../../../core/schema/vault-log-month.ts";
import type { VaultSubject } from "../../../core/schema/vault-subject.ts";

export const VAULT_ROOT = "Threadsift";

export const ITEMS_FOLDER = ITEM_FILES_ROOT.slice(0, -1);
const TOPICS = "topics";
const LOG = "log";

export const WIKI_FOLDERS = [ITEMS_FOLDER, TOPICS, LOG] as const;

const TOPIC_NOTE = /^topic-([1-9][0-9]*)\.md$/u;

export type VaultEntry =
  | Readonly<{ kind: "folder"; name: string }>
  | Readonly<{ kind: "file"; name: string; ours: boolean }>;

export interface VaultListing {
  readonly entries: (folder: ReadonlyArray<string>) => Promise<ReadonlyArray<VaultEntry>>;
  readonly held: (
    folder: ReadonlyArray<string>,
    named: (name: string) => boolean,
  ) => Promise<ReadonlyArray<Readonly<{ name: string; held: VaultHeld }>>>;
}

export function vaultNotePath(subject: VaultSubject): string {
  switch (subject.kind) {
    case "item":
      return `${VAULT_ROOT}/${ITEMS_FOLDER}/${String(subject.item)}/note-${String(subject.item)}.md`;
    case "topic":
      return `${VAULT_ROOT}/${TOPICS}/topic-${String(subject.topic)}.md`;
    case "index":
      return `${VAULT_ROOT}/Index.md`;
    case "log":
      return `${VAULT_ROOT}/Log.md`;
    case "log-month":
      return `${VAULT_ROOT}/${LOG}/${logMonthFile(subject.month)}`;
    default:
      return subject satisfies never;
  }
}

export function vaultFilePath(key: string): string {
  return `${VAULT_ROOT}/${key}`;
}

export function vaultPathParts(path: string) {
  const [scope, ...parts] = path.split("/");
  const name = parts.pop();

  return scope === VAULT_ROOT && name !== undefined ? { parts, name } : null;
}

export async function vaultLogMonths(listing: VaultListing): Promise<ReadonlyArray<LogMonth>> {
  const found = await listing.entries([VAULT_ROOT, LOG]);

  return found.flatMap((entry) => {
    const month = logMonthOfFile(entry.name);

    return entry.kind === "file" && entry.ours && month !== null ? [month] : [];
  });
}

export function isItemFolder(name: string): boolean {
  return CanonicalNumberTextSchema.safeParse(name).success;
}

export async function vaultSubjects(listing: VaultListing): Promise<ReadonlyArray<VaultSubject>> {
  const [items, topics, months] = await Promise.all([
    listing.entries([VAULT_ROOT, ITEMS_FOLDER]),
    listing.entries([VAULT_ROOT, TOPICS]),
    vaultLogMonths(listing),
  ]);

  return [
    ...items.flatMap(({ kind, name }) =>
      kind === "folder" && isItemFolder(name)
        ? [{ kind: "item" as const, item: Number(name) }]
        : [],
    ),
    ...topics.flatMap(({ kind, name }) => {
      const topic = CanonicalNumberTextSchema.safeParse(TOPIC_NOTE.exec(name)?.[1]);

      return kind === "file" && topic.success
        ? [{ kind: "topic" as const, topic: topic.data }]
        : [];
    }),
    ...months.map((month) => ({ kind: "log-month" as const, month })),
  ];
}

function vaultFileName(subject: VaultSubject, name: string): boolean {
  return (
    vaultNotePath(subject).split("/").at(-1) === name ||
    (subject.kind === "item" && isSweptKey(itemFileKey(subject.item, name)))
  );
}

export async function vaultHeldFiles(listing: VaultListing, subject: VaultSubject) {
  const folder = vaultNotePath(subject).split("/").slice(0, -1);
  const prefix = folder.join("/");
  const found = await listing.held(folder, (name) => vaultFileName(subject, name));

  return found.map(({ name, held }) => ({ path: `${prefix}/${name}`, held }));
}
