import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { z } from "zod";

import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, until } from "./library-fixtures.ts";
import { saveRecordingProvider } from "./sent-prompts.ts";

describe("the text of a model Provider's task", () => {
  it("reaches the Provider and is in no stored row, not even while the task runs", async (t) => {
    const instance = await Instance.start({ secretKey: SECRET_KEY });

    t.after(() => instance.close());
    await instance.setUp();
    instance.database.script(`
      create trigger no_text_on_insert before insert on ai_tasks when new.inputs <> ''
        begin select raise(abort, 'a task stored its text'); end;
      create trigger no_text_on_update before update on ai_tasks when new.inputs <> ''
        begin select raise(abort, 'a task stored its text'); end;`);

    const item = await paste(instance, "sent", {
      title: "Quasar lattice",
      postText: "A quasar lattice decoder in plain words.",
      noDigest: true,
    });
    const provider = await saveRecordingProvider(instance);

    t.after(() => provider.stop());

    const tasks = await until(
      "the Digest task ended",
      () =>
        instance.database.rows(
          z.object({ inputs: z.string(), state: z.string(), refusal: z.string().nullable() }),
          "select inputs, state, refusal from ai_tasks where item_id = ?",
          item,
        ),
      (rows) => rows.length > 0 && rows.every(({ state }) => state !== "running"),
    );

    assert.deepEqual(tasks[0], { inputs: "", state: "failed", refusal: "unreachable" });
    assert.match(provider.prompts()[0] ?? "", /quasar lattice decoder in plain words/u);
  });
});
