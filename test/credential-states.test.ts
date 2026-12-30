import assert from "node:assert/strict";

import { it, onTestFinished } from "vitest";
import { z } from "zod";

import { snapshotDatabase } from "./instance-database.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { SAVED_CREDENTIALS } from "./saved-credentials.ts";

const OTHER_KEY = "1".repeat(64);

const DocumentSchema = z.looseObject({
  paths: z.record(z.string(), z.record(z.string(), z.unknown())),
});

const SEALED_COLUMNS =
  "select tables.name || '.' || columns.name as name from sqlite_schema as tables, pragma_table_info(tables.name) as columns where tables.type = 'table' and columns.name like 'sealed%' order by 1";

const NameSchema = z.object({ name: z.string() });

const SAVED_WORDS = new Set(["saved", "connected"]);

const NOT_IN_SETTINGS = [
  "openrouter_connect_transactions.sealed_verifier",
  "reddit_account.sealed_session",
  "settings.sealed_key",
  "vault_settings.sealed_token",
];

function wordsIn(value: unknown, at: string): ReadonlyArray<readonly [at: string, word: string]> {
  if (typeof value === "string") return [[at, value]];
  if (typeof value !== "object" || value === null) return [];

  return Object.entries(value).flatMap(([key, held]) => wordsIn(held, `${at} ${key}`));
}

async function settingPathsOf(instance: Instance): Promise<ReadonlyArray<string>> {
  const answer = await instance.fetch("/api/openapi.json", {
    headers: { cookie: instance.ownerCookie },
  });

  assert.equal(answer.status, 200, await answer.clone().text());

  return Object.entries(DocumentSchema.parse(await answer.json()).paths).flatMap(
    ([path, methods]) =>
      path.startsWith("/api/settings") && !path.includes("{") && "get" in methods ? [path] : [],
  );
}

async function settingsOf(
  instance: Instance,
  paths: ReadonlyArray<string>,
  cookie = instance.ownerCookie,
): Promise<ReadonlyMap<string, string>> {
  const words = await Promise.all(
    paths.map(async (path) => {
      const body = await (await instance.fetch(path, { headers: { cookie } })).text();

      return body.startsWith("{") ? wordsIn(JSON.parse(body), path) : [];
    }),
  );

  return new Map(words.flat());
}

const startedWith = async (secretKey?: string, snapshot?: Uint8Array) => {
  const instance = await Instance.start({
    ...(secretKey !== undefined && { secretKey }),
    ...(snapshot && { snapshot }),
  });

  onTestFinished(() => instance.close());

  if (snapshot === undefined) await instance.setUp();

  return instance;
};

it("says of every saved credential in the same words that it is missing or cannot be opened", async () => {
  const saved = await startedWith(SECRET_KEY);

  for (const { path, settings } of SAVED_CREDENTIALS) {
    const { status } = await saved.send("PUT", path, settings);

    assert.equal(status, 200, path);
  }

  const unsaved = saved.database
    .rows(NameSchema, SEALED_COLUMNS)
    .filter(({ name }) => {
      const [table = "", column = ""] = name.split(".");

      return saved.database.rowCount(table, `${column} is not null`) === 0;
    })
    .map(({ name }) => name);

  assert.deepEqual(unsaved, NOT_IN_SETTINGS);

  const snapshot = await snapshotDatabase(saved.databaseFile);
  const cookie = saved.ownerCookie;
  const paths = await settingPathsOf(saved);
  const nothingSaved = await settingsOf(await startedWith(SECRET_KEY), paths);
  const conditions = {
    "nothing is saved and there is no sealing key": {
      says: "no-sealing-key",
      settings: await settingsOf(await startedWith(), paths),
    },
    "there is no sealing key": {
      says: "no-sealing-key",
      settings: await settingsOf(await startedWith(undefined, snapshot), paths, cookie),
    },
    "another sealing key is set": {
      says: "unreadable",
      settings: await settingsOf(await startedWith(OTHER_KEY, snapshot), paths, cookie),
    },
  };
  const settings = await settingsOf(saved, paths);
  const credentials = [...nothingSaved].flatMap(([at, word]) =>
    word === "none" && SAVED_WORDS.has(settings.get(at) ?? "") ? [at] : [],
  );

  assert.deepEqual(
    {
      unseen: SAVED_CREDENTIALS.map(({ path }) => path).filter(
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
