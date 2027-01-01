import assert from "node:assert/strict";

import { afterAll, beforeAll, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { HANDLERS } from "../src/core/compose/job-handlers.ts";
import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { GITHUB_WAIT } from "../src/core/contract/job-contract.ts";
import { projectText } from "../src/core/contract/text-projection.ts";
import { HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { applyOutcome } from "../src/core/jobs/job-finish.ts";
import { fetchedOfRepository } from "../src/features/github/core/github-fetch.ts";
import { verifyGithubToken } from "../src/features/github/core/github-token.ts";
import { openJobOfKind } from "./bot-task-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { jobRow } from "./job-fixtures.ts";
import { paste, until as untilTrue } from "./library-fixtures.ts";
import { outsideServer } from "./outside-server.ts";

const API = "https://api.github.com";
const SITE = "https://github.com";
const ELSEWHERE = "https://elsewhere.example";
const TOKEN = "github_pat_token_of_the_owner";
const BEARER = `Bearer ${TOKEN}`;
const DEADLINE_MS = 10_000;

let resetSeconds = 0;

const refused = (message: string, headers: Readonly<Record<string, string>> = {}) =>
  Response.json({ message }, { status: 403, headers });

const LARGE_README = "0123456789abcdef".repeat(36_000);

const usedUp = () => ({
  "x-ratelimit-remaining": "0",
  "x-ratelimit-reset": String(resetSeconds),
});

const README = `# Mirror\n\n${"Copies a library to Markdown files, in English and Türkçe.\n".repeat(2000)}`;

const ISSUE = "The export stops when a title holds a colon, and the log names no file. ".repeat(40);

const issuePage = (text: string) =>
  new Response(
    `<html><head><title>Export stops</title></head><body><article><h1>Export stops</h1><p>${text}</p></article></body></html>`,
    { headers: { "content-type": "text/html" } },
  );

const publicRepository = (name: string) =>
  Response.json({
    name,
    owner: { login: "owner" },
    full_name: `Owner/${name}`,
    description: "Copies a library",
    stargazers_count: 12,
    language: "TypeScript",
    license: { spdx_id: "NOASSERTION" },
    topics: ["markdown"],
    pushed_at: "2026-03-04T10:00:00Z",
  });

const readmeAnswer = (name: string, text: string, path = name) =>
  Response.json({ name, path, encoding: "base64", content: Buffer.from(text).toString("base64") });

const FILES = `${SITE}/owner/linked/blob/HEAD`;

const README_LINKS = [
  ['[the guide](guide.md "Guide")', `[the guide](${FILES}/docs%20new/guide.md "Guide")`],
  [
    "[a part](./guide.md?plain=1&a=b#part)",
    `[a part](${FILES}/docs%20new/guide.md?plain=1&a=b#part)`,
  ],
  ["[two](a.md?x=1&amp;y=2)", `[two](${FILES}/docs%20new/a.md?x=1&y=2)`],
  ["[the license](/LICENSE)", `[the license](${FILES}/LICENSE)`],
  ["[issues](../../../issues)", `[issues](${SITE}/owner/linked/issues)`],
  [
    "[![Shot](<img/a (b).png>)](../CHANGELOG.md)",
    `[![Shot](${FILES}/docs%20new/img/a%20%28b%29.png)](${FILES}/CHANGELOG.md)`,
  ],
  ["[more]: ./more_(new).md\n  'More'", `[more]: ${FILES}/docs%20new/more_%28new%29.md\n  'More'`],
  ["| a |\n|-|\n| [b](c\\|d.md) |", `| a |\n|-|\n| [b](${FILES}/docs%20new/c%7Cd.md) |`],
  [String.raw`[a mark](a?b=\\) and`, `[a mark](${FILES}/docs%20new/a?b=%5C) and`],
  ["[a name](a&amp;copy;.md)", `[a name](${FILES}/docs%20new/a&amp;copy;.md)`],
  ["[spaces](< a.md >)", `[spaces](${FILES}/docs%20new/%20a.md%20)`],
  ["Before ![][logo] after\n\n[logo]: logo.png", null],
  [`~~~\n${"[kept](kept.md)\n".repeat(2000)}~~~`, null],
  ["[a [late] b](kept.md), [c][late](kept.md)", null],
  ["[the end](end.md)", `[the end](${FILES}/docs%20new/end.md)`],
  ["[late]: https://example.com", null],
  ["[usage](#usage), [the site](https://example.com) and [mail](mailto:a@example.com)", null],
  ["[script](javascript:alert) and [host](//example.com/a) and [nothing]()", null],
  ["Not `[kept](kept.md)`, nor ![](no-words.png)", null],
  ["```\n[kept](kept.md)\n```", null],
] as const;

const LINKED_README = `\uFEFF${README_LINKS.map(([written]) => written).join("\n\n")}`;

const ANSWERS: Readonly<Record<string, () => Promise<Response> | Response>> = {
  [`${API}/repos/owner/reset-over`]: () =>
    refused("API rate limit exceeded", { ...usedUp(), "x-ratelimit-reset": "1700000000" }),
  [`${API}/repos/owner/retry-tomorrow`]: () =>
    refused("API rate limit exceeded", { "x-ratelimit-remaining": "0", "retry-after": "86400" }),
  [`${API}/repos/owner/not-markdown`]: () => publicRepository("not-markdown"),
  [`${API}/repos/owner/not-markdown/readme`]: () => readmeAnswer("README.rst", "Title\n====="),
  [`${API}/repos/owner/moved`]: () => Response.redirect(`${ELSEWHERE}/moved`, 301),
  [`${ELSEWHERE}/moved`]: () => refused("API rate limit exceeded", usedUp()),
  [`${API}/repos/owner/used-up`]: () => refused("API rate limit exceeded", usedUp()),
  [`${API}/repos/owner/too-fast`]: () => refused("You have exceeded a secondary rate limit."),
  [`${API}/repos/owner/reset-later`]: () =>
    refused("API rate limit exceeded", { ...usedUp(), "retry-after": "60" }),
  [`${API}/repos/owner/retry-later`]: () =>
    refused("API rate limit exceeded", { ...usedUp(), "retry-after": "1200" }),
  [`${API}/repos/owner/large`]: () => publicRepository("large"),
  [`${API}/repos/owner/large/readme`]: () => readmeAnswer("README.md", LARGE_README),
  [`${API}/repos/owner/forbidden`]: () => refused("Resource not accessible"),
  [`${API}/repos/owner/revoked`]: () => new Response(null, { status: 401 }),
  [`${API}/rate_limit`]: () => new Response(null, { status: 401 }),
  [`${API}/repos/owner/mirror`]: () => publicRepository("mirror"),
  [`${API}/repos/owner/mirror/readme`]: () => readmeAnswer("README.md", README),
  [`${SITE}/owner/mirror/issues/5`]: () => issuePage(ISSUE),
  [`${SITE}/owner/mirror/issues/6`]: () => issuePage(ISSUE),
  [`${SITE}/owner/mirror/issues/7`]: () => issuePage("Sign in."),
  [`${API}/repos/owner/linked`]: () => publicRepository("linked"),
  [`${API}/repos/owner/linked/readme`]: () =>
    readmeAnswer("README.md", `\uFEFF${LINKED_README}`, "docs new/README.md"),
  [`${API}/repos/owner/bare`]: () => publicRepository("bare"),
  [`${API}/repos/owner/renamed`]: () => publicRepository("mirror"),
  [`${API}/repos/owner/renamed-limited`]: () => publicRepository("mirror"),
  [`${API}/repos/owner/renamed-limited/readme`]: () => refused("API rate limit exceeded", usedUp()),
  [`${API}/repos/owner/private/readme`]: () => readmeAnswer("README.md", "Not for the library"),
  [`${API}/repos/owner/private`]: () =>
    Response.json({
      name: "private",
      owner: { login: "owner" },
      full_name: "owner/private",
      description: "Not for the library",
      stargazers_count: 0,
      language: null,
      license: null,
      pushed_at: null,
      private: true,
    }),
};

describe("answers of GitHub decide where the token goes, how long to wait and what is stored", () => {
  let instance: Instance;
  let github: Awaited<ReturnType<typeof outsideServer>>;

  beforeAll(async () => {
    resetSeconds = Math.floor(Date.now() / 1000) + 600;
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    github = await outsideServer((url) => ANSWERS[url]?.() ?? new Response(null, { status: 404 }));
    assert.equal(
      (await instance.send("PUT", "/api/settings/github", { token: TOKEN })).status,
      200,
    );
  });

  beforeEach(() => {
    github.asked.length = 0;
    instance.database.exec("delete from github_cooldown");
  });

  afterAll(async () => {
    await github.stop();
    await instance.close();
  });

  const ports = () => ({ ...instance.core, network: github.network });

  const fetched = (name: string, attempts = 0) =>
    fetchedOfRepository(
      ports(),
      attempts,
      `https://github.com/owner/${name}`,
      AbortSignal.timeout(DEADLINE_MS),
    );

  const cooldowns = () => instance.database.rowCount("github_cooldown");

  const untilCooldown = () =>
    untilTrue("a cooldown is stored", cooldowns, (stored) => stored === 1);

  const waits = async (attempts: number, name = "too-fast") => {
    instance.database.exec("delete from github_cooldown");

    const before = Date.now();
    const { until } = z.object({ until: z.number() }).parse(await fetched(name, attempts));

    return Math.floor((until - before) / MINUTE_MS);
  };

  it("sends the token to the API only, and takes no rate limit from another host", async () => {
    assert.deepEqual(await fetched("moved"), { status: "status" });
    assert.deepEqual(
      new Set(github.asked.map(({ url, authorization }) => `${url} ${String(authorization)}`)),
      new Set([
        `${API}/repos/owner/moved ${BEARER}`,
        `${API}/repos/owner/moved/readme ${BEARER}`,
        `${ELSEWHERE}/moved null`,
      ]),
    );
    assert.equal(cooldowns(), 0);
  });

  it("asks nothing more until the reset that GitHub named, or until the owner saves a token", async () => {
    const until = resetSeconds * 1000;
    const wait = { status: "waiting", until, wait: GITHUB_WAIT };

    assert.deepEqual(await fetched("used-up"), { ...wait, limited: true });
    github.asked.length = 0;
    assert.deepEqual(await fetched("private"), { ...wait, limited: false });
    assert.equal(github.asked.length, 0);

    await instance.send("PUT", "/api/settings/github", { token: TOKEN });
    assert.equal(cooldowns(), 0);
  });

  it("waits a minute after a secondary limit without a time, and not after another refusal", async () => {
    const before = Date.now();
    const limited = await fetched("too-fast");

    assert.ok(limited.status === "waiting");
    assert.ok(limited.until >= before + MINUTE_MS && limited.until <= Date.now() + MINUTE_MS);

    instance.database.exec("delete from github_cooldown");
    assert.deepEqual(await fetched("forbidden"), { status: "status" });
    assert.equal(cooldowns(), 0);
  });

  it("waits until the later of the reset and the retry that one answer names", async () => {
    assert.partialDeepStrictEqual(await fetched("reset-later"), { until: resetSeconds * 1000 });

    instance.database.exec("delete from github_cooldown");

    const before = Date.now();
    const { until } = z.object({ until: z.number() }).parse(await fetched("retry-later"));

    assert.ok(until >= before + 20 * MINUTE_MS && until <= Date.now() + 20 * MINUTE_MS);
  });

  it("keeps the later time when a second answer of the same fetch names an earlier one", async () => {
    const { until } = z.object({ until: z.number() }).parse(
      await fetchedOfRepository(
        {
          ...instance.core,
          network: {
            ...github.network,
            get: async (url, signal, headers) => {
              if (url.endsWith("/readme")) await untilCooldown();

              return github.network.get(
                url.endsWith("/readme")
                  ? `${API}/repos/owner/too-fast`
                  : `${API}/repos/owner/used-up`,
                signal,
                headers,
              );
            },
          },
        },
        0,
        "https://github.com/owner/both-limited",
        AbortSignal.timeout(DEADLINE_MS),
      ),
    );

    assert.equal(until, resetSeconds * 1000);
    assert.equal(
      instance.database.count("select until as n from github_cooldown"),
      resetSeconds * 1000,
    );
  });

  it("waits a minute after a reset that is already over, and an hour at most", async () => {
    assert.deepEqual([await waits(0, "reset-over"), await waits(0, "retry-tomorrow")], [1, 60]);
  });

  it("waits two minutes, and never longer, when a limit without a time comes again", async () => {
    assert.deepEqual([await waits(1), await waits(4)], [2, 2]);
  });

  it("names the token when GitHub rejects it", async () => {
    assert.deepEqual(await fetched("revoked"), { status: "github-token" });
    assert.deepEqual(await verifyGithubToken(ports(), AbortSignal.timeout(DEADLINE_MS)), {
      kind: "refused",
      reason: "wrong-token",
      status: 401,
    });
  });

  it("stores nothing of a private repository that the token can read", async () => {
    assert.deepEqual(await fetched("private"), { status: "status" });
  });

  it("reads the README under the new name of a renamed repository", async () => {
    const renamed = await fetched("renamed");

    assert.ok(renamed.status === "ok" && renamed.found.content?.kind === "github-repo");
    assert.equal(renamed.found.content.readme, README);
  });

  it("reads a README of more than half a megabyte", async () => {
    const large = await fetched("large");

    assert.ok(large.status === "ok" && large.found.content?.kind === "github-repo");
    assert.equal(large.found.content.readme, LARGE_README);
  });

  it("saves the facts of a repository whose README is not Markdown", async () => {
    const plain = await fetched("not-markdown");

    assert.ok(plain.status === "ok" && plain.found.content?.kind === "github-repo");
    assert.equal(plain.found.content.readme, null);
  });

  it("does not leave a job waiting for a limit that ended meanwhile", async () => {
    const id = await paste(instance, "waits", { title: "Waits" });
    const far = Date.now() + HOUR_MS;

    const dueAfterWait = async () => {
      const job = await openJobOfKind(instance, {
        kind: "fetch",
        itemId: id,
        address: "https://github.com/owner/mirror",
      });

      await applyOutcome(
        { ...instance.core, jobs: { wake: () => {}, enqueue: () => Promise.resolve() } },
        job,
        { deferredUntil: far, wait: GITHUB_WAIT, countsAttempt: false, writes: [] },
        HANDLERS.fetch,
      );

      const { next_attempt_at: due } = jobRow(instance, job.id);

      instance.database.exec("update jobs set state = 'done' where id = ?", job.id);

      return due;
    };

    assert.ok((await dueAfterWait()) <= Date.now());
    instance.database.exec("insert into github_cooldown (id, until) values (1, ?)", far);
    assert.equal(await dueAfterWait(), far);
  });

  it("counts a rate limit that the README of a renamed repository met", async () => {
    assert.partialDeepStrictEqual(await fetched("renamed-limited"), {
      status: "waiting",
      limited: true,
    });
  });

  it("stores the full name as the title, the facts and the README of a public repository", async () => {
    vi.spyOn(instance.core.network, "get").mockImplementation(github.network.get);

    const repository = {
      description: "Copies a library",
      stars: 12,
      language: "TypeScript",
      license: null,
      topics: ["markdown"],
      pushedAt: Date.parse("2026-03-04T10:00:00Z"),
    };

    const facts = { title: "Owner/mirror", author: "owner", repository, postText: README };

    assert.partialDeepStrictEqual(await savedPage("mirror"), facts);
    assert.partialDeepStrictEqual(await savedPage("bare"), { title: "Owner/bare", postText: null });
  });

  it("stores the relative links of a README with the address of the file on GitHub", async () => {
    vi.spyOn(instance.core.network, "get").mockImplementation(github.network.get);

    const { postText } = await savedPage("linked");

    assert.equal(
      postText,
      `\uFEFF${README_LINKS.map(([written, stored]) => stored ?? written).join("\n\n")}`,
    );
    assert.equal(projectText(postText), projectText(LINKED_README));
  });

  const savedPage = async (path: string) => {
    const { item } = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, {
      url: `${SITE}/owner/${path}`,
    });

    await instance.settledItem(item.id);

    return instance.detail(item.id);
  };

  const factsOf = (id: number) => [
    instance.database.rowCount("github_repos", "item_id = ?", id),
    instance.database.rowCount("search_parts", "item_id = ? and kind = 'repository'", id),
  ];

  const readAsRepository = async (name: string, page: string) => {
    const item = await savedPage(name);
    const address = `${SITE}/owner/${page}`;

    assert.deepEqual(factsOf(item.id), [1, 1]);
    instance.database.exec(
      "update items set normalized_url = ?, original_url = ? where id = ?",
      address,
      address,
      item.id,
    );

    return item.id;
  };

  describe("a page inside a repository", () => {
    beforeEach(() => {
      vi.spyOn(instance.core.network, "get").mockImplementation(github.network.get);
      instance.database.exec("delete from items");
    });

    it("gets its own text and no facts of the repository", async () => {
      const item = await savedPage("mirror/issues/5");

      assert.partialDeepStrictEqual(item, { kind: "article", stars: null, repository: null });
      assert.match(item.postText ?? "", /The export stops when a title holds a colon/u);
      assert.deepEqual(factsOf(item.id), [0, 0]);
    });

    it("loses the facts that an earlier fetch stored, once its own text is read", async () => {
      const id = await readAsRepository("bare", "mirror/issues/6");
      const item = await savedPage("mirror/issues/6");

      assert.partialDeepStrictEqual(item, { id, kind: "article", stars: null, repository: null });
      assert.deepEqual(factsOf(id), [0, 0]);
    });

    it("keeps its text and its facts when the page holds no better text", async () => {
      const id = await readAsRepository("mirror", "mirror/issues/7");
      const item = await savedPage("mirror/issues/7");

      assert.partialDeepStrictEqual(item, { id, kind: "github-repo", stars: 12 });
      assert.equal(item.postText, README);
      assert.deepEqual(factsOf(id), [1, 1]);
    });

    it("is saved when only the token can read its repository", async () => {
      const item = await savedPage("private/issues/1");

      assert.partialDeepStrictEqual(item, {
        kind: "github-repo",
        source: "github",
        repository: null,
        postText: null,
      });
      assert.ok(github.asked.some(({ authorization }) => authorization === BEARER));
      assert.equal(instance.database.rowCount("waiting_links"), 0);
    });
  });

  it("keeps a dead page of a public repository as a Waiting link, not as an empty Item", async () => {
    vi.spyOn(instance.core.network, "get").mockImplementation(github.network.get);

    const url = `${SITE}/owner/mirror/issues/404`;
    const answer = await instance.send("POST", "/api/v1/items", { url });

    assert.equal(answer.status, 400, answer.body);
    assert.equal(instance.database.rowCount("waiting_links", "state = 'not-found'"), 1);
    instance.database.exec("delete from waiting_links");
  });

  it("asks nothing with a saved token that it cannot open, and names the token", async () => {
    instance.database.exec("update github_settings set sealed_token = 'v2.not-sealed-here'");
    assert.deepEqual(await fetched("mirror"), { status: "github-token" });
    assert.deepEqual(github.asked, []);
  });

  it("saves a repository without a README also when the Instance holds no token", async () => {
    assert.equal((await instance.send("DELETE", "/api/settings/github")).status, 200);

    const bare = await fetched("bare");

    assert.ok(bare.status === "ok" && bare.found.content?.kind === "github-repo");
    assert.equal(bare.found.content.readme, null);
    assert.equal(github.asked[0]?.authorization, null);
  });
});
