import { execFile } from "node:child_process";
import { randomInt } from "node:crypto";

import { expect, test } from "@playwright/test";
import type { APIRequestContext } from "@playwright/test";
import { z } from "zod";
import type { ZodType } from "zod";

import {
  ItemDetailResponseSchema,
  ItemPageResponseSchema,
  ItemResponseSchema,
  SavedItemResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import type { ReadMarkRequest } from "../src/core/contract/reading-progress.ts";
import type { SaveItemInput } from "../src/core/contract/save-wire.ts";
import { libraryHeader } from "./library-header.ts";

const ownedBy = new WeakMap<APIRequestContext, Set<number>>();

const ownedUrls = new WeakMap<APIRequestContext, ReadonlySet<string>>();

function ownItem(request: APIRequestContext, id: number): number {
  ownedBy.set(request, (ownedBy.get(request) ?? new Set()).add(id));

  return id;
}

export function ownUrls(request: APIRequestContext, urls: ReadonlyArray<string>): void {
  ownedUrls.set(request, new Set([...(ownedUrls.get(request) ?? []), ...urls]));
}

async function idsOfUrls(request: APIRequestContext, urls: ReadonlySet<string>) {
  const found: Array<number> = [];
  const collect = async (cursor: string | null): Promise<void> => {
    const read = await request.get("/api/items", cursor === null ? {} : { params: { cursor } });
    const page = ItemPageResponseSchema.parse(await read.json());

    found.push(
      ...page.items.filter(({ originalUrl }) => urls.has(originalUrl)).map(({ id }) => id),
    );
    if (page.next !== null) await collect(page.next);
  };

  if (urls.size > 0) await collect(null);

  return found;
}

export async function writeHeaders(request: APIRequestContext) {
  return {
    origin: new URL(test.info().project.use.baseURL ?? "").origin,
    ...(await libraryHeader(request)),
  };
}

export async function removedItem(request: APIRequestContext, id: number): Promise<number> {
  const removed = await request.delete(`/api/items/${String(id)}`, {
    headers: await writeHeaders(request),
  });

  return removed.status();
}

export async function removeOwnItems(
  owner: APIRequestContext,
  request: APIRequestContext,
): Promise<void> {
  const urls = ownedUrls.get(owner) ?? new Set<string>();
  const ids = new Set([...(ownedBy.get(owner) ?? []), ...(await idsOfUrls(request, urls))]);

  const headers = await writeHeaders(request);

  ownedBy.delete(owner);
  ownedUrls.delete(owner);

  const removals = await Promise.allSettled(
    [...ids].map(async (id) => {
      const removed = await request.delete(`/api/items/${String(id)}`, { headers });

      expect([204, 404], `the delete of Item ${String(id)}`).toContain(removed.status());
    }),
  );

  for (const removal of removals) if (removal.status === "rejected") throw removal.reason;
}

export async function savedItem(
  request: APIRequestContext,
  input: Readonly<SaveItemInput>,
): Promise<number> {
  const saved = await request.post("/api/items", { data: input });

  expect(saved.status(), `the Paste of ${input.url}`).toBe(201);

  return ownItem(request, SavedItemResponseSchema.parse(await saved.json()).item.id);
}

export async function markedItem(
  request: APIRequestContext,
  id: number,
  mark: Readonly<ReadMarkRequest>,
) {
  return request.put(`/api/items/${String(id)}/read`, {
    data: mark,
    headers: await writeHeaders(request),
  });
}

async function readItem<Read>(
  request: APIRequestContext,
  path: string,
  schema: ZodType<{ item: Read }>,
): Promise<Read> {
  const read = await request.get(path);

  return schema.parse(await read.json()).item;
}

export function itemDetail(request: APIRequestContext, id: number) {
  return readItem(request, `/api/items/${String(id)}`, ItemDetailResponseSchema);
}

export function itemStatus(request: APIRequestContext, id: number) {
  return readItem(request, `/api/items/${String(id)}/status`, ItemResponseSchema);
}

export async function markedElsewhere(
  request: APIRequestContext,
  id: number,
  read: boolean,
): Promise<void> {
  await expect
    .poll(
      async () => {
        const { revision } = await itemStatus(request, id);

        return (await markedItem(request, id, { read, itemRevision: revision })).status();
      },
      { message: "the mark from another browser" },
    )
    .toBe(200);
}

export const savedTopicItem = (
  request: APIRequestContext,
  topic: Readonly<{ link: string; name: string; itemTitle: string; summary: string }>,
  markdown: string,
  { tag, keyPoint }: Readonly<{ tag: string; keyPoint: string }>,
): Promise<number> =>
  savedItem(request, {
    url: topic.link,
    page: { markdown, title: topic.itemTitle },
    digest: {
      title: topic.itemTitle,
      topic: topic.name,
      tags: [tag],
      summary: topic.summary,
      keyPoints: [keyPoint],
    },
  });

const PORT = process.env["THREADSIFT_SMOKE_PORT"] ?? "8799";

const SQLITE_SCRIPT =
  "const db = new (require('node:sqlite').DatabaseSync)(process.argv[1]); db.exec('pragma busy_timeout = 5000'); db.exec(process.argv[2]);";

const DATABASE_COMMAND = {
  container: [
    "podman",
    "exec",
    `threadsift-smoke-${PORT}`,
    "node",
    "-e",
    SQLITE_SCRIPT,
    "/data/threadsift.db",
  ],
  node: ["node", "-e", SQLITE_SCRIPT, ".wrangler/smoke/node/threadsift.db"],
  worker: [
    "pnpm",
    "exec",
    "wrangler",
    "d1",
    "execute",
    "DB",
    "--local",
    "--persist-to",
    ".wrangler/smoke/state",
    "--command",
  ],
} as const;

export function runOnDatabase(statement: string): Promise<void> {
  const target = z.enum(["worker", "container", "node"]).parse(process.env["THREADSIFT_TARGET"]);
  const [command = "", ...args] = DATABASE_COMMAND[target];

  return new Promise((resolve, reject) => {
    execFile(command, [...args, statement], { timeout: 60_000 }, (error) => {
      if (error === null) resolve();
      else reject(new Error(`${command} could not change the smoke database`, { cause: error }));
    });
  });
}

export function relatedItem(itemId: number, relatedId: number, reason: string): Promise<void> {
  return runOnDatabase(
    `insert into related_items (item_id, related_id, position, reason) values (${String(itemId)}, ${String(relatedId)}, 0, '${reason.replaceAll("'", "''")}')`,
  );
}

export async function whileRestoreHolds(act: () => Promise<void>): Promise<void> {
  const now = String(Date.now());
  const id = String(randomInt(1_000_000_000, 2_000_000_000));

  await runOnDatabase(
    `insert into restores (id, state, phase, bytes, parts, part_bytes, created_at, updated_at) values (${id}, 'paused', 'files', 1, 1, 1, ${now}, ${now})`,
  );

  try {
    await act();
  } finally {
    await runOnDatabase(`delete from restores where id = ${id}`);
  }
}

export async function storeNote(
  request: APIRequestContext,
  id: number,
  body: string,
): Promise<void> {
  const { note } = await itemDetail(request, id);
  const stored = await request.put(`/api/items/${String(id)}/note`, {
    headers: await writeHeaders(request),
    data: { body, revision: note.revision },
  });

  expect(stored.status(), "the Note stored through the API").toBe(200);
}
