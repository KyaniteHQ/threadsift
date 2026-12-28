import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { it, onTestFinished } from "vitest";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import { digests } from "../src/core/schema/schema.ts";
import { Instance } from "./instance.ts";
import { REDDIT_THREAD } from "./library-fixtures.ts";

const SUMMARY = "What a newer text said.";

const SAVED = {
  url: "https://www.reddit.com/r/science/comments/q1/a_thread/",
  content: JSON.stringify(REDDIT_THREAD),
  digest: {
    title: "Copying a database",
    topic: "Databases",
    tags: ["backups"],
    summary: SUMMARY,
    keyPoints: ["A plain copy can tear"],
    keptComments: [],
  },
};

it("shows a Digest in the Reader, the library and the shelf, and hides one that is ahead of its Item", async () => {
  const instance = await Instance.start();

  onTestFinished(() => instance.close());
  await instance.setUp();
  assert.equal((await instance.send("POST", "/api/items", SAVED)).status, 201);
  await instance.settledItem(1);

  const shownBy = async () => {
    const answers = await Promise.all(
      ["/api/items/1", "/api/items", "/api/shelf"].map((path) =>
        instance.send("GET", path, null, { [DATABASE_HEADER]: instance.database.libraryName() }),
      ),
    );

    return answers.map(({ status, body }) => [status, body.includes(SAVED.digest.title)]);
  };

  assert.deepEqual(await shownBy(), [
    [200, true],
    [200, true],
    [200, true],
  ]);
  await instance.core.db.update(digests).set({ generation: sql`${digests.generation} + 1` });
  assert.deepEqual(await shownBy(), [
    [200, false],
    [200, false],
    [200, false],
  ]);
});
