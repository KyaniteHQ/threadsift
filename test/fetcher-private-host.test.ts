import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { SaveRefusalSchema } from "../src/core/contract/save-wire.ts";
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

  it("saves nothing for this machine's own host name and asks no plug-in", async () => {
    const name = await ownRefusedHostName();

    const { status, body } = await instance.send("POST", "/api/v1/items", {
      url: `http://${name}/guide`,
    });

    assert.deepEqual(
      [status, SaveRefusalSchema.parse(JSON.parse(body)).code],
      [400, "refused-host"],
    );
    assert.equal(await instance.itemTotal(), 0);
    assert.deepEqual(await recordOf(MODULE, "asked"), []);
  });
});
