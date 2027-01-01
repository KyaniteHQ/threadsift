import assert from "node:assert/strict";

import { afterEach, beforeEach, it, vi } from "vitest";
import type { TestContext } from "vitest";
import { z } from "zod";

import { createAgentToken } from "./agent-token.ts";
import { atClock } from "./clock-fixtures.ts";
import type { Instance } from "./instance.ts";
import { instanceBefore, page as webPage } from "./waiting-fixtures.ts";

const INSTANCE = "http://localhost";
const HELD = "https://site.test/article";
const OTHER = "https://other.test";
const HOUR_MS = 3_600_000;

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

interface Changed {
  readonly write: string;
  readonly check?: string;
}

const ChangeModule = z.object({
  changeSettings: z.custom<
    (change: Readonly<{ origin: string; token: string | null }>) => Promise<Changed>
  >((value) => typeof value === "function"),
});

const FactsModule = z.object({
  SAVE_STATE_FACTS: z.object({ "other-spelling": z.record(z.string(), z.string()) }),
});

const pageOf = (words: string) => ({
  title: words,
  markdown: `${words} that the owner read in a tab. `.repeat(40),
});

const kept = new Map<string, string>();
const removed: Array<string> = [];
let tab = { url: HELD, ...pageOf("First words") };

const browser = {
  runtime: { id: "extension", getManifest: () => ({}) },
  tabs: { query: () => Promise.resolve([{ id: 1, url: tab.url, incognito: true }]) },
  scripting: { executeScript: () => Promise.resolve([{ result: tab }]) },
  permissions: {
    contains: () => Promise.resolve(true),
    getAll: () => Promise.resolve({ origins: [`${INSTANCE}/*`, `${OTHER}/*`] }),
    remove: ({ origins }: Readonly<{ origins: ReadonlyArray<string> }>) => {
      removed.push(...origins);

      return Promise.resolve(true);
    },
  },
  storage: {
    local: {
      get: () => Promise.resolve(Object.fromEntries(kept)),
      set: (values: Readonly<Record<string, string>>) => {
        for (const [name, value] of Object.entries(values)) kept.set(name, value);

        return Promise.resolve();
      },
    },
  },
};

beforeEach(() => {
  tab = { url: HELD, ...pageOf("First words") };
  kept.clear();
  removed.length = 0;
  vi.stubGlobal("chrome", browser);
  vi.stubGlobal("browser", browser);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function signedInInstance(t: TestContext): Promise<Instance> {
  const { instance } = await instanceBefore(t, ["site.test"], webPage);
  const { value: token } = await createAgentToken(instance, "extension", {
    scopes: ["read", "add", "delete"],
  });

  kept.set("instance", INSTANCE).set("token", token);

  return instance;
}

const sentTo = (
  instance: Instance,
  url: string,
  { redirect: _redirect, signal: _signal, ...init }: RequestInit,
) => instance.fetch(url, init);

it("says that a page was not taken when the library holds it under another spelling", async (t) => {
  const instance = await signedInInstance(t);

  vi.stubGlobal("fetch", (url: string, init: RequestInit) => sentTo(instance, url, init));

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

it("asks for a new agent token when the address changes, and sends the kept one nowhere", async () => {
  const asked = vi.fn<(url: URL) => Promise<Response>>();
  const { changeSettings } = await extensionModule("change", ChangeModule);

  vi.stubGlobal("fetch", asked);
  kept.set("instance", INSTANCE).set("token", "tsa_own");

  const answer = await changeSettings({ origin: OTHER, token: null });

  assert.equal(answer.write, "token-needed");
  assert.equal(asked.mock.calls.length, 0);
  assert.deepEqual(Object.fromEntries(kept), { instance: INSTANCE, token: "tsa_own" });
  assert.deepEqual(removed, [`${OTHER}/*`]);
});

it("calls an agent token that no request can carry refused, not the address unreachable", async () => {
  const asked = vi.fn<(url: URL) => Promise<Response>>();
  const { changeSettings } = await extensionModule("change", ChangeModule);
  const { savePage } = await extensionModule("save", SaveModule);

  vi.stubGlobal("fetch", asked);

  const answer = await changeSettings({ origin: INSTANCE, token: "tsa_own\u200B" });

  assert.partialDeepStrictEqual(answer, { write: "done", check: "token-refused" });
  assert.deepEqual(await savePage(), { kind: "token-refused" });
  assert.equal(asked.mock.calls.length, 0);
});

it("says that a page was saved when only the answer was lost, and not when the request was", async (t) => {
  const instance = await signedInInstance(t);
  const { savePage } = await extensionModule("save", SaveModule);
  const earlier = Date.now() - HOUR_MS;
  let isLostBefore = false;

  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const isSave = init.method === "POST";

    if (isSave && isLostBefore) throw new TypeError("the request was lost");

    const answer = await sentTo(instance, url, init);

    if (isSave) throw new TypeError("the answer was lost");

    return answer;
  });

  assert.deepEqual(await atClock(() => earlier, savePage), {
    kind: "saved",
    itemUrl: `${INSTANCE}/items/1`,
  });

  isLostBefore = true;

  assert.deepEqual(await savePage(), { kind: "unreachable" });
});
