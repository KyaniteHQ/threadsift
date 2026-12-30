import assert from "node:assert/strict";
import { DatabaseSync, StatementSync } from "node:sqlite";

import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { z } from "zod";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { BACKUP_TABLES } from "../src/features/backup/core/backup-tables.ts";
import { servedDocument } from "../src/http/served-document.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { paste } from "./library-fixtures.ts";

const DOCUMENT = "/api/v1/openapi.json";

const DocumentSchema = z.looseObject({
  openapi: z.string(),
  paths: z.record(z.string(), z.record(z.string(), z.unknown())),
});

const RefusesOtherMethods = z.object({ responses: z.object({ 405: z.unknown() }) });

const SaysOtherLibrary = z.object({ responses: z.object({ 412: z.unknown() }) });

const ANSWERED_BY_THE_BOT = "ai-tasks";

const WRITES = /^\s*(?:insert|update|delete|replace)\b|\b(?:insert into|delete from)\b/iu;

const ShapeSchema = z.looseObject({
  type: z.union([z.string(), z.array(z.string())]).optional(),
  enum: z.tuple([z.json()]).rest(z.json()).optional(),
  oneOf: z.tuple([z.unknown()]).rest(z.unknown()).optional(),
  minimum: z.number().default(0),
  exclusiveMinimum: z.number().default(-1),
  required: z.array(z.string()).default([]),
  properties: z.record(z.string(), z.unknown()).default({}),
});

const TakesBodySchema = z.object({
  requestBody: z.object({
    content: z.object({ "application/json": z.object({ schema: z.unknown() }) }),
  }),
});

const SHOWN = 90;

const StatementsSchema = z.array(z.object({ sourceSQL: z.string() }));

const SignedInSchema = z.object({ signIn: z.string() });

type Known = Readonly<Record<string, Json>>;

function sampleOf(schema: unknown, known: Known): Json {
  const shape = ShapeSchema.parse(schema);

  if (shape.enum !== undefined) return shape.enum[0];
  if (shape.oneOf !== undefined) return sampleOf(shape.oneOf[0], known);

  const [type = "string"] = [shape.type ?? "string"].flat();

  switch (type) {
    case "object":
      return Object.fromEntries(
        shape.required.map((name) => [
          name,
          known[name] ?? sampleOf(shape.properties[name], known),
        ]),
      );
    case "integer":
      return Math.max(shape.minimum, shape.exclusiveMinimum + 1);
    case "boolean":
      return true;
    default:
      return "a";
  }
}

function bodyFor(operation: unknown, known: Known): Json {
  const taken = TakesBodySchema.safeParse(operation);

  return taken.success
    ? sampleOf(taken.data.requestBody.content["application/json"].schema, known)
    : null;
}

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
    document = DocumentSchema.parse(JSON.parse(servedDocument(instance.app, false, "/api/")));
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

  it("runs no writing statement for a GET, also when the session has expired", async (t) => {
    using database = new DatabaseSync(instance.databaseFile);
    const writing: Array<string> = [];
    const run = vi.spyOn(StatementSync.prototype, "run");
    const all = vi.spyOn(StatementSync.prototype, "all");

    t.onTestFinished(() => {
      run.mockRestore();
      all.mockRestore();
    });

    const readAll = async (caller: string) => {
      for (const path of reads) {
        run.mockClear();
        all.mockClear();
        await statusOf("GET", path, { cookie });

        const statements = StatementsSchema.parse([...run.mock.contexts, ...all.mock.contexts]);

        assert.ok(path === DOCUMENT || statements.length > 0, path);
        writing.push(
          ...statements.flatMap(({ sourceSQL }) =>
            WRITES.test(sourceSQL) ? [`${path} for ${caller}: ${sourceSQL.slice(0, SHOWN)}`] : [],
          ),
        );
      }
    };

    await readAll("the owner");
    database.exec("update sessions set expires_at = 1");
    await readAll("an expired session");
    assert.deepEqual(writing, []);
  });

  it("refuses a write to a record of a library that a Restore has replaced", async (t) => {
    const other = await Instance.start();
    const taken: Array<string> = [];
    let refused = 0;

    t.onTestFinished(() => other.close());
    await other.setUp();
    await paste(other, "record", { title: "A record" });

    const shown = {
      ...(await other.read("GET", "/api/session", SignedInSchema)),
      notAfter: Date.now() + MINUTE_MS / 2,
    };

    for (const [path, methods] of Object.entries(document.paths)) {
      const [, kind = ""] = /^\/api\/(?:v1\/)?([\w-]+)\/\{\w+\}/u.exec(path) ?? [];

      if (kind === ANSWERED_BY_THE_BOT || !(kind.replaceAll("-", "_") in BACKUP_TABLES)) continue;

      for (const [method, operation] of Object.entries(methods)) {
        if (method === "get") continue;

        const { status, body } = await other.send(
          method.toUpperCase(),
          path.replaceAll(/\{[^}]+\}/gu, "1"),
          bodyFor(operation, shown),
          { [DATABASE_HEADER]: "0".repeat(32) },
        );

        refused += Number(status === 412);

        if (!SaysOtherLibrary.safeParse(operation).success) {
          taken.push(
            `${method} ${path} declares no 412: declare it, as each write to a record does, and refuse a request that names another library`,
          );
        } else if (status !== 412) {
          taken.push(`${method} ${path} answers ${String(status)} ${body.slice(0, SHOWN)}`);
        }
      }
    }

    assert.deepEqual(taken, []);
    assert.ok(refused > 0);
    assert.equal(other.database.rowCount("items"), 1);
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
