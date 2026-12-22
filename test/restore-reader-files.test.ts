import assert from "node:assert/strict";
import { it } from "node:test";

import { exportedZip } from "./export-restore-fixtures.ts";
import { movedToFile } from "./file-store-fixtures.ts";
import { itemsListed, paste } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./lost-highlight-fixtures.ts";
import { fresh, restoredVersion } from "./restore-generation-fixtures.ts";

it("rebuilds search and Highlights from restored bytes and accepts a new Highlight", async (t) => {
  const source = await fresh(t);
  const id = await paste(source, "reading", { title: "Minerals", noDigest: true });
  await movedToFile(
    source,
    id,
    textHolding("zircon jade quartz") + "\n\n" + "sun ".repeat(251_000),
  );
  await keepPassage(source, id, "zircon");
  const target = await fresh(t);
  await restoredVersion(target, await exportedZip(source));
  const result = await itemsListed(target, "?q=quartz");
  assert.deepEqual(
    result.items.map((item) => item.id),
    [id],
  );
  await keepPassage(target, id, "jade");
  assert.deepEqual(
    (await target.detail(id)).highlights.items.map((h) => h.status),
    ["attached", "attached"],
  );
});
