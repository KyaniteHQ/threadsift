import assert from "node:assert/strict";

import { describe, it } from "vitest";
import { z } from "zod";

import { sendReject } from "../web/src/data/proposals-api.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { proposeTopics } from "./topic-accept-fixtures.ts";

const StateSchema = z.object({ state: z.string() });

describe("the request of the Reject button", () => {
  it("stores the rejection through the Reject route", async (t) => {
    const instance = await Instance.start();

    t.onTestFinished(() => instance.close());
    await instance.setUp();
    await paste(instance, "one", { title: "One", topic: "Reading" });
    await paste(instance, "two", { title: "Two", topic: "Readings" });

    const proposal = proposeTopics(instance, ["Reading", "Readings"]);

    fetchStandIn((path, init) => instance.request(path, init));

    assert.equal(await sendReject(proposal, instance.database.libraryName()), "rejected");
    assert.deepEqual(instance.database.rows(StateSchema, "select state from proposals"), [
      { state: "rejected" },
    ]);
  });
});
