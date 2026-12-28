import assert from "node:assert/strict";

import { afterAll, beforeAll, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { HighlightResponseSchema } from "../src/core/contract/highlight-contract.ts";
import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { projectText } from "../src/core/contract/text-projection.ts";
import { SOURCE_READERS, readerOf } from "../src/features/fetch/core/source-readers.ts";
import { xReader } from "../src/features/x/core/x-source-reader.ts";
import { bytesOfKey, itemTextAt, postTextKey } from "./file-store-fixtures.ts";
import { selectorIn } from "./highlight-selector.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { REDDIT_THREAD, until } from "./library-fixtures.ts";
import { textHolding } from "./lost-highlight-fixtures.ts";
import { outsideServer } from "./outside-server.ts";
import { refreshed } from "./refresh-fixtures.ts";

const RowSchema = z.record(z.string(), z.unknown());

const NameSchema = z.object({ name: z.string() });

const ListingsSchema = z.array(
  z.object({
    data: z.object({ children: z.array(z.object({ kind: z.string(), data: RowSchema })) }),
  }),
);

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
  "log_entries",
  "media.file_key",
  "media.id",
  "search_parts.id",
]);

const OF_THE_ITEM =
  /^(?:items\.(?:id|normalized_url|original_url|saved_at)|\w+\.(?:item_id|generation)) /u;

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

const SHORT_LINK = "https://www.reddit.com/r/science/s/AbCdEfGhIj";

const digest = {
  title: "The title of the Digest",
  topic: "Reading",
  tags: ["AI", "ai", "Papers"],
  summary: "A short summary.",
  keyPoints: ["One point"],
  keptComments: [],
};

const THREADS = "https://www.reddit.com/r/science/comments/";

const threadUrl = (id: string) => `${THREADS}${id}/a/`;

const threadOf = (id: string, selftext: string): string =>
  JSON.stringify(REDDIT_THREAD)
    .replaceAll("q1", id)
    .replaceAll(JSON.stringify("Nothing to see."), JSON.stringify(selftext));

const REFRESHED: Readonly<Record<string, string>> = {
  "an article with a picture": "https://example.com/refreshed",
  "a Reddit post": threadUrl("q7"),
  "a repository": "https://github.com/owner/mirror",
};

function archived(url: string): Response {
  const [posts, comments] = ListingsSchema.parse(JSON.parse(threadOf("q7", TWICE))).map(
    ({ data }) => data.children,
  );

  return Response.json({
    data: url.includes("/api/posts/ids") ? posts?.map(({ data }) => data) : comments,
  });
}

function repository(url: string): Response {
  return url.endsWith("/readme")
    ? Response.json({ name: "README.md", encoding: "base64", content: btoa(TWICE) })
    : Response.json({
        name: "mirror",
        owner: { login: "owner" },
        full_name: "owner/mirror",
        description: "Copies a library",
        stargazers_count: 12,
        language: "TypeScript",
        license: null,
        topics: ["markdown"],
        pushed_at: "2026-03-04T10:00:00Z",
      });
}

const answered = (url: string): Response => {
  if (url.startsWith("https://arctic-shift.photon-reddit.com/")) return archived(url);
  if (url.startsWith("https://api.github.com/repos/")) return repository(url);
  if (url.startsWith("https://www.reddit.com/")) return new Response("gone", { status: 404 });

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
}

