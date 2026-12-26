import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { LookValuesSchema } from "../src/core/contract/look-contract.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";

const LOOK = "/api/settings/look";

describe("the shared Look settings an Instance keeps", () => {
  let instance: Instance;

  const saved = (body: Json) => instance.send("PATCH", LOOK, body);
  const shown = () => instance.read("GET", LOOK, LookValuesSchema);

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("refuses a Style and a setting that this release does not have, keeps nothing of the refused choice, and takes a Theme alone", async () => {
    const refused = await Promise.all([
      saved({ style: "library" }),
      saved({ font: "plex" }),
      saved({ theme: "dark", density: "compact" }),
    ]);

    assert.deepEqual(
      refused.map(({ status }) => status),
      [400, 400, 400],
    );
    assert.equal(instance.database.rowCount("instance_look"), 0);
    assert.equal((await saved({ theme: "sepia" })).status, 204);
    assert.deepEqual(await shown(), { theme: "sepia" });
  });

  it("takes from a browser that opens it for the first time only what the Instance does not hold", async () => {
    assert.equal((await saved({ theme: "sepia" })).status, 204);
    assert.deepEqual(
      await instance.read("POST", `${LOOK}/initialize`, LookValuesSchema, {
        theme: "dark",
        width: "narrow",
      }),
      { theme: "sepia", width: "narrow" },
    );
    assert.deepEqual(await shown(), { theme: "sepia", width: "narrow" });
  });

  it("stay as they were through a Restore of another Instance's Export, and a choice that waited in a browser is taken after it", async () => {
    const source = await Instance.start();

    try {
      await source.setUp();
      await paste(source, "exported", { title: "Exported" });
      assert.equal(
        (await source.send("PATCH", LOOK, { theme: "dark", style: "desk" })).status,
        204,
      );

      const zip = await exportedZip(source);
      const kept = { theme: "sepia", style: "field", images: "off", width: "narrow" };

      assert.equal((await saved(kept)).status, 204);
      await startedRestore(instance, zip);
      await restoredDone(instance);

      assert.equal(await instance.itemTotal(), 1);
      assert.deepEqual(await shown(), kept);
      assert.equal((await saved({ style: "gallery" })).status, 204);
      assert.deepEqual(await shown(), { ...kept, style: "gallery" });
    } finally {
      await source.close();
    }
  });
});
