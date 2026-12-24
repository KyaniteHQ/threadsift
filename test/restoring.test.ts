import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { ImportStateSchema } from "../src/core/contract/import-contract.ts";
import { Instance } from "./instance.ts";
import { createAgentToken } from "./mcp-client.ts";
import { redditAddressOf, threadOf } from "./reader-thread-fixtures.ts";
import { holdLibrary, refusal } from "./restore-fixtures.ts";
import { PASTE_HELD } from "./restoring-fixtures.ts";

const xLink = (id: number): string => `https://x.com/someone/status/${String(id)}`;

describe("a batch refused while a Restore holds the library keeps its old cursor", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  after(() => instance.close());

  it("answers 503 for every link, saves none and leaves the cursor where it was", async () => {
    const link = xLink(3_500_000_001);
    const name = "cursor";

    await instance.send("POST", "/api/items/batch", {
      links: [{ url: link }],
      import: { name, cursor: "old" },
    });

    holdLibrary(instance, "running", null);

    const stopped = await instance.send("POST", "/api/items/batch", {
      links: [{ url: link }, { url: xLink(3_500_000_002) }],
      import: { name, cursor: "new" },
    });

    assert.deepEqual(refusal(stopped), PASTE_HELD);
    assert.equal(await instance.itemTotal(), 1);

    const read = await instance.send("GET", `/api/imports/${name}`);

    assert.equal(ImportStateSchema.parse(JSON.parse(read.body)).cursor, "old");
  });
});

describe("an Item is refused through every door while a Restore holds the library", () => {
  let instance: Instance;
  let agentToken: string;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
    agentToken = (await createAgentToken(instance, "agent")).value;
  });

  after(() => instance.close());

  it("answers 503 restoring and stores nothing through each door", async () => {
    const known = xLink(3_600_000_010);
    const page = { markdown: "A page.", title: "A page" };

    await instance.send("POST", "/api/items", { url: known });
    holdLibrary(instance, "running", null);

    const stored = await instance.itemTotal();

    const doors = [
      {
        door: "owner Paste",
        send: () => instance.send("POST", "/api/items", { url: xLink(3_600_000_001) }),
      },
      {
        door: "Paste with a page",
        send: () => instance.send("POST", "/api/items", { url: "https://held.test/page", page }),
      },
      {
        door: "Paste with a Reddit page",
        send: () => instance.send("POST", "/api/items", { url: redditAddressOf("held2"), page }),
      },
      {
        door: "Paste with content",
        send: () =>
          instance.send("POST", "/api/items", {
            url: redditAddressOf("held3"),
            content: threadOf("held3"),
          }),
      },
      {
        door: "agent token Paste",
        send: () =>
          instance.sendWithToken(agentToken, "POST", "/api/items", { url: xLink(3_600_000_002) }),
      },
      {
        door: "batch of new links",
        send: () =>
          instance.send("POST", "/api/items/batch", {
            links: [{ url: xLink(3_600_000_003) }, { url: xLink(3_600_000_004) }],
          }),
      },
      {
        door: "batch of a known link",
        send: () => instance.send("POST", "/api/items/batch", { links: [{ url: known }] }),
      },
    ];

    for (const { door, send } of doors) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- Each door answers on its own, in the order listed.
      const answer = await send();

      assert.deepEqual(refusal(answer), PASTE_HELD, door);
    }

    assert.equal(await instance.itemTotal(), stored);
  });

  it("refuses a Paste while a failed run that gave up holds the library and accepts it after a failure that does not", async () => {
    const link = { url: xLink(3_600_000_007) };

    holdLibrary(instance, "paused", null);

    const stored = await instance.itemTotal();
    const refused = await instance.send("POST", "/api/items", link);

    assert.deepEqual(refusal(refused), PASTE_HELD);
    assert.equal(await instance.itemTotal(), stored);

    holdLibrary(instance, "failed", "no-manifest");

    const accepted = await instance.send("POST", "/api/items", link);

    assert.equal(accepted.status, 201);
    assert.equal(await instance.itemTotal(), stored + 1);
  });
});
