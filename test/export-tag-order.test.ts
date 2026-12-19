import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { exportChanging, readyEntries, restoredCopy } from "./export-change-run.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";

describe("a Restore shows the Tags of an Item in the order the source Instance showed them", () => {
  it("keeps the order when a Digest adds a Tag, one with a lower id than the Tag the Item had, while the Export runs", async (t) => {
    const source = await Instance.start();

    t.after(() => source.close());
    await source.setUp();
    await paste(source, "earlier", { title: "Earlier", tags: ["beta"] });

    const id = await paste(source, "tagged", { title: "Tagged", tags: ["alpha"] });
    const exported = await exportChanging(
      t,
      source,
      async () => {
        await paste(source, "tagged", { title: "Tagged", tags: ["alpha", "beta"] });
      },
      "tail",
    );
    const entries = await readyEntries(source, exported);
    const shown = (await source.detail(id)).digest?.tags;

    assert.deepEqual([exported.changes, shown], [1, ["alpha", "beta"]]);
    await restoredCopy(entries, async (into, status) => {
      assert.equal(status.state, "done", JSON.stringify(status));
      assert.deepEqual((await into.detail(id)).digest?.tags, shown);
    });
  });
});
