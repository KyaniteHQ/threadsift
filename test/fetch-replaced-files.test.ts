import assert from "node:assert/strict";

import { it } from "vitest";

import { settledFetch } from "../src/features/item/core/fetch-content.ts";
import { fetchJob } from "./fetch-job-fixture.ts";
import { movedToFile, postTextKey } from "./file-store-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { ARTICLE } from "./reading-fixtures.ts";

const IMAGE = (id: number) => `items/${String(id)}/img-7-1-0.png`;

it("gives back the text file and the images of the content that a new fetch replaces", async (t) => {
  const instance = await Instance.start();
  t.onTestFinished(() => instance.close());
  await instance.setUp();

  const itemId = await paste(instance, "replaced", { title: "Replaced", noDigest: true });

  await movedToFile(instance, itemId, "A long text. ".repeat(80_000));
  instance.database.exec(
    "insert into media (kind, item_id, role, position, source_url, alt, outcome, file_key, content_type, size) values ('image', ?, 'photo', 0, 'https://example.com/a.png', '', 'stored', ?, 'image/png', 1)",
    itemId,
    IMAGE(itemId),
  );

  const { files } = await settledFetch(
    instance.core,
    fetchJob(instance, itemId, ARTICLE.url),
    { status: "ok", found: { title: "New", author: null, community: null, content: ARTICLE } },
    AbortSignal.timeout(10_000),
    null,
  );

  assert.deepEqual(files, { written: [], superseded: [postTextKey(itemId), IMAGE(itemId)] });
});
