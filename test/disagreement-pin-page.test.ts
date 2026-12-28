import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import { proposeDisagreement, seedDigested, seedTopics } from "./disagreement-fixtures.ts";
import { acceptStatus, pinRows, topicDisagreements } from "./disagreement-pin-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";

describe("the Topic page lists the disagreement Pins that still hold", () => {
  let instance: Instance;
  let token: string;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    seedTopics(instance, { 1: "Reading", 2: "Other", 3: "Empty" });
    seedDigested(instance, [
      { id: 1, topic: 1, title: "First title" },
      { id: 2, topic: 1, title: "Second title" },
      { id: 3, topic: 2 },
    ]);
    ({ value: token } = await instance.read("POST", "/api/tokens", CreatedTokenResponseSchema, {
      name: "disagreement-pin-page",
      scopes: ["read", "add"],
    }));
    await acceptStatus(instance, proposeDisagreement(instance, [1, 2]));
  });

  afterAll(() => instance.close());

  it("lists the Pin with live titles to the owner and to an agent token, and an empty list for a Topic with none", async () => {
    const [pin] = pinRows(instance);

    const wanted = [
      {
        id: pin?.id,
        reason: "They give opposite advice.",
        items: [
          { id: 1, title: "First title" },
          { id: 2, title: "Second title" },
        ],
      },
    ];

    assert.deepEqual(await topicDisagreements(instance, "reading"), wanted);

    const agent = await instance.sendWithToken(token, "GET", "/api/topics/reading");

    assert.deepEqual(
      z.object({ disagreements: z.unknown() }).parse(JSON.parse(agent.body)).disagreements,
      wanted,
    );
    assert.deepEqual(await topicDisagreements(instance, "empty"), []);
    assert.deepEqual(await topicDisagreements(instance, "other"), []);

    instance.database.exec("update digests set title = 'Renamed' where item_id = 1");
    assert.equal((await topicDisagreements(instance, "reading"))[0]?.items[0]?.title, "Renamed");
    instance.database.exec("update digests set title = 'First title' where item_id = 1");
  });

  it("shows at most 20, the last accepted first", async () => {
    seedTopics(instance, { 4: "Many" });
    seedDigested(
      instance,
      Array.from({ length: 22 }, (_, at) => ({ id: 100 + at, topic: 4 })),
    );
    instance.database.exec(
      `insert into disagreement_pins (low_item_id, high_item_id, low_digest, high_digest, reason, created_at)
       select id - 1, id, id - 1, id, 'They differ.', id from items where id between 101 and 121`,
    );

    assert.deepEqual(
      (await topicDisagreements(instance, "many")).map(({ items }) => items.map(({ id }) => id)),
      Array.from({ length: 20 }, (_, at) => [120 - at, 121 - at]),
    );
  });
});
