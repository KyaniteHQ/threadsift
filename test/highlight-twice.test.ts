import assert from "node:assert/strict";

import { it, vi } from "vitest";

import { HighlightResponseSchema } from "../src/core/contract/highlight-contract.ts";
import { selectorIn } from "./highlight-selector.ts";
import { paste } from "./library-fixtures.ts";
import { textHolding } from "./passage-fixtures.ts";
import { container } from "./reading-fixtures.ts";

const PASSAGE = "The numbat passage.";

it("one passage that is sent twice at the same moment is one Highlight, and both answers name it", async (t) => {
  const { instance } = await container(t);
  const id = await paste(instance, "twice", {
    title: "Twice",
    postText: textHolding(PASSAGE),
    noDigest: true,
  });
  const { postText, highlights } = await instance.detail(id);
  const sent = {
    target: { kind: "post" },
    revision: highlights.revisions.post,
    selector: selectorIn(postText ?? "", PASSAGE),
  };
  const { db } = instance.core;
  const batch = db.batch.bind(db);
  const bothRead = Promise.withResolvers<null>();
  let reads = 0;

  vi.spyOn(db, "batch").mockImplementation(async (...args: Parameters<typeof batch>) => {
    const rows = await batch(...args);

    reads += 1;
    if (reads === 2) bothRead.resolve(null);
    await bothRead.promise;

    return rows;
  });

  const answers = await Promise.all(
    [sent, sent].map((body) => instance.send("POST", `/api/items/${String(id)}/highlights`, body)),
  );
  const [first, second] = answers.map(
    ({ body }) => HighlightResponseSchema.parse(JSON.parse(body)).highlight,
  );

  assert.deepEqual(new Set(answers.map(({ status }) => status)), new Set([200, 201]));
  assert.deepEqual(first, second);
  assert.deepEqual((await instance.detail(id)).highlights.items, [first]);
});
