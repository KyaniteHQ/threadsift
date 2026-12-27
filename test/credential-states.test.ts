import assert from "node:assert/strict";

import { afterAll, beforeAll, it } from "vitest";
import { z } from "zod";

import { snapshotDatabase } from "./instance-database.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import type { Json } from "./instance.ts";

const OTHER_KEY = "1".repeat(64);

const DocumentSchema = z.looseObject({
  paths: z.record(z.string(), z.record(z.string(), z.unknown())),
});

const NameSchema = z.object({ name: z.string() });

const SAVED: Readonly<Record<string, Json>> = {
  "/api/settings/ai": {
    provider: "openai-compatible",
    baseUrl: "http://127.0.0.1:9/v1",
    model: "offline",
    key: "synthetic",
  },
  "/api/settings/github": { token: "github_pat_synthetic" },
  "/api/settings/grok-bot": { webhookUrl: "https://bot.example.com/hook", key: "synthetic" },
  "/api/settings/obsidian": {
    mode: "github",
    repository: "owner/notes",
    branch: "main",
    token: "github_pat_synthetic",
  },
  "/api/settings/reddit-account": { session: "synthetic.session.value" },
  "/api/settings/x-api": { token: "synthetic" },
};

const SAVED_WORDS = new Set(["saved", "connected"]);

const HELD_FOR_ONE_SIGN_IN = "openrouter_connect_transactions.sealed_verifier";

const SEALED_COLUMNS =
  "select tables.name || '.' || columns.name as name from sqlite_schema as tables, pragma_table_info(tables.name) as columns where tables.type = 'table' and columns.name like 'sealed%' order by 1";

function wordsIn(value: unknown, at: string): ReadonlyArray<readonly [at: string, word: string]> {
  if (typeof value === "string") return [[at, value]];
  if (typeof value !== "object" || value === null) return [];

  return Object.entries(value).flatMap(([key, held]) => wordsIn(held, `${at} ${key}`));
}

async function settingsOf(
  instance: Instance,
  cookie = instance.ownerCookie,
): Promise<ReadonlyMap<string, string>> {
  const answer = await instance.fetch("/api/openapi.json", { headers: { cookie } });

  assert.equal(answer.status, 200, await answer.clone().text());

  const { paths } = DocumentSchema.parse(await answer.json());
  const views = Object.entries(paths).filter(
    ([path, methods]) =>
      path.startsWith("/api/settings") && !path.includes("{") && "get" in methods,
  );
  const words = await Promise.all(
    views.map(async ([path]) => {
      const body = await (await instance.fetch(path, { headers: { cookie } })).text();

      return body.startsWith("{") ? wordsIn(JSON.parse(body), path) : [];
    }),
  );

  return new Map(words.flat());
}

const started: Array<Instance> = [];

const startedWith = async (secretKey?: string, snapshot?: Uint8Array) => {
  const instance = await Instance.start({
    ...(secretKey !== undefined && { secretKey }),
    ...(snapshot && { snapshot }),
  });

  started.push(instance);
  if (snapshot === undefined) await instance.setUp();

  return instance;
};

afterAll(() => Promise.all(started.map((instance) => instance.close())));

let saved: Instance;

beforeAll(async () => {
  saved = await startedWith(SECRET_KEY);

  for (const [path, body] of Object.entries(SAVED)) {
    const { status } = await saved.send("PUT", path, body);

    assert.equal(status, 200, path);
  }
});

it("says of every saved credential in the same words that it is missing or cannot be opened", async () => {
  const unsaved = saved.database
    .rows(NameSchema, SEALED_COLUMNS)
    .filter(({ name }) => {
      const [table = "", column = ""] = name.split(".");

      return saved.database.rowCount(table, `${column} is not null`) === 0;
    })
    .map(({ name }) => name);

  assert.deepEqual(unsaved, [HELD_FOR_ONE_SIGN_IN]);

  const snapshot = await snapshotDatabase(saved.databaseFile);
  const cookie = saved.ownerCookie;
  const nothingSaved = await settingsOf(await startedWith(SECRET_KEY));
  const conditions = {
    "nothing is saved and there is no sealing key": {
      says: "no-sealing-key",
      settings: await settingsOf(await startedWith()),
    },
    "there is no sealing key": {
      says: "no-sealing-key",
      settings: await settingsOf(await startedWith(undefined, snapshot), cookie),
    },
    "another sealing key is set": {
      says: "unreadable",
      settings: await settingsOf(await startedWith(OTHER_KEY, snapshot), cookie),
    },
  };
  const settings = await settingsOf(saved);
  const credentials = [...nothingSaved].flatMap(([at, word]) =>
    word === "none" && SAVED_WORDS.has(settings.get(at) ?? "") ? [at] : [],
  );

  assert.deepEqual(
    {
      unseen: Object.keys(SAVED).filter(
        (path) => !credentials.some((at) => at.startsWith(`${path} `)),
      ),
      misnamed: Object.entries(conditions).flatMap(([when, condition]) =>
        credentials.flatMap((at) => {
          const said = condition.settings.get(at);

          return said === condition.says ? [] : [`${at} says ${String(said)} when ${when}`];
        }),
      ),
    },
    { unseen: [], misnamed: [] },
  );
});
