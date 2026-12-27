import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { watchedStatements } from "./database-connection.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { landingWrite } from "./landing-write.ts";
import { outsideServer } from "./outside-server.ts";
import { budgetOf, makeToken, xLink } from "./token-budget-fixtures.ts";

const UNNAMED = "select original_url as url from items where added_by_token is null";

const UrlSchema = z.object({ url: z.string() });

const postOf = (number: number) =>
  `https://www.reddit.com/r/science/comments/q${String(number)}/a/`;

const shareOf = (number: number) => `https://www.reddit.com/r/science/s/Added${String(number)}`;

const ADDED = /\/s\/Added(?<number>\d+)$/u;

const pageOf = (number: number) => `https://example.com/added-${String(number)}`;

const page = {
  title: "A page",
  markdown: "A page of text that an agent read in its own tab.\n\n".repeat(20),
};

interface Add {
  readonly path: string;
  readonly body: Json;
}

const single = (body: Json): Add => ({ path: "/api/items", body });

const batch = (urls: ReadonlyArray<string>): Add => ({
  path: "/api/items/batch",
  body: { links: urls.map((url) => ({ url })) },
});

const ADDS: Readonly<Record<string, (number: number) => Add>> = {
  "a link": (number) => single({ url: xLink(number) }),
  "a page": (number) => single({ url: pageOf(number), page }),
  "a batch in which two links lead to one post": (number) =>
    batch([xLink(number), pageOf(number), shareOf(number), postOf(number)]),
};

const DEAD_LINK = "https://www.reddit.com/r/science/s/KlMnOpQrSt";

const HELD: Readonly<Record<string, string>> = {
  "a link": pageOf(1),
  "a short link that led to an Item": shareOf(1),
  "a short link that led nowhere": DEAD_LINK,
};

describe("what an agent token adds", () => {
  let instance: Instance;
  let writer: DatabaseSync;
  let site: Awaited<ReturnType<typeof outsideServer>>;
  let used = 100;

  const next = () => {
    used += 10;

    return used;
  };

  beforeAll(async () => {
    site = await outsideServer((url) => {
      const number = ADDED.exec(url)?.groups?.["number"];

      return number === undefined
        ? new Response("gone", { status: 404 })
        : new Response(null, { status: 301, headers: { location: postOf(Number(number)) } });
    });
    instance = await Instance.start();
    await instance.setUp();
    writer = new DatabaseSync(instance.databaseFile, { timeout: 0 });
  });

  beforeEach(() => {
    vi.spyOn(instance.core.network, "get").mockImplementation(site.network.get);
  });

  afterAll(async () => {
    writer.close();
    await instance.close();
    await site.stop();
  });

  it.each(Object.entries(ADDS))("names its token from the first moment of %s", async (_, add) => {
    const token = await makeToken(instance, null);
    const { path, body } = add(next());
    const unnamed = new Set<string>();
    const statement = writer.prepare(UNNAMED);

    {
      using watch = watchedStatements(({ database }) => {
        if (database === writer) return;

        for (const { url } of z.array(UrlSchema).parse(statement.all())) unnamed.add(url);
      });

      assert.ok(Symbol.dispose in watch);

      const { status } = await instance.sendWithToken(token.value, "POST", path, body);

      assert.ok(status === 200 || status === 201, String(status));
    }

    assert.deepEqual([...unnamed], []);
  });

  it.each(Object.entries(ADDS))(
    "answers when its token is revoked at any moment of %s",
    async (_, add) => {
      const { value } = await makeToken(instance, 9);
      let token = { id: 0, value };

      using landing = landingWrite(() => {
        writer.exec(`delete from agent_tokens where id = ${String(token.id)}`);
      });

      const faults: Array<string> = [];

      const sent = async () => {
        const { path, body } = add(next());

        return (await instance.sendWithToken(token.value, "POST", path, body)).status;
      };

      const statements = await landing.statementsOf(sent);

      for (let at = 1; at <= statements; at += 1) {
        token = await makeToken(instance, 9);

        const status = await landing.during(at, sent);

        if (status >= 500) faults.push(`${String(status)} when revoked at ${String(at)}`);
      }

      assert.ok(landing.landed() > 0, "a token is revoked while its request runs");
      assert.deepEqual([...landing.faults, ...faults], []);
    },
  );

  it.each(Object.entries(HELD))("costs nothing when it is %s that is held", async (_, url) => {
    const first = await makeToken(instance, null);

    for (const { path, body } of [single({ url }), batch([url])]) {
      const { status } = await instance.sendWithToken(first.value, "POST", path, body);

      assert.ok(status === 200 || status === 201, String(status));
    }

    const spent = await makeToken(instance, 1);
    const added = await instance.sendWithToken(spent.value, "POST", "/api/items", {
      url: xLink(next()),
    });

    assert.equal(added.status, 201);

    for (const { path, body } of [single({ url }), batch([url])]) {
      const { status } = await instance.sendWithToken(spent.value, "POST", path, body);

      assert.equal(status, 200, path);
    }

    assert.equal((await budgetOf(instance, spent.id)).added, 1);
  });
});
