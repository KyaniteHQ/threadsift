import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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

const CONTRACT = join(import.meta.dirname, "../src/core/contract");

const LITERAL = /"([^"\n]{1,40})"|\/((?:\\.|\[(?:\\.|[^\]])*\]|[^/\\\n])+)\/[a-z]*/gu;

const IMPORTED = /from "\.\/([^"]+)"/gu;

const PATTERN_SYNTAX = /\[(?:\\.|[^\]])*\]|\\[a-z]|\(\?[<=!:]+|\{\d*,?\d*\}/gu;

const WORD = /[\w./-]*[A-Za-z][\w./-]*/gu;

const HOST = /^[\w-]+(?:\.[\w-]+)+$/u;

const PATHS = ["", "/aB", "/Ab/Cd", "/a/status/1", "/r/a/comments/b1/c/d", "/a?q=1"];

function wordsOfTheParser(): ReadonlyArray<string> {
  const parser = readFileSync(join(CONTRACT, "links.ts"), "utf8");
  const read = [
    parser,
    ...Array.from(parser.matchAll(IMPORTED), ([, module = ""]) =>
      readFileSync(join(CONTRACT, module), "utf8"),
    ),
  ]
    .join("\n")
    .replaceAll(/^(?:import|export)[^;]*? from "[^"]+";$/gmu, "");

  return [
    ...new Set(
      Array.from(read.matchAll(LITERAL), ([, quoted, pattern = ""]) =>
        (quoted ?? pattern.replaceAll(PATTERN_SYNTAX, " ").replaceAll("\\", "")).match(WORD),
      ).flatMap((found) => found ?? []),
    ),
  ];
}

const READ = wordsOfTheParser();

const READ_HOSTS = READ.flatMap((word) => {
  const host = word.startsWith(".") ? `a${word}` : word;

  return HOST.test(host) && !host.endsWith(".ts") ? [host] : [];
});

const HOSTS = [...new Set([...READ_HOSTS, "example.com"])];

const SEGMENTS = [
  ...new Set(READ.map((word) => word.replaceAll(/^\/+|\/+$/gu, "")).filter((word) => word !== "")),
];

function savedAs(written: string): string | null {
  return URL.canParse(written) ? parseLink(written).normalizedUrl : null;
}

it("saves every standard way to write a host under one address", () => {
  assert.ok(SEGMENTS.length >= 20 && HOSTS.length >= 8, "the parser's words are read");

  for (const host of HOSTS) {
    assert.notEqual(savedAs(`https://${host}/aB`), null, host);
  }

  const paths = [
    ...PATHS,
    ...SEGMENTS.flatMap((word) => [`/${word}`, `/${word}/aB`, `/Ab/${word}`]),
  ];
  const differing = HOSTS.flatMap((host) =>
    paths.flatMap((path) => {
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
        : new Response("gone", { status: 404 }),
    );

    onTestFinished(() => site.stop());

    const instance = await Instance.start();

    onTestFinished(() => instance.close());
    await instance.setUp();
    vi.spyOn(instance.core.network, "get").mockImplementation(site.network.get);

    const page = { title: "A page", markdown: "Text that somebody read in a tab.\n\n".repeat(20) };
    const paged = await instance.send("POST", "/api/items", { url: shortLink, page });

    assert.equal(paged.status, 400);
    assert.ok((await instance.send("POST", "/api/items", { url: shortLink })).status < 300);
    assert.deepEqual(
      instance.database.rows(
        z.object({ address: z.string() }),
        "select normalized_url as address from items",
      ),
      [{ address: REDDIT_POST }],
    );
  },
);

it("saves a YouTube video once when dropping the timestamp reveals its id", async () => {
  const instance = await Instance.start();
  onTestFinished(() => instance.close());
  await instance.setUp();
  const page = { title: "Video", markdown: "Text that somebody read in a tab.\n\n".repeat(20) };
  for (const url of [VIDEO, "https://m.youtube.com/watch?t=1&?v=dQw4w9WgXcQ"]) {
    const response = await instance.send("POST", "/api/items", { url, page });
    assert.ok(response.status < 300);
  }
  assert.deepEqual(
    instance.database.rows(
      z.object({ address: z.string() }),
      "select normalized_url as address from items",
    ),
    [{ address: VIDEO }],
  );
});
