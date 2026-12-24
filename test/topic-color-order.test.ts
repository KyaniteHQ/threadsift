import assert from "node:assert/strict";
import { it } from "node:test";

import { TopicIndexSchema } from "../src/core/contract/topic-index-contract.ts";
import { paste } from "./library-fixtures.ts";
import { TARGETS } from "./reading-fixtures.ts";

for (const target of TARGETS) {
  it(`${target.name} gives the Topic that follows many Digests of one Topic the next colour`, async (t) => {
    const { instance } = await target(t);

    await Promise.all(
      ["a", "b", "c"].map((title) =>
        paste(instance, title, { title, topic: "Databases", tags: [] }),
      ),
    );
    await paste(instance, "d", { title: "d", topic: "Typography", tags: [] });

    const { topics } = await instance.read("GET", "/api/topics", TopicIndexSchema);

    assert.deepEqual(
      topics.map(({ key, color }) => ({ key, color })),
      [
        { key: "databases", color: 1 },
        { key: "typography", color: 2 },
      ],
    );
  });
}
