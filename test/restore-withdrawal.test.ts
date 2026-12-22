import assert from "node:assert/strict";
import { it } from "node:test";

import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { readLocation } from "./restore-file-location.ts";
import { fresh, restoredVersion } from "./restore-generation-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { namedItem, pictured, replied } from "./x-picture-fixtures.ts";
import { quoting } from "./x-verify-job-fixtures.ts";

for (const kind of ["reply", "quote"] as const) {
  it(
    "withdraws only the restored author picture of the removed " + kind + " before the sweep",
    async (t) => {
      const source = await fresh(t);
      const status = "1900000000000000100";
      const gone = kind === "reply" ? "1900000000000000101" : "1900000000000000090";
      const value =
        kind === "reply" ? replied(status, ["bob", "dave"]) : quoting(status, gone).value;
      const id = await namedItem(source, status, value);
      const kept = await pictured(source, id, kind === "reply" ? "dave" : "someone");
      await pictured(source, id, kind === "reply" ? "bob" : "carol");
      const target = await fresh(t);
      await restoredVersion(target, await exportedZip(source));
      const { db, files } = target.core;
      const location = await readLocation(db, kept);
      assert.equal(location?.startsWith("objects/"), true);
      assert.equal((await listedKeys(files, "objects/")).length, 2);
      assert.deepEqual(
        await appliedUnderLease(target, [{ id: gone, action: "delete" }], Date.now()),
        { kind: "applied", removed: 1, refreshed: 0 },
      );
      assert.deepEqual(await listedKeys(files, "objects/"), [location]);
    },
  );
}
