import assert from "node:assert/strict";

import { it } from "vitest";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { SaveRefusalSchema } from "../src/core/contract/save-wire.ts";
import { instanceBefore, leadsTo, page, save } from "./waiting-fixtures.ts";

const PAGE = "https://public.test/guide";

const SHORT = "https://t.co/guide";

const HOSTS = ["public.test", "t.co"];

const PRIVATE = "http://127.0.0.1/admin";

const refreshes = (location: string) =>
  new Response(`<meta http-equiv="refresh" content="0; url=${location}">`, {
    headers: { "content-type": "text/html" },
  });

it.for([
  { link: PAGE, by: "a redirect", answer: leadsTo },
  { link: SHORT, by: "a redirect", answer: leadsTo },
  { link: SHORT, by: "a refresh", answer: refreshes },
])(
  "saves nothing and never asks a private address to which $link leads by $by",
  async ({ link, answer }, t) => {
    const { instance, asked } = await instanceBefore(t, HOSTS, (url) =>
      url === link ? answer(PRIVATE) : page(),
    );
    const { status, body } = await save(instance, link);

    assert.equal(status, 400);
    assert.equal(SaveRefusalSchema.parse(JSON.parse(body)).code, "refused-host");
    assert.equal(await instance.itemTotal(), 0);
    assert.equal(instance.database.rowCount("waiting_links"), 0);
    assert.deepEqual(asked(), [link]);
  },
);

it("never asks a private address to which a saved link leads later", async (t) => {
  let opened = false;
  const { instance, asked } = await instanceBefore(t, HOSTS, (url) => {
    if (opened && url === PAGE) return leadsTo(PRIVATE);

    opened = true;

    return page();
  });
  const { item } = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, {
    url: PAGE,
  });
  const settled = await instance.settledItem(item.id);

  assert.deepEqual(new Set(asked()), new Set([PAGE]));
  assert.equal(settled.fetch, "refused");
  assert.equal((await instance.detail(item.id)).postText, null);
});
