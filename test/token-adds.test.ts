import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, beforeEach, describe, it, vi } from "vitest";
import { z } from "zod";

import { watchedStatements } from "./database-connection.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { outsideServer } from "./outside-server.ts";
import { budgetOf, makeToken, xLink } from "./token-budget-fixtures.ts";

const HELD_BY_THE_REQUEST = "database is locked";

const UNNAMED = "select original_url as url from items where added_by_token is null";

const UrlSchema = z.object({ url: z.string() });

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
  "a batch": (number) => batch([xLink(number), pageOf(number), xLink(number + 1)]),
};

const LIVING_LINK = "https://www.reddit.com/r/science/s/AbCdEfGhIj";

const DEAD_LINK = "https://www.reddit.com/r/science/s/KlMnOpQrSt";

const HELD: Readonly<Record<string, string>> = {
  "a link": pageOf(1),
  "a short link that led to an Item": LIVING_LINK,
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
    site = await outsideServer((url) =>
      url === LIVING_LINK
        ? new Response(null, {
            status: 301,
            headers: { location: "https://www.reddit.com/r/science/comments/q4/a/" },
          })
        : new Response("gone", { status: 404 }),
    );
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
      const faults: Array<string> = [];
      let ran = 0;
      let revokeAt = 0;
      let revoked = 0;

      const { value } = await makeToken(instance, 9);
      let token = { id: 0, value };

      using watch = watchedStatements(({ database }) => {
        if (database === writer) return;

        ran += 1;

        if (ran !== revokeAt) return;

        try {
          writer.exec(`delete from agent_tokens where id = ${String(token.id)}`);
          revoked += 1;
        } catch (error) {
          if (!String(error).includes(HELD_BY_THE_REQUEST)) faults.push(String(error));
        }
      });

      assert.ok(Symbol.dispose in watch);

      const sent = async () => {
        const { path, body } = add(next());

        ran = 0;

        return (await instance.sendWithToken(token.value, "POST", path, body)).status;
      };

      await sent();

      const statements = ran;

      for (let at = 1; at <= statements; at += 1) {
        token = await makeToken(instance, 9);
        revokeAt = at;

        const status = await sent();

        revokeAt = 0;

        if (status >= 500) faults.push(`${String(status)} when revoked at ${String(at)}`);
      }

      assert.ok(revoked > 0, "a token is revoked while its request runs");
      assert.deepEqual(faults, []);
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
