import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import { BACKUP_TABLES } from "../src/features/backup/core/backup-tables.ts";
import { Instance } from "./instance.ts";

const DOCUMENT = "/api/openapi.json";

const DocumentSchema = z.looseObject({
  openapi: z.string(),
  paths: z.record(z.string(), z.record(z.string(), z.unknown())),
});

const RefusesOtherMethods = z.object({ responses: z.object({ 405: z.unknown() }) });

const SaysOtherLibrary = z.object({ responses: z.object({ 412: z.unknown() }) });

const ANSWERED_BY_THE_BOT = "ai-tasks";

const NameSchema = z.object({ name: z.string() });

const KEYWORDS_OF_3_0 = new Set(["nullable"]);

const FLAGS_AT_END = /\/[dgimsuvy]+$/u;

const EXAMPLES = new Set(["const", "default", "enum", "example", "examples"]);

type Found = Readonly<{ at: string; key: string; value: unknown }>;

function keywordsUnder(value: unknown, at = ""): ReadonlyArray<Found> {
  if (typeof value !== "object" || value === null) return [];

  const found: Array<Found> = [];

  for (const [key, held] of Object.entries(z.record(z.string(), z.unknown()).parse({ ...value }))) {
    if (!at.endsWith("/properties")) found.push({ at, key, value: held });
    if (!EXAMPLES.has(key)) found.push(...keywordsUnder(held, at + "/" + key));
  }

  return found;
}

function faultOf({ key, value }: Found): string | null {
  if (KEYWORDS_OF_3_0.has(key)) return "is a keyword of OpenAPI 3.0 that 3.1 does not have";
  if (/^exclusive(?:Min|Max)imum$/u.test(key) && typeof value === "boolean") {
    return "is a number in OpenAPI 3.1";
  }
  if (key !== "pattern" || typeof value !== "string") return null;
  if (FLAGS_AT_END.test(value)) return "holds the flags of a RegExp in its text: " + value;

  try {
    return new RegExp(value, "u").global ? "sets flags" : null;
  } catch {
    return "is not a regular expression: " + value;
  }
}

describe("every route of the served document", () => {
  let instance: Instance;
  let document: z.infer<typeof DocumentSchema>;
  let reads: ReadonlyArray<string>;
  let cookie: string;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    cookie = instance.ownerCookie;
    document = await instance.read("GET", DOCUMENT, DocumentSchema);
    reads = [
      DOCUMENT,
      ...Object.entries(document.paths).flatMap(([path, methods]) =>
        "get" in methods ? [path.replaceAll(/\{[^}]+\}/gu, "1")] : [],
      ),
    ];
  });

  afterAll(() => instance.close());

  const statusOf = async (method: string, path: string, headers: HeadersInit) => {
    const response = await instance.fetch(path, { method, headers });

    await response.arrayBuffer();

    return response.status;
  };

  it("answers a HEAD with the status of its GET, to the owner and to a stranger", async () => {
    const differing: Array<string> = [];
    const answersHead = reads.filter(
      (path) => !RefusesOtherMethods.safeParse(document.paths[path]?.["get"]).success,
    );

    for (const path of answersHead) {
      for (const [caller, headers] of [
        ["the owner", { cookie }],
        ["a stranger", {}],
      ] as const) {
        const get = await statusOf("GET", path, headers);
        const head = await statusOf("HEAD", path, headers);

        if (head !== get) {
          differing.push(
            path + " answers " + caller + " " + String(get) + ", and a HEAD " + String(head),
          );
        }
      }
    }

    assert.deepEqual(differing, []);
  });

  it("writes nothing for a GET, also when everything that can expire has expired", async () => {
    using database = new DatabaseSync(instance.databaseFile);
    const version = database.prepare("pragma data_version");
    const versionNow = () => JSON.stringify(version.get());
    const writing: Array<string> = [];
    const readAll = async () => {
      for (const path of reads) {
        const before = versionNow();

        await statusOf("GET", path, { cookie });

        if (versionNow() !== before) writing.push(path);
      }
    };

    await readAll();

    for (const { name: table } of z
      .array(NameSchema)
      .parse(database.prepare("select name from sqlite_master where type = 'table'").all())) {
      for (const { name: column } of z
        .array(NameSchema)
        .parse(database.prepare("select name from pragma_table_info(?)").all(table))) {
        if (/expire/u.test(column)) {
          database.exec('update "' + table + '" set "' + column + '" = 1');
        }
      }
    }

    await readAll();
    assert.deepEqual(writing, []);
  });

  it("refuses a write to a record of a library that a Restore has replaced", async () => {
    const other = await Instance.start();
    const taken: Array<string> = [];
    const refusals = new Set<number>();

    try {
      await other.setUp();

      for (const [path, methods] of Object.entries(document.paths)) {
        const [, kind = ""] = /^\/api\/([\w-]+)\/\{\w+\}/u.exec(path) ?? [];

        if (kind === ANSWERED_BY_THE_BOT || !(kind.replaceAll("-", "_") in BACKUP_TABLES)) continue;

        for (const [method, operation] of Object.entries(methods)) {
          if (method === "get") continue;

          const { status } = await other.send(
            method.toUpperCase(),
            path.replaceAll(/\{[^}]+\}/gu, "1"),
            {},
            { [DATABASE_HEADER]: "0".repeat(32) },
          );

          refusals.add(status);

          if (
            !SaysOtherLibrary.safeParse(operation).success ||
            (status !== 412 && status !== 400)
          ) {
            taken.push(`${method} ${path} answers ${String(status)}`);
          }
        }
      }
    } finally {
      await other.close();
    }

    assert.deepEqual(taken, []);
    assert.ok(refusals.has(412));
  });

  it("describes its data in the words of the OpenAPI version it names", () => {
    assert.equal(document.openapi, "3.1.0");
    assert.deepEqual(
      keywordsUnder(document).flatMap((found) => {
        const fault = faultOf(found);

        return fault === null ? [] : [found.at + "/" + found.key + " " + fault];
      }),
      [],
    );
  });
});
