import assert from "node:assert/strict";

import { it, onTestFinished, vi } from "vitest";
import { z } from "zod";

import type { Kind } from "../src/core/contract/item-contract.ts";
import { needsResolving, parseLink } from "../src/core/contract/links.ts";
import type { SaveItemInput } from "../src/core/contract/save-wire.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { REDDIT_THREAD } from "./library-fixtures.ts";
import { outsideServer } from "./outside-server.ts";

const PAGE = "https://example.com/guide?page=2";

const REPOSITORY = "https://github.com/owner/mirror";

const WRITTEN: Readonly<Record<Kind, ReadonlyArray<string>>> = {
  "reddit-post": [
    "https://www.reddit.com/r/homelab/comments/1abc2d/a_quiet_rack/",
    "https://old.reddit.com/r/homelab/comments/1abc2d",
    "https://reddit.com/user/ada/comments/1ABC2D/a_quiet_rack/",
    "https://www.reddit.com/comments/1abc2d/",
  ],
  "reddit-comment": [
    "https://www.reddit.com/r/homelab/comments/1abc2d/a_quiet_rack/kx7z9/",
    "https://new.reddit.com/r/homelab/comments/1abc2d/another_slug/KX7Z9?context=3",
  ],
  "x-post": [
    "https://x.com/ada/status/1234567890123456789",
    "https://twitter.com/Ada/status/1234567890123456789/photo/1",
    "https://x.com/i/web/status/01234567890123456789",
    "https://mobile.twitter.com/someone/status/1234567890123456789",
  ],
  "github-repo": [
    REPOSITORY,
    REPOSITORY + "/",
    REPOSITORY + ".git",
    "https://github.com/Owner/Mirror.GIT",
    REPOSITORY + "?tab=readme-ov-file",
  ],
  article: [],
  link: [PAGE, PAGE + "&UTM_SOURCE=letter&FBCLID=1"],
};

const HOST_FORMS: ReadonlyArray<(host: string) => string> = [
  (host) => host,
  (host) => host.toUpperCase(),
  (host) => host + ".",
  (host) => (host.split(".").length === 2 ? "www." + host : host),
  (host) => (host.startsWith("www.") ? "www." + host : host),
];

const ADDRESS_FORMS: ReadonlyArray<(address: string) => string> = [
  (address) => address,
  (address) => address + "#part",
  (address) => address.replace("https://", "https://owner:secret@"),
  (address) => address + (address.includes("?") ? "&" : "?") + "utm_source=letter",
];

function spellingsOf(address: string): ReadonlyArray<string> {
  const { hostname } = new URL(address);

  return HOST_FORMS.flatMap((hostForm) =>
    ADDRESS_FORMS.map((form) => form(address.replace(hostname, hostForm(hostname)))),
  );
}

const OPEN_ENDED = [
  "https://www.www.example.com/a",
  REPOSITORY + ".git.git",
  "https://x.com../ada",
];

it("gives every way to write the address of one thing one saved address, for every kind of link", () => {
  const faults: Array<string> = [];

  for (const [kind, addresses] of Object.entries(WRITTEN)) {
    const saved = addresses.slice(0, 1).map((address) => parseLink(address))[0];

    if (saved === undefined) continue;
    if (saved.kind !== kind) faults.push(addresses[0] + " is a " + saved.kind + ", not a " + kind);

    for (const written of addresses.flatMap((address) => spellingsOf(address))) {
      const { normalizedUrl } = parseLink(written);

      if (normalizedUrl !== saved.normalizedUrl) {
        faults.push(written + " is saved as " + normalizedUrl + ", not as " + saved.normalizedUrl);
      }
    }
  }

  assert.deepEqual(faults, []);
});

it("reads a saved address as itself, however often it is read", () => {
  const written = [
    ...Object.values(WRITTEN)
      .flat()
      .flatMap((address) => spellingsOf(address)),
    ...OPEN_ENDED.filter((address) => URL.canParse(address)),
  ];
  const faults = written.flatMap((address) => {
    const { normalizedUrl } = parseLink(address);
    const again = parseLink(normalizedUrl).normalizedUrl;

    return again === normalizedUrl
      ? []
      : [address + " is saved as " + normalizedUrl + ", which reads as " + again];
  });

  assert.deepEqual(faults, []);
});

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

it("saves no Item under a short link that leads somewhere, however it is sent", async () => {
  const site = await outsideServer((url) => {
    const location = LEADS_TO[url];

    if (url === GUIDE) {
      return new Response(PAGE_BODY, { headers: { "content-type": "text/html" } });
    }

    return typeof location === "string"
      ? new Response(null, { status: 301, headers: { location } })
      : new Response("gone", { status: 404 });
  });

  onTestFinished(() => site.stop());

  const instance = await Instance.start();

  onTestFinished(() => instance.close());
  await instance.setUp();
  vi.spyOn(instance.core.network, "get").mockImplementation(site.network.get);

  const faults: Array<string> = [];

  for (const [way, sentAs] of Object.entries(WAYS)) {
    instance.database.exec("delete from items");
    instance.database.exec("delete from item_aliases");

    for (const [shortLink, target] of Object.entries(LEADS_TO)) {
      assert.ok(needsResolving(shortLink), shortLink);

      const { status } = await instance.send("POST", ...sentAs(shortLink));

      if (status >= 500) faults.push(`${shortLink} ${way} answers ${String(status)}`);

      assert.ok((await instance.send("POST", "/api/items", { url: target })).status < 300);
    }

    const saved = instance.database.rows(
      SavedSchema,
      "select normalized_url as address from items",
    );
    const short = saved.flatMap(({ address }) =>
      needsResolving(address) ? [`an Item sent ${way} has the address ${address}`] : [],
    );

    assert.equal(saved.length, Object.keys(LEADS_TO).length + short.length);
    faults.push(...short);
  }

  assert.deepEqual(faults, []);
});
