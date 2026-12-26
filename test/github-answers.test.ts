import assert from "node:assert/strict";

import { afterAll, beforeAll, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { GITHUB_WAIT } from "../src/core/contract/job-contract.ts";
import { fetchedOfRepository } from "../src/features/github/core/github-fetch.ts";
import { verifyGithubToken } from "../src/features/github/core/github-token.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { outsideServer } from "./outside-server.ts";

const API = "https://api.github.com";
const ELSEWHERE = "https://elsewhere.example";
const TOKEN = "github_pat_token_of_the_owner";
const BEARER = `Bearer ${TOKEN}`;
const DEADLINE_MS = 10_000;
const MINUTE_MS = 60_000;

const RESET_SECONDS = Math.floor(Date.now() / 1000) + 600;

const refused = (message: string, headers: Readonly<Record<string, string>> = {}) =>
  Response.json({ message }, { status: 403, headers });

const LARGE_README = "0123456789abcdef".repeat(36_000);

const USED_UP = { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(RESET_SECONDS) };

const README = `# Mirror\n\n${"Copies a library to Markdown files, in English and Türkçe.\n".repeat(2000)}`;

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

const readmeAnswer = (name: string, text: string) =>
  Response.json({ name, encoding: "base64", content: Buffer.from(text).toString("base64") });

const ANSWERS: Readonly<Record<string, () => Response>> = {
  [`${API}/repos/owner/moved`]: () => Response.redirect(`${ELSEWHERE}/moved`, 301),
  [`${ELSEWHERE}/moved`]: () => refused("API rate limit exceeded", USED_UP),
  [`${API}/repos/owner/used-up`]: () => refused("API rate limit exceeded", USED_UP),
  [`${API}/repos/owner/too-fast`]: () => refused("You have exceeded a secondary rate limit."),
  [`${API}/repos/owner/reset-later`]: () =>
    refused("API rate limit exceeded", { ...USED_UP, "retry-after": "60" }),
  [`${API}/repos/owner/retry-later`]: () =>
    refused("API rate limit exceeded", { ...USED_UP, "retry-after": "1200" }),
  [`${API}/repos/owner/large`]: () => publicRepository("large"),
  [`${API}/repos/owner/large/readme`]: () => readmeAnswer("README.md", LARGE_README),
  [`${API}/repos/owner/forbidden`]: () => refused("Resource not accessible"),
  [`${API}/repos/owner/revoked`]: () => new Response(null, { status: 401 }),
  [`${API}/rate_limit`]: () => new Response(null, { status: 401 }),
  [`${API}/repos/owner/mirror`]: () => publicRepository("mirror"),
  [`${API}/repos/owner/mirror/readme`]: () => readmeAnswer("README.md", README),
  [`${API}/repos/owner/bare`]: () => publicRepository("bare"),
  [`${API}/repos/owner/renamed`]: () => publicRepository("mirror"),
  [`${API}/repos/owner/renamed-limited`]: () => publicRepository("mirror"),
  [`${API}/repos/owner/renamed-limited/readme`]: () => refused("API rate limit exceeded", USED_UP),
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

  const waits = async (attempts: number) => {
    instance.database.exec("delete from github_cooldown");

    const before = Date.now();
    const { until } = z.object({ until: z.number() }).parse(await fetched("too-fast", attempts));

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
    const until = RESET_SECONDS * 1000;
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
    assert.partialDeepStrictEqual(await fetched("reset-later"), { until: RESET_SECONDS * 1000 });

    instance.database.exec("delete from github_cooldown");

    const before = Date.now();
    const { until } = z.object({ until: z.number() }).parse(await fetched("retry-later"));

    assert.ok(until >= before + 20 * MINUTE_MS && until <= Date.now() + 20 * MINUTE_MS);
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

  it("asks for the repository and its README at the same time", async () => {
    const askedByAnswer: Array<number> = [];
    let asked = 0;

    const network: typeof github.network = {
      ...github.network,
      get: async (...request) => {
        asked += 1;
        const answer = await github.network.get(...request);
        askedByAnswer.push(asked);

        return answer;
      },
    };

    const { status } = await fetchedOfRepository(
      { ...instance.core, network },
      0,
      "https://github.com/owner/mirror",
      AbortSignal.timeout(DEADLINE_MS),
    );

    assert.equal(status, "ok");
    assert.deepEqual(askedByAnswer, [2, 2]);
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

  it("counts a rate limit that the README of a renamed repository met", async () => {
    assert.partialDeepStrictEqual(await fetched("renamed-limited"), {
      status: "waiting",
      limited: true,
    });
  });

  it("stores the full name as the title, the facts and the README of a public repository", async () => {
    vi.spyOn(instance.core.network, "get").mockImplementation(github.network.get);

    const saved = async (name: string) => {
      const { item } = await instance.read("POST", "/api/items", SavedItemResponseSchema, {
        url: `https://github.com/owner/${name}`,
      });

      await instance.settledItem(item.id);

      return instance.detail(item.id);
    };

    const repository = {
      description: "Copies a library",
      stars: 12,
      language: "TypeScript",
      license: null,
      topics: ["markdown"],
      pushedAt: Date.parse("2026-03-04T10:00:00Z"),
    };

    const facts = { title: "Owner/mirror", author: "owner", repository, postText: README };

    assert.partialDeepStrictEqual(await saved("mirror"), facts);
    assert.partialDeepStrictEqual(await saved("bare"), { title: "Owner/bare", postText: null });
  });

  it("saves a repository without a README also when the Instance holds no token", async () => {
    assert.equal((await instance.send("DELETE", "/api/settings/github")).status, 200);

    const bare = await fetched("bare");

    assert.ok(bare.status === "ok" && bare.found.content?.kind === "github-repo");
    assert.equal(bare.found.content.readme, null);
    assert.equal(github.asked[0]?.authorization, null);
  });
});
