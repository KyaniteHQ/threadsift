import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { reclaimedJob, pickedFor } from "./bot-task-fixtures.ts";
import { applied, step } from "./bot-task-lifecycle.ts";
import {
  ANSWERED_PICK,
  RETAGGED_PICK,
  jobRow,
  picksAnsweredBeforeDigestColumns,
  taskRow,
} from "./bot-task-rows.ts";
import { Instance } from "./instance.ts";

describe("the update that stores a Digest in columns keeps a Related pick that the Grok Bot answered before it", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ snapshot: picksAnsweredBeforeDigestColumns() });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  const settled = async ({ job }: Readonly<typeof ANSWERED_PICK>) => {
    const claimed = await reclaimedJob(instance, { id: job });

    assert.ok(claimed.kind === "related_pick");
    await applied(instance, claimed, await step(instance, claimed));
  };

  it("applies the saved answer, and not the answer to a pick whose source was sent with other Tags than it has", async () => {
    await settled(ANSWERED_PICK);
    await settled(RETAGGED_PICK);

    assert.deepEqual(pickedFor(instance, ANSWERED_PICK.library), [
      ANSWERED_PICK.library.candidates[0],
    ]);
    assert.deepEqual(pickedFor(instance, RETAGGED_PICK.library), []);
    assert.equal(jobRow(instance, ANSWERED_PICK.job).state, "done");
    assert.deepEqual(
      [ANSWERED_PICK, RETAGGED_PICK].map(({ task }) => taskRow(instance, task).state),
      ["done", "failed"],
    );
  });
});
