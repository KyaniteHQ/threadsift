import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { fetcherFile, recordOf } from "./fetcher-record.ts";
import { Instance } from "./instance.ts";
import { ownRefusedHostName } from "./own-host-name.ts";

const MODULE = fetcherFile("private-host.mts");

describe("a link whose host resolves only to addresses the Instance may not reach is refused before any plug-in is asked", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ fetchers: MODULE });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("answers refused for this machine's own host name and asks no plug-in", async () => {
    const name = await ownRefusedHostName();

    const address = `http://${name}/guide`;

    const { item } = await instance.read("POST", "/api/items", SavedItemResponseSchema, {
      url: address,
    });

    const settled = await instance.settledItem(item.id);

    assert.equal(settled.fetch, "refused");
    assert.deepEqual(await recordOf(MODULE, "asked"), []);
  });
});
