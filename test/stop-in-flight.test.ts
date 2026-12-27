import assert from "node:assert/strict";

import { it, vi } from "vitest";

import { Instance } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { outsideServer } from "./outside-server.ts";

const PARAGRAPH = "<p>What the site itself says about <b>its own</b> <a href='/a'>subject</a>.</p>";

const ARTICLE = `<!doctype html><title>The article</title><article>${PARAGRAPH.repeat(3000)}</article>`;

it("lets the page that a job reads be read before the server stops", async (t) => {
  const site = await outsideServer(
    () => new Response(ARTICLE, { headers: { "content-type": "text/html" } }),
  );

  t.onTestFinished(() => site.stop());

  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const instance = await Instance.start();

  vi.spyOn(instance.core.network, "get").mockImplementation(site.network.get);

  const reading = vi.spyOn(instance.core.pages, "article");

  await instance.setUp();
  await instance.send("POST", "/api/items", { url: "https://example.com/long" });
  await until(
    "the page is being read",
    () => reading.mock.calls.length,
    (reads) => reads > 0,
  );
  await instance.close();
  assert.deepEqual(logged.mock.calls.map(String), []);
});
