import assert from "node:assert/strict";

import { z } from "zod";

import { BookmarkWindowStateSchema } from "../src/core/contract/import-contract.ts";
import { createAgentToken } from "./agent-token.ts";
import type { ScriptWorld } from "./bot-script-world.ts";

export const post = (n: number) => String(3_000_000_000 + n);
export const descendingId = (n: number) => String(4_000_000_000 + n);
export const descending = (start: number, length: number) =>
  Array.from({ length }, (_, index) => descendingId(start - index));

const Items = z.object({ items: z.array(z.object({ id: z.number(), originalUrl: z.string() })) });

export const pagesOf = (list: ReadonlyArray<string>) =>
  Array.from({ length: Math.ceil(list.length / 100) }, (_, n) =>
    list.slice(n * 100, n * 100 + 100),
  );
export const postUrl = (id: string) => `https://x.com/i/status/${id}`;

export function bookmarkSync(current: () => ScriptWorld) {
  const run = async (args: ReadonlyArray<string>, env = current().env()) =>
    (await current().folder.run(args, env)).word;
  const ids = (list: ReadonlyArray<string>) =>
    current().folder.made("bookmarks", JSON.stringify({ ids: list }));
  const marker = () =>
    current().instance.read("GET", "/api/imports/x-bookmarks-marker", BookmarkWindowStateSchema);
  const idOf = async (url: string) =>
    (
      await current().instance.read("GET", `/api/items?url=${encodeURIComponent(url)}`, Items)
    ).items.find((item) => item.originalUrl === url)?.id;
  async function beginBookmarks(env = current().env()) {
    const hex = (await run(["mark"])).slice("TS_".length);
    assert.equal(await run(["bookmarks-cursor", hex], env), "ok");
    return hex;
  }

  async function bookmarkPages(
    pages: ReadonlyArray<ReadonlyArray<string>>,
    mode = "page",
    env = current().env(),
  ) {
    const hex = await beginBookmarks(env);
    const results: Array<string> = [];
    async function visit(index: number): Promise<void> {
      const page = pages[index];
      if (!page) return;
      const result = await run(["bookmarks-send", await ids(page), mode, hex], env);
      assert.match(result, /^ok /u);
      results.push(result);
      if (result.endsWith(" more")) await visit(index + 1);
    }
    await visit(0);
    assert.equal(await run(["bookmarks-finish", hex], env), "ok");
    return results;
  }

  async function removeItem(id: string) {
    const item = await idOf(postUrl(id));
    assert.notEqual(item, undefined);
    assert.equal(
      (await current().instance.send("DELETE", `/api/v1/items/${String(item)}`)).status,
      204,
    );
  }
  async function unlimited() {
    const token = await createAgentToken(current().instance, "bookmark import", {
      dailyBudget: null,
    });
    return current().env(current().address, token.value);
  }

  return { run, ids, marker, idOf, beginBookmarks, bookmarkPages, removeItem, unlimited };
}
