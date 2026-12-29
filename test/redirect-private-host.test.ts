import assert from "node:assert/strict";

import { it, vi } from "vitest";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { outsideServer } from "./outside-server.ts";
import { container } from "./reading-fixtures.ts";

const PAGE = "https://public.test/guide";

const SHORT = "https://t.co/guide";

const PRIVATE = "http://127.0.0.1/admin";

const redirects = (location: string) => new Response(null, { status: 302, headers: { location } });

const refreshes = (location: string) =>
  new Response(`<meta http-equiv="refresh" content="0; url=${location}">`, {
    headers: { "content-type": "text/html" },
  });

it.for([
  { link: PAGE, by: "a redirect", answer: redirects },
  { link: SHORT, by: "a redirect", answer: redirects },
  { link: SHORT, by: "a refresh", answer: refreshes },
])("never asks a private address to which $link leads by $by", async ({ link, answer }, t) => {
  const outside = await outsideServer((url) =>
    url === link ? answer(PRIVATE) : new Response("The words of a private page."),
  );

  t.onTestFinished(() => outside.stop());

  const { instance } = await container(t);

  vi.spyOn(instance.core.network, "get").mockImplementation(outside.network.get);

  const { item } = await instance.read("POST", "/api/items", SavedItemResponseSchema, {
    url: link,
  });
  const settled = await instance.settledItem(item.id);

  assert.deepEqual(
    outside.asked.map(({ url }) => url),
    [link],
  );
  assert.equal(settled.fetch, "refused");
  assert.equal((await instance.detail(item.id)).postText, null);
});
