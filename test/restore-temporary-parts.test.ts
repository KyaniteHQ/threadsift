import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { it } from "node:test";

import { listedKeys } from "../src/core/kernel/file-pages.ts";
import { cleanRestoreParts } from "../src/features/restore/core/restore-parts.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { uploadedRestore } from "./restore-fixtures.ts";
import { fresh, versionedUpload } from "./restore-generation-fixtures.ts";

for (const versioned of [true, false]) {
  it(
    "keeps temporary and selected parts while running until cancellation with versioning " +
      String(versioned),
    async (t) => {
      const target = await fresh(t);
      const zip = await exportedZip(await fresh(t));
      const id = await (versioned ? versionedUpload : uploadedRestore)(target, zip);
      const phase = versioned ? "generation-check" : "check";
      target.database.exec(
        "update restores set state='running',phase=?,generation_files=? where id=?",
        phase,
        Number(versioned),
        id,
      );
      const keys = () => listedKeys(target.core.files, "restores/");
      const selected = await keys();
      assert.equal(selected.length, 1);
      const prefix = "restores/" + String(id) + "/";
      const temp =
        prefix + ".tmp-" + "a".repeat(24) + "-part-1" + (versioned ? "-" + "f".repeat(32) : "");
      writeFileSync(join(dirname(target.databaseFile), "data/files", temp), new Uint8Array([5]));
      if (versioned) {
        const stray = prefix + "part-1-" + "e".repeat(32);
        await target.core.files.put(stray, new Uint8Array([6]));
        assert.ok((await keys()).includes(stray));
      }
      await cleanRestoreParts(target.core);
      assert.deepEqual(new Set(await keys()), new Set([...selected, temp]));
      assert.equal((await target.send("DELETE", "/api/restore/" + String(id))).status, 204);
      await cleanRestoreParts(target.core);
      assert.deepEqual(await keys(), []);
    },
  );
}
