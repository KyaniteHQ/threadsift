import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import {
  disagreementRows,
  proposeDisagreement,
  seedDigested,
  seedTopics,
} from "./disagreement-fixtures.ts";
import { acceptStatus, pinRows } from "./disagreement-pin-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { proposalRows, readPage } from "./lost-highlight-fixtures.ts";

describe("Accept of a disagreement keeps the pair as a Pin", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    seedTopics(instance, { 1: "Reading", 2: "Other" });
    seedDigested(instance, [
      ...Array.from({ length: 8 }, (_, at) => ({ id: at + 1, topic: 1 })),
      { id: 9, topic: 2 },
      { id: 10, topic: 1 },
      { id: 11, topic: 1 },
    ]);
  });

  afterAll(() => instance.close());

  it("stores one Pin with the pair, the reason and both Digest tokens, keeps the Proposal as accepted with no reason, lists it no more and answers 409 not-open the second time, with no Provider saved", async () => {
    const id = proposeDisagreement(instance, [1, 2]);

    assert.deepEqual(await acceptStatus(instance, id), [200, { state: "done" }]);
    assert.deepEqual(
      pinRows(instance).map(({ id: _id, ...pin }) => pin),
      [
        {
          reason: "They give opposite advice.",
          low_item_id: 1,
          high_item_id: 2,
          low_digest: 1,
          high_digest: 2,
        },
      ],
    );
    assert.deepEqual(disagreementRows(instance), []);
    assert.deepEqual(proposalRows(instance), [
      { id, kind: "items-disagree", state: "accepted", reason: null },
    ]);
    assert.deepEqual((await readPage(instance)).proposals, []);
    assert.deepEqual(await acceptStatus(instance, id), [409, { error: "not-open" }]);
  });

  it("queues the Topic page for the Vault, because the page lists the Pin", async () => {
    instance.database.exec(
      "insert into vault_settings (id, mode, folder) values (1, 'folder', '/nowhere')",
    );

    const id = proposeDisagreement(instance, [3, 4]);

    instance.database.exec("delete from mirror_notes");
    assert.deepEqual(await acceptStatus(instance, id), [200, { state: "done" }]);
    assert.equal(
      instance.database.rowCount("mirror_notes", "kind = 'topic' and subject_key = 1"),
      1,
    );
  });
});
