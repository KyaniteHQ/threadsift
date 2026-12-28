import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { Instance } from "./instance.ts";
import { mergesOf, readPage } from "./lost-highlight-fixtures.ts";
import { pasteTopics } from "./overview-gap-fixtures.ts";
import {
  answerOf,
  headsOf,
  itemsOf,
  proposeTopics,
  topicId,
  withLibrary,
} from "./topic-accept-fixtures.ts";
import type { Library } from "./topic-accept-fixtures.ts";
import { nextSweep } from "./weekly-claim-fixtures.ts";

async function applyingProposal(instance: Instance) {
  await pasteTopics(instance, { Survivor: ["moved-1", "moved-2"], Loser: ["left", "last"] });
  const proposal = proposeTopics(instance, ["Loser", "Survivor"], "applying");
  const loser = topicId(instance, "Loser");
  const survivor = topicId(instance, "Survivor");
  instance.database
    .script(`update merge_runs set moved = 2, revision = 1 where proposal_id = ${String(proposal)};
     insert into pins (kind, from_key, from_name, into_topic_id, created_at) values ('topic-merge', 'loser', 'Loser', ${String(survivor)}, 1);`);

  return { proposal, loser };
}

const unchanged = ({ instance, loser }: Library): void => {
  assert.equal(itemsOf(instance, loser), 3);
  assert.equal(instance.database.count("select count(*) as n from pins"), 0);
};

const acceptsAtOnce = async ({ instance, survivor, proposal }: Library): Promise<void> => {
  assert.deepEqual(await answerOf(instance, proposal), [200, { state: "done" }]);
  assert.equal(itemsOf(instance, survivor), 4);
};

describe("Accept of a Topic row hands back a failed first unit", () => {
  it("when the unit throws leaves the row open, and accepts at once after the cause is gone", () =>
    withLibrary(async (library) => {
      const { instance, proposal } = library;

      instance.database.script(
        "create trigger test_on_pin before insert on pins begin select raise(abort, 'the unit fails'); end;",
      );

      instance.expectFault();
      assert.deepEqual(await answerOf(instance, proposal), [500, { error: "Internal error" }]);

      assert.equal(
        instance.database.count("select count(*) as n from proposals where state = 'open'"),
        1,
      );
      unchanged(library);
      instance.database.script("drop trigger test_on_pin");
      await acceptsAtOnce(library);
    }));
});

describe("the sweep stage records failed Topic merge units", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("counts each run of the merges stage whose unit fails, shows the count on the Proposals page, and finishes once the cause is gone", async () => {
    const { proposal: second } = await applyingProposal(instance);
    instance.database.script(
      "create trigger test_on_pin before insert on pins begin select raise(abort, 'the unit fails'); end;",
    );

    const failedRuns = (): number =>
      instance.database.count(
        "select failed_runs as n from merge_runs where proposal_id = ?",
        second,
      );

    const failingSweep = async (runs: number): Promise<void> => {
      await assert.rejects(nextSweep(instance), /the unit fails/u);

      assert.equal(failedRuns(), runs);
    };

    await failingSweep(1);
    await failingSweep(2);
    await failingSweep(3);

    const page = await readPage(instance);

    assert.deepEqual(
      mergesOf(page).map(({ id, state, failedRuns: shown }) => [id, state, shown]),
      [[second, "applying", 3]],
    );
    instance.database.script("drop trigger test_on_pin");
    await nextSweep(instance);

    assert.deepEqual(headsOf(instance), [[second, "accepted"]]);
    assert.equal(instance.database.count("select count(*) as n from merge_runs"), 0);
  });
});
