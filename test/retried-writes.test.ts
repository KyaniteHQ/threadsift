import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import { startOfUtcDay } from "../src/core/contract/time-units.ts";
import { selectorIn } from "./highlight-selector.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import type { Json } from "./instance.ts";
import { storedItem } from "./reading-fixtures.ts";
import { older } from "./shelf-fixtures.ts";

const HELD_BY_THE_WRITER = /^(?:previous|expected)\w*$|^replaces$|[Rr]evision$/u;

const DocumentSchema = z.object({
  paths: z.record(
    z.string(),
    z.record(
      z.string(),
      z.object({
        parameters: z.array(z.object({ name: z.string() })).optional(),
        requestBody: z.unknown().optional(),
      }),
    ),
  ),
});

const SchemaNode = z.object({
  $ref: z.string().optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
  content: z.unknown().optional(),
  schema: z.unknown().optional(),
  anyOf: z.array(z.unknown()).optional(),
  oneOf: z.array(z.unknown()).optional(),
  allOf: z.array(z.unknown()).optional(),
});

function namesIn(document: unknown, node: unknown): ReadonlyArray<string> {
  const read = SchemaNode.safeParse(node);

  if (!read.success) return [];

  const { $ref, properties = {}, content, schema, anyOf = [], oneOf = [], allOf = [] } = read.data;

  if ($ref !== undefined) {
    const target = $ref
      .slice(2)
      .split("/")
      .reduce<unknown>((at, key) => z.record(z.string(), z.unknown()).parse(at)[key], document);

    return namesIn(document, target);
  }

  const media = z.record(z.string(), z.unknown()).safeParse(content);

  const inside = [
    ...Object.values(properties),
    ...Object.values(media.data ?? {}),
    schema,
    ...anyOf,
    ...oneOf,
    ...allOf,
  ];

  return [...Object.keys(properties), ...inside.flatMap((inner) => namesIn(document, inner))];
}

interface Request {
  readonly path: string;
  readonly body: Json;
  readonly headers?: Readonly<Record<string, string>>;
}

interface Answer {
  readonly status: number;
  readonly body: string;
}

type Repeat =
  | { readonly refused: string }
  | {
      readonly answered: (repeat: Answer, first: Answer) => void;
      readonly pendingAttemptsIn?: string;
    };

type Retried = Repeat & {
  readonly request: (instance: Instance) => Promise<Request>;
};

const asTheFirst = (repeat: Answer, first: Answer): void => {
  assert.deepEqual(repeat, first);
};

const TablesSchema = z.object({ name: z.string() });

const RowSchema = z.record(z.string(), z.unknown());

function storedRows(instance: Instance, apart: string | undefined): ReadonlyMap<string, unknown> {
  const tables = instance.database.rows(
    TablesSchema,
    "select name from sqlite_schema where type = 'table' and name is not ?",
    apart ?? null,
  );

  return new Map(
    tables.map(({ name }) => [name, instance.database.rows(RowSchema, `select * from "${name}"`)]),
  );
}

async function itemOf(instance: Instance) {
  const id = await storedItem(instance.core.db, {
    postText: "One passage that stays here. Another passage follows it.",
  });

  return { id, item: await instance.detail(id) };
}

const SessionSchema = z.object({ signIn: z.string() });

const CursorSchema = z.object({ updatedAt: z.number() });

const ImportedSchema = z.object({ import: z.object({ cursor: z.string() }) });

const LIMITS = {
  checkLimitMicros: 5_000_000,
  itemLimitMicros: 1_000_000,
  dayLimitMicros: 3_000_000,
};

