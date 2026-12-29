import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { ProposalPageSchema } from "../src/core/contract/proposal-contract.ts";
import { accept, linkVolume, propose, seedVolume, tagId, tagNames } from "./accept-fixtures.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, until } from "./library-fixtures.ts";
import { archiveOff } from "./restore-fixtures.ts";
import { restoredVersion } from "./restore-generation-fixtures.ts";

const ITEMS = 5200;

describe("a merge that the Export caught after its first unit", () => {
  let source: Instance;
  let target: Instance;
  let merge = 0;

  beforeAll(async () => {
    source = await Instance.start();
    await source.setUp();
    await paste(source, "both", { title: "Both", tags: ["quarz", "quartz"] });
    seedVolume(source, { items: ITEMS, from: 1 });
    linkVolume(source, { tag: "quarz", items: ITEMS, from: 1 });
    merge = propose(source, ["quarz", "quartz"]);
    assert.equal((await accept(source, merge)).status, 202);
    assert.equal(source.database.rowCount("merge_runs"), 1);
    await archiveOff(source);

    const zip = await exportedZip(source);

    target = await Instance.start({ secretKey: SECRET_KEY });
    await target.setUp();
    await restoredVersion(target, zip);
  });

  afterAll(async () => {
    await source.close();
    await target.close();
  });

  it("cannot be rejected, because its Pin already renames the Tag", async () => {
    const { proposals } = await target.read("GET", "/api/proposals", ProposalPageSchema);

    assert.ok(proposals.every(({ state }) => state === "applying"));
    assert.equal((await target.send("POST", `/api/proposals/${String(merge)}/reject`)).status, 409);
  });

  it("is finished by the next sweeps, with every Item under the kept Tag", async () => {
    await until(
      "the merge ended",
      async () => {
        await target.tick();

        return target.database.rowCount("merge_runs");
      },
      (runs) => runs === 0,
    );
    assert.deepEqual(tagNames(target), ["quartz"]);
    assert.equal(
      target.database.rowCount("item_tags", "tag_id = ?", tagId(target, "quartz")),
      ITEMS + 1,
    );
  });
});
