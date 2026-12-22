import assert from "node:assert/strict";
import { it } from "node:test";
import type { TestContext } from "node:test";

import { is } from "drizzle-orm";
import { SQLiteInsertBase } from "drizzle-orm/sqlite-core";
import { assert as checkProperty, asyncProperty, constantFrom } from "fast-check";

import { abandonRunning, executeClaimed } from "../src/core/compose/jobs.ts";
import { claimedBotJob, openJobOfKind, reclaimedJob } from "./bot-task-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { saveRecordingProvider } from "./sent-prompts.ts";

function interrupt(t: TestContext, instance: Instance, fault: string) {
  const db = instance.core.db;
  const batch = db.batch.bind(db);
  let cleaning = 0;
  const wrapper = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    if (cleaning > 0) {
      cleaning--;
      throw new Error("failed recovery");
    }
    if (
      !args[0].some(
        (q) => is(q, SQLiteInsertBase) && q.toSQL().sql.startsWith('insert into "ai_tasks"'),
      )
    ) {
      return batch(...args);
    }
    if (fault !== "rollback") await batch(...args);
    if (fault === "failed refund") cleaning = 2;
    throw new Error("insert interrupted");
  });
  return () => {
    wrapper.mock.restore();
  };
}

it("a replacement Related pick makes at most one request across failed writes and a new claim", async (t) => {
  const instance = await Instance.start({ secretKey: SECRET_KEY });
  t.after(() => instance.close());
  await instance.setUp();
  const itemId = await paste(instance, "alpha", { title: "Alpha orchard", tags: ["garden"] });
  await paste(instance, "beta", { title: "Beta orchard", tags: ["garden"] });
  const provider = await saveRecordingProvider(instance, 500);
  t.after(() => provider.stop());
  const db = instance.database;
  const fault = constantFrom("rollback", "lost reply", "failed refund");
  const resume = constantFrom("restart", "expired lease");
  await checkProperty(
    asyncProperty(fault, resume, async (failure, recovery) => {
      const before = provider.prompts().length;
      const job = await openJobOfKind(instance, { kind: "related_pick", itemId });
      db.exec("update jobs set single_call='unspent' where id=?", job.id);
      const restore = interrupt(t, instance, failure);
      try {
        await executeClaimed(instance.core, { ...job, singleCall: "unspent" });
      } finally {
        restore();
      }
      assert.equal(provider.prompts().length, before);
      const spent = failure === "failed refund";
      const claimed = await reclaimedJob(instance, job);
      assert.equal(claimed.singleCall, spent ? "spent" : "unspent");
      if (recovery === "restart") await abandonRunning(instance.core.db);
      else db.exec("update jobs set claim_expires=0 where id=?", job.id);
      const newer = await claimedBotJob(instance, job.id);
      assert.equal(newer.attempts, claimed.attempts + 1);
      await executeClaimed(instance.core, claimed);
      assert.equal(provider.prompts().length, before);
      await executeClaimed(instance.core, newer);
      assert.equal(provider.prompts().length, before + (spent ? 0 : 1));
      assert.equal(db.rowCount("jobs", "id=? and state='done' and single_call='spent'", job.id), 1);
    }),
    { seed: 20_261_222, numRuns: 12 },
  );
});