const WRITES: Readonly<Record<string, Retried>> = {
  "PUT /api/items/{id}/reading-progress": {
    answered: asTheFirst,
    request: async (instance) => {
      const { id, item } = await itemOf(instance);

      return {
        path: `/api/items/${String(id)}/reading-progress`,
        body: {
          percent: 40,
          database: instance.database.libraryName(),
          revision: 0,
          itemRevision: item.revision,
        },
      };
    },
  },
  "PUT /api/items/{id}/read": {
    refused:
      "the screen never sends a mark again: after a lost answer it reads the Item, which shows the mark",
    request: async (instance) => {
      const { id, item } = await itemOf(instance);

      return {
        path: `/api/items/${String(id)}/read`,
        body: { read: true, itemRevision: item.revision },
      };
    },
  },
  "POST /api/items/{id}/highlights": {
    answered: (repeat, first) => {
      assert.deepEqual([first.status, repeat.status], [201, 200]);
      assert.equal(repeat.body, first.body);
    },
    request: async (instance) => {
      const { id, item } = await itemOf(instance);

      return {
        path: `/api/items/${String(id)}/highlights`,
        body: {
          target: { kind: "post" },
          revision: item.highlights.revisions.post,
          selector: selectorIn(item.postText ?? "", "stays here"),
        },
      };
    },
  },
  "PUT /api/items/{id}/note": {
    refused: "a Note save keeps its first revision and shows the conflict",
    request: async (instance) => {
      const { id, item } = await itemOf(instance);

      return {
        path: `/api/items/${String(id)}/note`,
        body: { body: "A note.", revision: item.note.revision },
      };
    },
  },
  "POST /api/items/{id}/delete": {
    answered: (repeat) => {
      assert.deepEqual(JSON.parse(repeat.body), { outcome: "gone" });
    },
    request: async (instance) => {
      const { id, item } = await itemOf(instance);
      const { signIn } = await instance.read("GET", "/api/session", SessionSchema);

      return {
        path: `/api/items/${String(id)}/delete`,
        body: { itemRevision: item.revision, signIn, notAfter: Date.now() + 30_000 },
      };
    },
  },
  "POST /api/items/batch": {
    answered: (repeat, first) => {
      asTheFirst(repeat, first);
      assert.equal(ImportedSchema.parse(JSON.parse(repeat.body)).import.cursor, "2");
    },
    request: async (instance) => {
      const links = [{ url: "http://localhost/private" }];

      await instance.send("POST", "/api/items/batch", {
        links,
        import: { name: "retried", cursor: "1", previous: null },
      });

      const { updatedAt } = await instance.read("GET", "/api/imports/retried", CursorSchema);

      return {
        path: "/api/items/batch",
        body: {
          links,
          import: { name: "retried", cursor: "2", previous: "1", previousUpdatedAt: updatedAt },
        },
      };
    },
  },
  "PUT /api/imports/x-bookmarks-marker": {
    refused: "a run of the Bot never sends it again: the next run reads the marker first",
    request: () =>
      Promise.resolve({
        path: "/api/imports/x-bookmarks-marker",
        body: { cursor: "3,2;1", previousUpdatedAt: null },
      }),
  },
  "PUT /api/settings/x-api/limits": {
    answered: asTheFirst,
    request: () =>
      Promise.resolve({
        path: "/api/settings/x-api/limits",
        body: { ...LIMITS, itemLimitMicros: 1_100_000, previous: LIMITS },
      }),
  },
  "POST /api/shelf/older": {
    refused: "a repeat must not swap the older Item twice: the screen reads the shelf again",
    request: async (instance) => {
      await storedItem(instance.core.db, { savedAt: 1 });
      await storedItem(instance.core.db, { savedAt: 2 });

      return {
        path: "/api/shelf/older",
        headers: { [DATABASE_HEADER]: instance.database.libraryName() },
        body: { replaces: await older(instance), day: startOfUtcDay(Date.now()) },
      };
    },
  },
  "POST /api/settings/ai/openrouter/start": {
    answered: (repeat, first) => {
      assert.deepEqual([first.status, repeat.status], [201, 201]);
    },
    pendingAttemptsIn: "openrouter_connect_transactions",
    request: () =>
      Promise.resolve({
        path: "/api/settings/ai/openrouter/start",
        headers: { "sec-fetch-site": "same-origin" },
        body: { model: "openai/gpt-6-mini", revision: 0 },
      }),
  },
};

describe("a write that names what its writer last saw", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ publicOrigin: "http://localhost", secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("has an example here, for each route of the served API document", async () => {
    const document: unknown = JSON.parse((await instance.send("GET", "/api/openapi.json")).body);
    const routes = Object.entries(DocumentSchema.parse(document).paths).flatMap(([path, methods]) =>
      Object.entries(methods)
        .filter(
          ([method, { parameters = [], requestBody }]) =>
            method !== "get" &&
            [...parameters.map(({ name }) => name), ...namesIn(document, requestBody)].some(
              (name) => HELD_BY_THE_WRITER.test(name),
            ),
        )
        .map(([method]) => `${method.toUpperCase()} ${path}`),
    );

    assert.deepEqual(
      routes.toSorted(),
      Object.keys(WRITES).toSorted(),
      "give the route an example in WRITES, and say why when a repeat of it is refused",
    );
  });

  it.for(Object.entries(WRITES))(
    "answers the repeat of %s as its writer needs after a lost answer",
    async ([route, retried]) => {
      const [method = ""] = route.split(" ");
      const { path, body, headers } = await retried.request(instance);
      const apart = "pendingAttemptsIn" in retried ? retried.pendingAttemptsIn : undefined;
      const first = await instance.send(method, path, body, headers);
      const left = storedRows(instance, apart);
      const repeat = await instance.send(method, path, body, headers);

      assert.ok(first.status < 300, `${String(first.status)} ${first.body}`);
      assert.deepEqual(storedRows(instance, apart), left, "the repeat writes nothing more");

      if ("refused" in retried) {
        assert.equal(repeat.status, 409, repeat.body);
      } else {
        assert.ok(repeat.status < 300, `${String(repeat.status)} ${repeat.body}`);
        retried.answered(repeat, first);
      }
    },
  );
});
