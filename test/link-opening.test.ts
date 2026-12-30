import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { openedLinks } from "../src/features/paste/core/open-link.ts";
import { redditAddressOf } from "./reddit-fixtures.ts";
import { answers, instanceBefore, leadsTo, page, save, waitingLinks } from "./waiting-fixtures.ts";

const LINK = "https://site.test/page";

const X_POST = "https://x.com/someone/status/3700000001";

const REDDIT_POST = redditAddressOf("open1");

const X_EMBED = "https://publish.x.com/oembed";

const REDDIT_EMBED = "https://www.reddit.com/oembed";

const every = (status: number) => () => answers(status);

const embedOnly = (embed: string, status: number) => (url: string) =>
  url.startsWith(embed) ? answers(status) : page();

describe("a link that is pasted is opened before it becomes an Item", () => {
  it.for([
    ...[200, 401, 403, 408, 429, 451, 500, 503].map((status) => ({
      link: LINK,
      when: `answers ${String(status)}`,
      site: every(status),
    })),
    { link: X_POST, when: "has an embed service that is down", site: embedOnly(X_EMBED, 500) },
    { link: REDDIT_POST, when: "has a refusing embed service", site: embedOnly(REDDIT_EMBED, 403) },
  ])("$link that $when is saved", async ({ link, site }, t) => {
    const { instance } = await instanceBefore(t, site);
    const { status, body } = await save(instance, link);

    assert.equal(status, 201, body);
    assert.deepEqual(await waitingLinks(instance), []);
  });

  it.for([
    { link: LINK, when: "answers 404", site: every(404), state: "not-found" },
    { link: LINK, when: "answers 410", site: every(410), state: "not-found" },
    { link: "https://nowhere.invalid/", when: "names no host", site: page, state: "no-host" },
    { link: X_POST, when: "X lost", site: embedOnly(X_EMBED, 404), state: "not-found" },
    {
      link: REDDIT_POST,
      when: "Reddit lost",
      site: embedOnly(REDDIT_EMBED, 404),
      state: "not-found",
    },
  ])("$link that $when is gone, and is not tried again", async ({ link, site, state }, t) => {
    const { instance } = await instanceBefore(t, site);
    const { status, body } = await save(instance, link);

    assert.equal(status, 400);
    assert.partialDeepStrictEqual(JSON.parse(body), { code: "gone" });
    assert.equal(await instance.itemTotal(), 0);
    assert.partialDeepStrictEqual(await waitingLinks(instance), [
      { url: link, state, nextTryAt: null },
    ]);
  });

  it.for([
    ...[502, 504, 520, 522, 526, 530].map((status) => ({
      when: `answers ${String(status)}`,
      site: every(status),
    })),
    { when: "redirects without end", site: (url: string) => leadsTo(`${url}a`) },
  ])("a link that $when waits, and is tried again after 5 minutes", async ({ site }, t) => {
    const { instance } = await instanceBefore(t, site);
    const { status, body } = await save(instance, LINK);

    assert.equal(status, 202);
    assert.partialDeepStrictEqual(JSON.parse(body), { code: "waiting" });
    assert.equal(await instance.itemTotal(), 0);

    const [link] = await waitingLinks(instance);

    assert.equal(link?.state, "unreached");
    assert.equal((link.nextTryAt ?? 0) - (link.lastTriedAt ?? 0), 5 * MINUTE_MS);
  });

  it("a call opens links until its requests are spent, and leaves the others unopened", async (t) => {
    const { instance, asked } = await instanceBefore(t, (url) =>
      url.endsWith("/end") ? page() : leadsTo(`${url}/end`),
    );
    const links = Array.from({ length: 100 }, (_, at) => `https://site.test/${String(at)}`);
    const openingOf = await openedLinks(instance.core, links, 45);
    const openings = links.map((link) => openingOf(link));
    const opened = openings.filter(({ kind }) => kind === "exists").length;
    const unopened = openings.filter(
      (opening) => opening.kind === "unsaved" && opening.state === "unopened",
    ).length;

    assert.equal(asked().length, 45);
    assert.ok(opened >= 20, `${String(opened)} opened`);
    assert.equal(opened + unopened, links.length);
  });
});
