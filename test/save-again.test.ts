import assert from "node:assert/strict";

import { afterAll, beforeAll, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { HighlightResponseSchema } from "../src/core/contract/highlight-contract.ts";
import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { projectText } from "../src/core/contract/text-projection.ts";
import { bytesOfKey, itemTextAt, postTextKey } from "./file-store-fixtures.ts";
import { selectorIn } from "./highlight-selector.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { outsideServer } from "./outside-server.ts";
import { textHolding } from "./passage-fixtures.ts";
import { opens } from "./reading-fixtures.ts";
import { refreshed } from "./refresh-fixtures.ts";
import { seedPair } from "./related-fixtures.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { reply, thread } from "./x-thread-fixtures.ts";

const RowSchema = z.record(z.string(), z.unknown());

const NameSchema = z.object({ name: z.string() });

const TABLES_OF_ITEMS =
  "select name from sqlite_schema where type = 'table' and exists (select 1 from pragma_table_info(sqlite_schema.name) as held where held.name = 'item_id') order by name";

const RECORDS_OF_A_FETCH = new Set([
  "item_revisions.revision",
  "digests.created_at",
  "digests.id",
  "items.fetch_result",
  "items.fetched_at",
  "items.post_text",
  "items.post_text_key",
  "jobs",
  "media.file_key",
  "media.id",
  "search_parts.id",
]);

const NUMBER_OF_A_PICTURE = /\bimg\W\d+/gu;

const SHOWN = 60;

const PICTURES_OF_ITEM =
  "select file_key as key from media where item_id = ? and file_key is not null order by position";

const KeySchema = z.object({ key: z.string() });

const OPEN_JOBS = "item_id = ? and state in ('queued', 'running')";

const PASSAGE = "the passage that was kept";

const ACROSS_A_PICTURE = /A line [^\n]* with a picture/u;

const TWICE = [textHolding(PASSAGE), textHolding(PASSAGE)].join("\n\n");

const TOO_MANY_BYTES = 6 * 1024 * 1024;

const PICTURE = Uint8Array.fromBase64(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
);

const ARTICLE = `${TWICE}

${"What the page says about its own subject. ".repeat(20)}`;

const SHORT_LINK = "https://www.reddit.com/r/science/s/AbCdEfGhIj";

const digest = {
  title: "The title of the Digest",
  topic: "Reading",
  tags: ["AI", "ai", "Papers"],
  keyPoints: ["One point"],
  keptComments: [],
};

const sentThread = (id: string, word = "lattice") => ({
  url: xAddressOf(id),
  content: JSON.stringify(
    thread(
      [
        reply(BigInt(id) + 1n, id, {
          text: `A quasar decoder remark that explains the ${word} trick.`,
        }),
      ],
      { id, text: TWICE },
    ),
  ),
});

const answered = (url: string): Response => {
  if (url.endsWith(".png")) {
    return new Response(PICTURE, { headers: { "content-type": "image/png" } });
  }

  const filler = "<p>What the site itself says about its own subject.</p>".repeat(20);

  return new Response(
    `<!doctype html><title>The article</title><article><p>${textHolding(PASSAGE)}</p><p>A line <img src="https://example.com/p.png" alt=""> with a picture.</p>${filler}<p>${textHolding(PASSAGE)}</p></article>`,
    { headers: { "content-type": "text/html" } },
  );
};

interface Save {
  readonly first: ReadonlyArray<Json>;
  readonly again: Json;
  readonly inFile?: boolean;
  readonly waits?: boolean;
}

const SAVES: Readonly<Record<string, Save>> = {
  "a page that was sent": {
    first: [
      { url: "https://example.com/sent", page: { title: "Sent", markdown: ARTICLE }, digest },
    ],
    again: { url: "https://example.com/sent", page: { title: "Sent", markdown: ARTICLE }, digest },
  },
  "a thread": {
    first: [{ ...sentThread("1000000000000001000"), digest }],
    again: { ...sentThread("1000000000000001000"), digest: { ...digest, tags: ["ai", "papers"] } },
  },
  "a thread whose text is in a file": {
    first: [{ ...sentThread("1000000000000001100"), digest }],
    again: { ...sentThread("1000000000000001100"), digest },
    inFile: true,
  },
  "a thread that is newer than its Digest": {
    first: [
      { ...sentThread("1000000000000001200", "older"), digest },
      sentThread("1000000000000001200"),
    ],
    again: sentThread("1000000000000001200"),
  },
  "a short link that died": {
    first: [{ url: SHORT_LINK, digest }],
    again: { url: SHORT_LINK },
    waits: true,
  },
};

function changesOf(before: ReadonlyMap<string, string>, after: ReadonlyMap<string, string>) {
  return [...new Set([...before.keys(), ...after.keys()])].flatMap((cell) => {
    const [held, holds] = [before, after].map((cells) => cells.get(cell) ?? "nothing");

    return held === holds
      ? []
      : [`${cell}: ${String(held).slice(0, SHOWN)} before, ${String(holds).slice(0, SHOWN)} after`];
  });
}

interface Answered {
  readonly answers: (url: string) => Response;
  readonly fetch: "ok" | "status" | "too-large" | "wall";
}

const ANSWERS: Readonly<Record<string, Answered>> = {
  "a sign-in page": {
    answers: () =>
      new Response("<!doctype html><title>Sign in</title><p>Sign in to go on.</p>", {
        headers: { "content-type": "text/html" },
      }),
    fetch: "wall",
  },
  "a page that is too long": {
    answers: () =>
      new Response(
        `<!doctype html><title>The article</title><p>${"x".repeat(TOO_MANY_BYTES)}</p>`,
        { headers: { "content-type": "text/html" } },
      ),
    fetch: "too-large",
  },
  "a refusal": { answers: () => new Response("no", { status: 403 }), fetch: "status" },
  "that nothing is there": {
    answers: () => new Response("gone", { status: 404 }),
    fetch: "status",
  },
  "the same page": { answers: answered, fetch: "ok" },
};

describe("a save of what an Item already holds", () => {
  let instance: Instance;
  let neighbour: number;
  let site: Awaited<ReturnType<typeof outsideServer>>;
  let shortLinkLives = true;
  let answer: ((url: string) => Response) | null = null;

  const saved = async (request: Json) => {
    const { item } = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, request);

    await until(
      "no job of the Item is open",
      () => instance.database.rowCount("jobs", OPEN_JOBS, item.id),
      (open) => open === 0,
    );

    return item.id;
  };

  beforeAll(async () => {
    site = await outsideServer((url) => {
      if (url.startsWith("https://example.com/")) return (answer ?? answered)(url);
      if (url === SHORT_LINK && shortLinkLives) {
        return new Response(null, {
          status: 301,
          headers: { location: "https://www.reddit.com/r/science/comments/q4/a/" },
        });
      }

      return new URL(url).pathname === "/oembed"
        ? new Response(null, { status: 403 })
        : new Response("gone", { status: 404 });
    });
    instance = await Instance.start();
    await instance.setUp();
    neighbour = await saved({
      url: "https://example.com/neighbour",
      page: { title: "The neighbour", markdown: TWICE },
      digest,
    });
  });

  beforeEach(() => {
    vi.spyOn(instance.core.network, "get").mockImplementation(site.network.get);
  });

  afterAll(async () => {
    await instance.close();
    await site.stop();
  });

  const rowsOf = (id: number, table: string, column: string) =>
    instance.database
      .rows(RowSchema, `select * from ${table} where ${column} = ?`, id)
      .map((row) =>
        Object.entries(row).filter(([name]) => !RECORDS_OF_A_FETCH.has(`${table}.${name}`)),
      )
      .toSorted((one, other) => (JSON.stringify(one) < JSON.stringify(other) ? -1 : 1));

  const heldOf = async (id: number) => {
    const { postText, status, fetch } = await instance.detail(id);
    const cells = new Map<string, string>([
      ["the shown text", projectText(postText ?? "")],
      ["the status", status],
      ["the fetch", fetch ?? "none"],
    ]);
    const named = instance.database.rows(NameSchema, TABLES_OF_ITEMS);

    for (const table of ["items", ...named.map(({ name }) => name)]) {
      if (RECORDS_OF_A_FETCH.has(table)) continue;

      const rows = rowsOf(id, table, table === "items" ? "id" : "item_id");

      cells.set(`${table}, rows`, String(rows.length));

      for (const [at, row] of rows.entries()) {
        for (const [name, cell] of row) {
          cells.set(
            `${table}.${name} of row ${String(at + 1)}`,
            String(cell).replaceAll(NUMBER_OF_A_PICTURE, "img"),
          );
        }
      }
    }

    const pictures = instance.database.rows(KeySchema, PICTURES_OF_ITEM, id);

    for (const [at, { key }] of pictures.entries()) {
      const { length } = await bytesOfKey(instance, key);

      cells.set(`bytes of picture ${String(at + 1)}`, String(length));
    }

    return cells;
  };

  const used = async (id: number) => {
    const { postText, highlights } = await instance.detail(id);
    const text = projectText(postText ?? "");
    const last = text.lastIndexOf(PASSAGE);

    const across = ACROSS_A_PICTURE.exec(text)?.[0];
    const kept = [
      ...(last === -1 ? [] : [[PASSAGE, 0] as const, [PASSAGE, last] as const]),
      ...(across === undefined ? [] : [[across, 0] as const]),
    ];

    for (const [passage, from] of kept) {
      await instance.read("POST", `/api/items/${String(id)}/highlights`, HighlightResponseSchema, {
        target: { kind: "post" },
        revision: highlights.revisions.post,
        selector: selectorIn(text, passage, from),
      });
    }

    await opens(instance, id);
    instance.database.exec("delete from related_items where item_id = ?", id);
    seedPair(instance, id, neighbour, 0, "Both are about reading.");
  };

  it.each(Object.entries(SAVES))("changes nothing of %s", async (_name, save) => {
    shortLinkLives = true;

    const ids: Array<number> = [];

    for (const request of save.first) ids.push(await saved(request));

    const id = ids.at(-1) ?? 0;

    if (save.inFile === true) {
      const { postText } = await instance.detail(id);

      await instance.core.files.put(postTextKey(id), new TextEncoder().encode(postText ?? ""));
      itemTextAt(instance, id, postTextKey(id));
    }

    await used(id);

    const before = await heldOf(id);

    assert.equal(before.get("supplied_digests, rows"), save.waits === true ? "1" : "0");
    shortLinkLives = false;

    assert.equal(await saved(save.again), id);
    assert.deepEqual(changesOf(before, await heldOf(id)), []);
  });

  it.each(Object.entries(ANSWERS))(
    "keeps an article when the site answers %s",
    async (name, { answers, fetch }) => {
      const url = `https://example.com/${encodeURIComponent(name)}`;

      answer = null;

      const id = await saved({ url, digest });

      await used(id);

      const before = await heldOf(id);

      assert.equal(before.get("bytes of picture 1"), String(PICTURE.length));
      assert.equal(before.get("highlights, rows"), "3");
      before.set("the fetch", fetch);

      const asked = site.asked.length;

      answer = answers;
      await refreshed(instance, id, url);
      answer = null;
      assert.ok(site.asked.length > asked, "the site is asked again");
      assert.deepEqual(changesOf(before, await heldOf(id)), []);
    },
  );

  it("keeps the picture of an article that the site no longer sends", async () => {
    const url = "https://example.com/pictured";

    answer = null;

    const id = await saved({ url, digest });

    await used(id);

    const before = await heldOf(id);

    const asked = site.asked.length;

    answer = (path) =>
      path.endsWith(".png") ? new Response("no", { status: 404 }) : answered(path);
    await refreshed(instance, id, url);
    answer = null;
    assert.ok(site.asked.length > asked, "the site is asked again");
    assert.deepEqual(changesOf(before, await heldOf(id)), []);
  });
});
