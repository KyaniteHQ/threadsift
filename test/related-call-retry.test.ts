import assert from "node:assert/strict";
import { it } from "node:test";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { Slots } from "../src/targets/node/slots.ts";
import { openJobOfKind, reclaimedJob } from "./bot-task-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, until } from "./library-fixtures.ts";
import { WaitingCli } from "./related-call-cli.ts";
import { saveRecordingProvider } from "./sent-prompts.ts";

for (const lost of [true, false]) {
  it(`a replacement Related pick retries after ${lost ? "a lost insert reply" : "an aborted insert"} and stops after the Provider answers 500`, async (t) => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });
    t.after(() => instance.close());
    await instance.setUp();
    const itemId = await paste(instance, "alpha", { title: "Alpha orchard", tags: ["garden"] });
    await paste(instance, "beta", { title: "Beta orchard", tags: ["garden"] });
    const provider = await saveRecordingProvider(instance, 500);
    t.after(() => provider.stop());
    const job = await openJobOfKind(instance, { kind: "related_pick", itemId });
    const db = instance.database;
    db.exec("update jobs set single_call='unspent' where id=?", job.id);
    if (lost) {
      const database = instance.core.db;
      const batch = database.batch.bind(database);
      const wrapper = t.mock.method(
        database,
        "batch",
        async (...args: Parameters<typeof batch>) => {
          const result = await batch(...args);
          if (db.rowCount("ai_tasks", "job_id=? and state='running'", job.id) === 1) {
            wrapper.mock.restore();
            throw new Error("lost admission reply");
          }
          return result;
        },
      );
    } else {
      db.exec(
        "create trigger block_pick before insert on ai_tasks when new.kind='related_pick' begin select raise(abort,'admission interrupted'); end",
      );
    }
    const before = provider.prompts().length;
    await executeClaimed(instance.core, { ...job, singleCall: "unspent" });
    assert.equal(
      db.rowCount("jobs", "id=? and state='queued' and single_call='unspent'", job.id),
      1,
    );
    assert.equal(provider.prompts().length, before);
    if (!lost) db.exec("drop trigger block_pick");
    assert.equal(db.rowCount("ai_tasks", "job_id=? and state='failed'", job.id), lost ? 1 : 0);
    await executeClaimed(instance.core, await reclaimedJob(instance, job));
    assert.equal(db.rowCount("jobs", "id=? and state='done' and single_call='spent'", job.id), 1);
    assert.equal(provider.prompts().length, before + 1);
    assert.equal(
      db.rowCount(
        "ai_tasks",
        "job_id=? and state='failed' and refusal='provider-busy' and status=500",
        job.id,
      ),
      1,
    );
  });
}

for (const blocked of [false, true]) {
  it(`a CLI slot wait ends before sending and the retry sends ${blocked ? "nothing if both refunds fail" : "one request after a refund"}`, async (t) => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });
    t.after(() => instance.close());
    await instance.setUp();
    const itemId = await paste(instance, "alpha", { title: "Alpha orchard", tags: ["garden"] });
    await paste(instance, "beta", { title: "Beta orchard", tags: ["garden"] });
    const db = instance.database;
    db.exec("insert into settings (id,provider,cli_choice) values (1,'codex','cli-defaults')");
    const job = await openJobOfKind(instance, { kind: "related_pick", itemId });
    db.exec("update jobs set single_call='unspent' where id=?", job.id);
    if (blocked) {
      db.exec(
        "create trigger no_refund before update of single_call on jobs when new.single_call='unspent' begin select raise(abort,'refund interrupted'); end",
      );
    }
    const slots = new Slots(1);
    const release = await slots.acquire(new AbortController().signal);
    assert.ok(release);
    const runner = new WaitingCli(slots);
    const ports = { ...instance.core, ai: { ...instance.core.ai, cli: [runner] } };
    const running = executeClaimed(ports, { ...job, singleCall: "unspent" });
    try {
      await until(
        "the CLI task is running",
        () => db.rowCount("ai_tasks", "job_id=? and state='running'", job.id),
        (count) => count === 1,
      );
    } finally {
      runner.stop();
      release();
      await running;
    }
    assert.equal(
      db.rowCount(
        "jobs",
        "id=? and state='queued' and single_call=?",
        job.id,
        blocked ? "spent" : "unspent",
      ),
      1,
    );
    if (blocked) db.exec("drop trigger no_refund");
    else assert.equal(db.rowCount("ai_tasks", "job_id=? and state='failed'", job.id), 1);
    const provider = await saveRecordingProvider(instance);
    t.after(() => provider.stop());
    await executeClaimed(instance.core, await reclaimedJob(instance, job));
    assert.equal(provider.prompts().length, blocked ? 0 : 1);
    assert.equal(db.rowCount("jobs", "id=? and state='done' and single_call='spent'", job.id), 1);
  });
}
