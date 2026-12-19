import { ITEM_FILES_ROOT, isSweptKey, itemFileKey } from "../../../core/contract/file-keys.ts";
import { logMonthFile, logMonthOfFile } from "../../../core/kernel/vault-log-month.ts";
import type { LogMonth } from "../../../core/kernel/vault-log-month.ts";
import type { VaultSubject } from "../../../core/kernel/vault-subject.ts";

export const VAULT_ROOT = "Threadsift";

export const ITEMS_FOLDER = ITEM_FILES_ROOT.slice(0, -1);
const TOPICS = "topics";
const LOG = "log";

export const WIKI_FOLDERS = [ITEMS_FOLDER, TOPICS, LOG] as const;

const ITEM_FOLDER = /^[1-9][0-9]*$/u;
const TOPIC_NOTE = /^topic-([1-9][0-9]*)\.md$/u;

export interface VaultEntry {
  readonly path: string;
  readonly type: string;
  readonly sha: string;
}

export interface VaultEntries {
  readonly at: (parts: ReadonlyArray<string>) => Promise<ReadonlyArray<VaultEntry>>;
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

export async function vaultLogMonths(entries: VaultEntries): Promise<ReadonlyArray<LogMonth>> {
  const files = await entries.at([VAULT_ROOT, LOG]);

  return files.flatMap(({ path, type }) => {
    const month = logMonthOfFile(path);

    return type === "blob" && month !== null ? [month] : [];
  });
}

export function isItemFolder(name: string): boolean {
  return ITEM_FOLDER.test(name) && Number.isSafeInteger(Number(name));
}

export async function vaultSubjects(entries: VaultEntries): Promise<ReadonlyArray<VaultSubject>> {
  const [items, topics, months] = await Promise.all([
    entries.at([VAULT_ROOT, ITEMS_FOLDER]),
    entries.at([VAULT_ROOT, TOPICS]),
    vaultLogMonths(entries),
  ]);

  return [
    ...items.flatMap(({ path, type }) =>
      type === "tree" && isItemFolder(path) ? [{ kind: "item" as const, item: Number(path) }] : [],
    ),
    ...topics.flatMap(({ path, type }) => {
      const topic = Number(TOPIC_NOTE.exec(path)?.[1]);

      return type === "blob" && Number.isSafeInteger(topic)
        ? [{ kind: "topic" as const, topic }]
        : [];
    }),
    ...months.map((month) => ({ kind: "log-month" as const, month })),
  ];
}

export function vaultFileName(subject: VaultSubject, name: string): boolean {
  return (
    vaultNotePath(subject).split("/").at(-1) === name ||
    (subject.kind === "item" && isSweptKey(itemFileKey(subject.item, name)))
  );
}

export async function vaultTreeFiles(entries: VaultEntries, subject: VaultSubject) {
  const directory = vaultNotePath(subject).split("/").slice(0, -1);
  const prefix = directory.join("/");
  const found = await entries.at(directory);

  return found.flatMap(({ path: name, type, sha }) => {
    const path = `${prefix}/${name}`;
    return type === "blob" && vaultFileName(subject, name) ? [{ path, sha }] : [];
  });
}
