import assert from "node:assert/strict";

import { it, onTestFinished, vi } from "vitest";
import { z } from "zod";

import { parseLink } from "../src/core/contract/links.ts";
import { Instance } from "./instance.ts";
import { outsideServer } from "./outside-server.ts";

const PAGE = "https://example.com/guide?page=2";

const REPOSITORY = "https://github.com/owner/mirror";

const VIDEO = "https://youtube.com/watch?v=dQw4w9WgXcQ";

const PLAYLIST = "https://youtube.com/playlist?list=PL1";

const TRACK = "https://open.spotify.com/track/4uLU6hMC?context=album";

const REDDIT_POST = "https://reddit.com/r/all/comments/1abc2d/";

const REDDIT_COMMENT = "https://reddit.com/r/all/comments/1abc2d/_/kx7z9/";

const X_POST = "https://x.com/i/status/1234567890123456789";

const SAME_ITEM: ReadonlyArray<readonly [string, string]> = [
  [`${PAGE}#install`, PAGE],
  [`${PAGE}&UTM_SOURCE=letter&FBCLID=1`, PAGE],
  ["https://owner:secret@www.example.com/guide?page=2", PAGE],
  ["https://www.www.EXAMPLE.com./guide?page=2", PAGE],
  ["https://example.com../guide?page=2", PAGE],
  [`${REPOSITORY}.git`, REPOSITORY],
  [`${REPOSITORY}.git.git`, REPOSITORY],
  ["https://github.com./Owner/Mirror.GIT", REPOSITORY],
  [`${REPOSITORY}?tab=readme-ov-file#install`, REPOSITORY],
  ["https://youtu.be/dQw4w9WgXcQ?si=token&t=42", VIDEO],
  [`${VIDEO}&list=PL1`, VIDEO],
  ["https://m.youtube.com/watch?t=1&?v=dQw4w9WgXcQ", VIDEO],
  [`${PLAYLIST}&si=token`, PLAYLIST],
  [`${TRACK}&si=token`, TRACK],
  ["https://www.reddit.com/r/homelab/comments/1abc2d/a_quiet_rack/", REDDIT_POST],
  ["https://old.reddit.com/user/ada/comments/1ABC2D", REDDIT_POST],
  ["https://www.reddit.com/r/homelab/comments/1abc2d/a_quiet_rack/kx7z9/", REDDIT_COMMENT],
  ["https://new.reddit.com/r/homelab/comments/1abc2d/x/KX7Z9?context=3", REDDIT_COMMENT],
  ["https://twitter.com/Ada/status/1234567890123456789/photo/1", X_POST],
  ["https://mobile.twitter.com./ada/status/01234567890123456789", X_POST],
];

it("gives every way to write the address of one thing one saved address, which reads as itself", () => {
  const saved = SAME_ITEM.map(([, address]) => address);

  assert.deepEqual(
    SAME_ITEM.map(([written]) => parseLink(written).normalizedUrl),
    saved,
  );
  assert.deepEqual(
    saved.map((address) => parseLink(address).normalizedUrl),
    saved,
  );
});

const HOSTS = [
  "example.com",
  "github.com",
  "x.com",
  "twitter.com",
  "reddit.com",
  "old.reddit.com",
  "redd.it",
  "youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "youtu.be",
  "vimeo.com",
  "spotify.com",
  "open.spotify.com",
  "t.co",
  "bit.ly",
  "buff.ly",
  "tinyurl.com",
  "ow.ly",
  "lnkd.in",
  "dlvr.it",
  "is.gd",
];

const PATHS = [
  "",
  "/aB",
  "/Ab/Cd",
  "/Ab/Cd.git",
  "/settings/Ab",
  "/a?q=1",
  "/a/status/1",
  "/i/web/status/1",
  "/comments/b1",
  "/r/a/comments/b1/c/d",
  "/user/a/comments/b1",
  "/r/a/s/b1",
  "/watch?v=aB",
  "/playlist?list=aB",
];

function savedAs(written: string): string | null {
  return URL.canParse(written) ? parseLink(written).normalizedUrl : null;
}

it("saves every standard way to write a host under one address", () => {
  for (const host of HOSTS) {
    assert.notEqual(savedAs(`https://${host}/aB`), null, host);
  }

  const differing = HOSTS.flatMap((host) =>
    PATHS.flatMap((path) => {
      const plain = savedAs(`https://${host}${path}`);

      return [
        `https://${host}.${path}`,
        `https://${host.toUpperCase()}${path}`,
        `https://${host}:443${path}`,
        `https://www.${host}${path}`,
        `https://${host}${path}#Section`,
      ].filter((written) => savedAs(written) !== plain);
    }),
  );

  assert.deepEqual(differing.slice(0, 12), []);
});

it.each(["https://bit.ly/3AbCdE", "https://www.reddit.com/r/science/s/AbCdEfGhIj"])(
  "saves no Item under %s, sent alone or with a page",
  async (shortLink) => {
    const site = await outsideServer((url) =>
      url === shortLink
        ? new Response(null, { status: 301, headers: { location: REDDIT_POST } })
        : new Response("The words of a page."),
    );

    onTestFinished(() => site.stop());

    const instance = await Instance.start();

    onTestFinished(() => instance.close());
    await instance.setUp();
    vi.spyOn(instance.core.network, "get").mockImplementation(site.network.get);

    const page = { title: "A page", markdown: "Text that somebody read in a tab.\n\n".repeat(20) };
    const paged = await instance.send("POST", "/api/v1/items", { url: shortLink, page });

    assert.equal(paged.status, 400);
    assert.ok((await instance.send("POST", "/api/v1/items", { url: shortLink })).status < 300);
    assert.deepEqual(
      instance.database.rows(
        z.object({ address: z.string() }),
        "select normalized_url as address from items",
      ),
      [{ address: REDDIT_POST }],
    );
  },
);
