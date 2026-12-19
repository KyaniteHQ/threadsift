import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import {
  disagreementRows,
  proposeDisagreement,
  seedDigested,
  seedTopics,
} from "./disagreement-fixtures.ts";
import {
  acceptStatus,
  digestTokenStatements,
  pinRows,
  replaceDigestToken,
} from "./disagreement-pin-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { lockedWriter } from "./locked-writer.ts";
import { proposalRows, readPage } from "./lost-highlight-fixtures.ts";

describe("Accept of a disagreement keeps the pair as a Pin", () => {
  let instance: Instance;

  before(async () => {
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

  after(() => instance.close());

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

  it("answers 409 not-open for a rejected row and keeps it", async () => {
    const id = proposeDisagreement(instance, [3, 4], "rejected");

    assert.deepEqual(await acceptStatus(instance, id), [409, { error: "not-open" }]);
    assert.deepEqual(
      disagreementRows(instance).map((row) => [row.id, row.state]),
      [[id, "rejected"]],
    );
    assert.equal(pinRows(instance).length, 1);
  });

  it("answers 409 not-current when either Item has a newer Digest, and keeps the row with no Pin", async () => {
    const id = proposeDisagreement(instance, [10, 11]);

    replaceDigestToken(instance, 11, 900);
    assert.deepEqual(await acceptStatus(instance, id), [409, { error: "not-current" }]);
    assert.equal(pinRows(instance).length, 1);
    assert.equal(
      disagreementRows(instance).some((row) => row.id === id),
      true,
    );
  });

  it("answers 409 not-current when the two Items sit under two Topics, and keeps the row with no Pin", async () => {
    const id = proposeDisagreement(instance, [7, 8]);

    instance.database.exec("update items set topic_id = 2 where id = 8");
    assert.deepEqual(await acceptStatus(instance, id), [409, { error: "not-current" }]);
    assert.equal(pinRows(instance).length, 1);
    instance.database.exec("update items set topic_id = 1 where id = 8");
    assert.deepEqual(await acceptStatus(instance, id), [200, { state: "done" }]);
    assert.deepEqual(
      pinRows(instance).map((pin) => [pin.low_item_id, pin.high_item_id]),
      [
        [1, 2],
        [7, 8],
      ],
    );
  });
});

describe("an open row for a pair that already has a current Pin", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    seedTopics(instance, { 1: "Reading" });
    seedDigested(instance, [
      { id: 1, topic: 1 },
      { id: 2, topic: 1 },
    ]);
  });

  after(() => instance.close());

  it("answers 200 done, deletes the row and leaves the Pin as it was", async () => {
    assert.deepEqual(await acceptStatus(instance, proposeDisagreement(instance, [1, 2])), [
      200,
      { state: "done" },
    ]);
    instance.database.exec("update disagreement_pins set reason = 'The first reason.'");

    const [earlier] = pinRows(instance);
    const again = proposeDisagreement(instance, [1, 2]);

    assert.deepEqual(await acceptStatus(instance, again), [200, { state: "done" }]);
    assert.deepEqual(pinRows(instance), [earlier]);
    assert.deepEqual(disagreementRows(instance), []);
  });
});

describe("accepting a new row for a pair whose Pin is stale", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    seedTopics(instance, { 1: "Reading" });
    seedDigested(instance, [
      { id: 1, topic: 1 },
      { id: 2, topic: 1 },
    ]);
  });

  after(() => instance.close());

  it("replaces the Pin in place and keeps one Pin for the pair", async () => {
    await acceptStatus(instance, proposeDisagreement(instance, [1, 2]));

    const [older] = pinRows(instance);

    replaceDigestToken(instance, 2, 950);
    assert.deepEqual(await acceptStatus(instance, proposeDisagreement(instance, [1, 2])), [
      200,
      { state: "done" },
    ]);

    const found = pinRows(instance);

    assert.equal(found.length, 1);
    assert.equal(found[0]?.id, older?.id);
    assert.deepEqual([found[0]?.low_digest, found[0]?.high_digest], [1, 950]);
  });
});

describe("Accept of a disagreement writes the Pin only while both Digests are the ones it read", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
    seedTopics(instance, { 1: "Reading" });
    seedDigested(instance, [
      { id: 1, topic: 1 },
      { id: 2, topic: 1 },
    ]);
  });

  after(() => instance.close());

  it("answers not-current and writes no Pin when a Digest changes between the read and the write, and keeps the row", async () => {
    const id = proposeDisagreement(instance, [1, 2]);

    const writer = await lockedWriter(instance, digestTokenStatements(2, 900));

    const answer = await acceptStatus(instance, id);

    await writer.committed;
    assert.deepEqual(answer, [409, { error: "not-current" }]);
    assert.deepEqual(pinRows(instance), []);
    assert.equal(
      disagreementRows(instance).some((row) => row.id === id),
      true,
    );
  });
});
