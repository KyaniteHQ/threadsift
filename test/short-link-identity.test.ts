import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { z } from "zod";

import { needsResolving } from "../src/core/contract/links.ts";
import type { SaveItemInput } from "../src/core/contract/save-wire.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { REDDIT_THREAD } from "./library-fixtures.ts";
import { outsideServer } from "./outside-server.ts";

const SENT_WITH: Readonly<Record<Exclude<keyof SaveItemInput, "url">, Json>> = {
  content: { content: JSON.stringify(REDDIT_THREAD) },
  digest: {
    digest: {
      title: "Copying a database",
      topic: "Databases",
      tags: ["backups"],
      summary: "Use the online backup.",
      keyPoints: ["A plain copy can tear"],
      keptComments: [],
    },
  },
  fill: { fill: true, content: JSON.stringify(REDDIT_THREAD) },
  page: {
    page: {
      title: "A page",
      markdown: "A page of text that somebody read in an open tab.\n\n".repeat(20),
    },
  },
};

const WAYS: Readonly<Record<string, (url: string) => readonly [path: string, body: Json]>> = {
  "on its own": (url) => ["/api/items", { url }],
  "in a batch": (url) => ["/api/items/batch", { links: [{ url }] }],
  ...Object.fromEntries(
    Object.entries(SENT_WITH).map(([field, sent]) => [
      `with ${field}`,
      (url: string) => ["/api/items", { url, ...z.record(z.string(), z.json()).parse(sent) }],
    ]),
  ),
};

const GUIDE = "https://example.com/a-guide";

const PAGE_BODY = "<!doctype html><title>A guide</title><p>One page.</p>";

const LEADS_TO: Readonly<Record<string, string>> = {
  "https://bit.ly/3AbCdE": GUIDE,
  "https://t.co/Xy12Z": "https://x.com/ada/status/1234567890123456789",
  "https://www.tinyurl.com/q1thread": "https://www.reddit.com/r/science/comments/q1/a_thread/",
  "https://www.reddit.com/r/science/s/AbCdEfGhIj":
    "https://www.reddit.com/r/science/comments/q2/another_thread/",
};

const SavedSchema = z.object({ address: z.string() });

describe("a short link", () => {
  let site: Awaited<ReturnType<typeof outsideServer>>;

  beforeAll(async () => {
    site = await outsideServer((url) => {
      const location = LEADS_TO[url];

      if (url === GUIDE) {
        return new Response(PAGE_BODY, { headers: { "content-type": "text/html" } });
      }

      return typeof location === "string"
        ? new Response(null, { status: 301, headers: { location } })
        : new Response("gone", { status: 404 });
    });
  });

  afterAll(() => site.stop());

  it.each(Object.entries(WAYS))(
    "that leads somewhere is never the address of an Item when it is sent %s",
    async (_, sentAs) => {
      const instance = await Instance.start();
      const faults: Array<string> = [];

      try {
        await instance.setUp();
        vi.spyOn(instance.core.network, "get").mockImplementation(site.network.get);

        for (const [shortLink, target] of Object.entries(LEADS_TO)) {
          assert.ok(needsResolving(shortLink), shortLink);

          const { status } = await instance.send("POST", ...sentAs(shortLink));

          if (status >= 500) faults.push(`${shortLink} answers ${String(status)}`);

          assert.ok((await instance.send("POST", "/api/items", { url: target })).status < 300);
        }

        const saved = instance.database
          .rows(SavedSchema, "select normalized_url as address from items")
          .map(({ address }) => address);

        faults.push(
          ...saved
            .filter((address) => needsResolving(address))
            .map((address) => `an Item has the address ${address}`),
        );
        assert.equal(saved.length, Object.keys(LEADS_TO).length + faults.length);
      } finally {
        await instance.close();
      }

      assert.deepEqual(faults, []);
    },
  );
});
