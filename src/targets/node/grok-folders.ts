import { mkdir, readFile, readdir, rmdir, stat, unlink } from "node:fs/promises";
import { basename, join } from "node:path";

import { errnoCodeOf } from "../../core/kernel/failure-log.ts";
import { inChildFolders } from "./cli-process.ts";
import type { ChildFolders } from "./cli-process.ts";
import { localToolNames } from "./grok-surface.ts";
import type { ToolList } from "./grok-surface.ts";

const CHILD_TEMP_FOLDER = "/tmp";

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

export interface RunFolders extends ChildFolders {
  readonly grokHome: string;
  readonly promptFile: string;
  readonly authFile: string;
}

export interface FileStamp {
  readonly size: number;
  readonly modifiedMs: number;
}

export interface BinaryIdentity extends FileStamp {
  readonly path: string;
}

export function sameFileIdentity<Identity extends FileStamp>(
  first: Readonly<Identity>,
  second: Readonly<Identity> | null,
  ...fields: ReadonlyArray<keyof Identity>
): boolean {
  return (
    second !== null &&
    first.size === second.size &&
    first.modifiedMs === second.modifiedMs &&
    fields.every((field) => first[field] === second[field])
  );
}

export function authFileOf(grokHome: string | undefined, dataDir: string): string {
  return join(grokHome ?? join(dataDir, "grok"), "auth.json");
}

export function inRunFolders<Result>(work: (folders: RunFolders) => Promise<Result>) {
  return inChildFolders(async (folders) => {
    const grokHome = join(folders.root, "grok");

    const grokFolders = {
      ...folders,
      grokHome,
      promptFile: join(folders.root, "prompt.txt"),
      authFile: join(grokHome, "auth.json"),
    };

    await mkdir(grokHome);

    return work(grokFolders);
  });
}

export async function identityOf(path: string): Promise<BinaryIdentity | null> {
  try {
    const { size, mtimeMs } = await stat(path);

    return { path, size, modifiedMs: mtimeMs };
  } catch {
    return null;
  }
}

interface Listing {
  readonly directories: ReadonlyArray<string>;
  readonly unexpected: boolean;
}

interface Sessions {
  readonly folders: ReadonlyArray<string>;
  readonly unexpected: boolean;
}

async function listingOf(folder: string): Promise<Listing> {
  try {
    const entries = await readdir(folder, { withFileTypes: true });

    return {
      directories: entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name),
      unexpected: entries.some((entry) => !entry.isDirectory() && !entry.isFile()),
    };
  } catch (cause) {
    return { directories: [], unexpected: errnoCodeOf(cause) !== "ENOENT" };
  }
}

async function sessionFolders(grokHome: string): Promise<Sessions> {
  const sessions = join(grokHome, "sessions");
  const groups = await listingOf(sessions);

  const inGroups = await Promise.all(
    groups.directories.map(async (group) => ({
      group,
      listing: await listingOf(join(sessions, group)),
    })),
  );

  const named = inGroups.flatMap(({ group, listing }) =>
    listing.directories.map((name) => ({ name, path: join(sessions, group, name) })),
  );

  return {
    folders: named.filter(({ name }) => SESSION_ID.test(name)).map(({ path }) => path),
    unexpected:
      groups.unexpected ||
      inGroups.some(({ listing }) => listing.unexpected) ||
      named.some(({ name }) => !SESSION_ID.test(name)),
  };
}

export async function toolListOf(grokHome: string): Promise<ToolList> {
  const { folders, unexpected } = await sessionFolders(grokHome);

  if (unexpected) return { kind: "unreadable" };

  if (folders.length === 0) return { kind: "absent" };

  const lists = await Promise.all(
    folders.map(async (folder) =>
      localToolNames(await readFile(join(folder, "tool_definitions.json"), "utf8").catch(() => "")),
    ),
  );

  const names = lists.flatMap((list) => list ?? []);

  return lists.every((list) => list !== null)
    ? { kind: "listed", names: names.toSorted() }
    : { kind: "unreadable" };
}

export async function sweepGrokTemp({ grokHome, root }: RunFolders): Promise<void> {
  const ids = (await sessionFolders(grokHome)).folders.map((folder) => basename(folder));

  await Promise.all(
    ids.map((id) => rmdir(join(CHILD_TEMP_FOLDER, "sessions", id)).catch(() => null)),
  );

  const lockFolder = join(CHILD_TEMP_FOLDER, `grok-file-lock-${String(process.getuid?.() ?? 0)}`);

  const slots = (await readdir(lockFolder).catch(() => [])).filter((name) =>
    name.endsWith(".slot"),
  );

  await Promise.all(
    slots.map(async (name) => {
      const file = join(lockFolder, name);

      if ((await readFile(file, "utf8").catch(() => "")).includes(root)) {
        await unlink(file).catch(() => null);
      }
    }),
  );
}