const SAVES: Readonly<Record<string, Save>> = {
  "a page that was sent": {
    first: [{ url: "https://example.com/sent", page: { title: "Sent", markdown: TWICE }, digest }],
    again: { url: "https://example.com/sent", page: { title: "Sent", markdown: TWICE }, digest },
  },
  "a thread": {
    first: [{ url: threadUrl("q1"), content: threadOf("q1", TWICE), digest }],
    again: {
      url: threadUrl("q1"),
      content: threadOf("q1", TWICE),
      digest: { ...digest, tags: ["ai", "papers"] },
    },
  },
  "a thread whose text is in a file": {
    first: [{ url: threadUrl("q2"), content: threadOf("q2", TWICE), digest }],
    again: { url: threadUrl("q2"), content: threadOf("q2", TWICE), digest },
    inFile: true,
  },
  "a thread that is newer than its Digest": {
    first: [
      {
        url: threadUrl("q3"),
        content: threadOf("q3", TWICE).replace("lattice trick", "older trick"),
        digest,
      },
      { url: threadUrl("q3"), content: threadOf("q3", TWICE) },
    ],
    again: { url: threadUrl("q3"), content: threadOf("q3", TWICE) },
  },
  "a short link that died": {
    first: [{ url: SHORT_LINK, digest }],
    again: { url: SHORT_LINK },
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
  readonly fetch: "ok" | "status";
}

const ANSWERS: Readonly<Record<string, Answered>> = {
  "a sign-in page": {
    answers: () =>
      new Response("<!doctype html><title>Sign in</title><p>Sign in to go on.</p>", {
        headers: { "content-type": "text/html" },
      }),
    fetch: "ok",
  },
  "a page that is too long": {
    answers: () =>
      new Response(
        `<!doctype html><title>The article</title><p>${"x".repeat(TOO_MANY_BYTES)}</p>`,
        { headers: { "content-type": "text/html" } },
      ),
    fetch: "ok",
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
    const { item } = await instance.read("POST", "/api/items", SavedItemResponseSchema, request);

    await until(
      "no job of the Item is open",
      () => instance.database.rowCount("jobs", OPEN_JOBS, item.id),
      (open) => open === 0,
    );

    return item.id;
  };

  beforeAll(async () => {
    site = await outsideServer((url) => {
      if (url !== SHORT_LINK && !url.startsWith(THREADS)) return (answer ?? answered)(url);
      if (url === SHORT_LINK && shortLinkLives) {
        return new Response(null, { status: 301, headers: { location: threadUrl("q4") } });
      }

      return new Response("gone", { status: 404 });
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

    instance.database.exec(
      "update items set reading_progress = 40, read_to_end = 1 where id = ?",
      id,
    );
    instance.database.exec("delete from related_items where item_id = ?", id);
    instance.database.exec(
      "insert into related_items (item_id, related_id, position, reason) values (?, ?, 0, 'Both are about reading.')",
      id,
      neighbour,
    );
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

  it("has an address to refresh for each reader of a source", () => {
    const read = new Set(Object.values(REFRESHED).map((url) => readerOf(url)));

    assert.deepEqual(
      SOURCE_READERS.filter((reader) => !read.has(reader)),
      [xReader],
      "give the reader an address in REFRESHED; X alone is left out, whose posts only a paid read or the Bot reads again",
    );
  });

  it.each(Object.entries(REFRESHED))(
    "keeps what it holds of %s, whichever request of a refresh is refused",
    async (_name, url) => {
      vi.spyOn(instance.core.network, "request").mockImplementation(site.network.request);
      answer = null;

      const id = await saved({ url, digest });

      await used(id);

      const before = await heldOf(id);

      before.delete("the fetch");

      const first = site.asked.length;

      await refreshed(instance, id, url);

      const requests = [...new Set(site.asked.slice(first).map((asked) => asked.url))];

      assert.ok(requests.length > 0, "a refresh asks the outside");

      for (const refused of requests) {
        let refusals = 0;

        answer = (asked) => {
          if (asked !== refused) return answered(asked);

          refusals += 1;

          return new Response("no", { status: 403 });
        };
        await refreshed(instance, id, url);
        answer = null;
        assert.ok(refusals > 0, `the refresh asks for ${refused} again`);

        const after = await heldOf(id);

        after.delete("the fetch");
        assert.deepEqual(changesOf(before, after), [], `after ${refused} was refused`);
      }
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

  it("leaves nothing of the page that a thread replaced", async () => {
    const replaced = await saved({
      url: threadUrl("q5"),
      page: {
        title: "A page",
        markdown: `${"What the page says about it. ".repeat(60)}\n\n![A plan](https://example.com/p.png)`,
      },
    });

    assert.ok(instance.database.rowCount("media", "item_id = ?", replaced) > 0);
    assert.equal(
      await saved({ url: threadUrl("q5"), content: threadOf("q5", TWICE), digest }),
      replaced,
    );

    const first = await saved({ url: threadUrl("q6"), content: threadOf("q6", TWICE), digest });
    const changes = changesOf(await heldOf(first), await heldOf(replaced));

    assert.deepEqual(
      changes.filter((change) => !OF_THE_ITEM.test(change)),
      [],
    );
  });
});
