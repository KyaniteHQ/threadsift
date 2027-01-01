import assert from "node:assert/strict";

import { it, vi } from "vitest";
import { z } from "zod";

import { createAgentToken } from "./agent-token.ts";
import { instanceBefore, page as webPage } from "./waiting-fixtures.ts";

const INSTANCE = "http://localhost";
const HELD = "https://site.test/article";

async function extensionModule<Schema extends z.ZodType>(
  name: string,
  schema: Schema,
): Promise<z.output<Schema>> {
  return schema.parse(await import(new URL(`../extension/lib/${name}.ts`, import.meta.url).href));
}

interface Shown {
  readonly kind: string;
  readonly itemUrl?: string;
}

const SaveModule = z.object({
  savePage: z.custom<() => Promise<Shown>>((value) => typeof value === "function"),
});

const FactsModule = z.object({
  SAVE_STATE_FACTS: z.object({ "other-spelling": z.record(z.string(), z.string()) }),
});

const pageOf = (words: string) => ({
  title: words,
  markdown: `${words} that the owner read in a tab. `.repeat(40),
});

it("says that a page was not taken when the library holds it under another spelling", async (t) => {
  const { instance } = await instanceBefore(t, ["site.test"], webPage);
  const { value: token } = await createAgentToken(instance, "extension", {
    scopes: ["read", "add", "delete"],
  });
  let tab = { url: HELD, ...pageOf("First words") };
  const browser = {
    runtime: { id: "extension" },
    tabs: { query: () => Promise.resolve([{ id: 1, url: tab.url }]) },
    scripting: { executeScript: () => Promise.resolve([{ result: tab }]) },
    permissions: { contains: () => Promise.resolve(true) },
    storage: { local: { get: () => Promise.resolve({ instance: INSTANCE, token }) } },
  };

  t.onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  vi.stubGlobal("chrome", browser);
  vi.stubGlobal("browser", browser);
  vi.stubGlobal(
    "fetch",
    (url: string, { redirect: _redirect, signal: _signal, ...init }: RequestInit) =>
      instance.fetch(url, init),
  );

  const { savePage } = await extensionModule("save", SaveModule);
  const { SAVE_STATE_FACTS } = await extensionModule("save-state-facts", FactsModule);

  const itemUrl = `${INSTANCE}/items/1`;

  assert.deepEqual(await savePage(), { kind: "saved", itemUrl });
  await instance.settledItem(1);

  const held = await instance.detail(1);

  tab = { url: `${HELD}/`, ...pageOf("Other words") };

  assert.deepEqual(await savePage(), { kind: "other-spelling", itemUrl });
  assert.partialDeepStrictEqual(SAVE_STATE_FACTS["other-spelling"], {
    text: "This page is already in Threadsift under another spelling of its address. Its text there was not changed.",
    badge: "not-saved",
    action: "open-item",
  });
  assert.deepEqual(await instance.detail(1), held);
});
