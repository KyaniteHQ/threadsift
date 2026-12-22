import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { z } from "zod";

import { savedLibrary } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { restoreLibrary } from "./restore-fixtures.ts";

const texts = (instance: Instance) =>
  instance.database
    .rows(z.object({ inputs: z.string() }), "select inputs from ai_tasks order by id")
    .map(({ inputs }) => inputs);

describe("a Restore of a zip whose tasks hold text", () => {
  it("inserts each task with no text", async (t) => {
    const from = await Instance.start();
    const into = await Instance.start();

    t.after(() => from.close());
    t.after(() => into.close());
    await from.setUp();
    await into.setUp();
    await savedLibrary(from, { inlineText: 1, fileText: 0 });
    from.database.exec(
      "insert into ai_tasks (kind, inputs, input_revision, executor, attempts, deadline, state, item_id) select 'digest', 'text in the zip', generation, 'http', 1, 0, 'done', item_id from digests",
    );
    from.database.exec(
      "update digests set task_id = (select id from ai_tasks where ai_tasks.item_id = digests.item_id)",
    );
    into.database.exec(
      "create trigger no_text before insert on ai_tasks when new.inputs <> '' begin select raise(abort, 'a restored task holds text'); end",
    );

    await restoreLibrary({ from, into });

    assert.ok(texts(from).length > 0);
    assert.deepEqual(
      texts(into),
      texts(from).map(() => ""),
    );
  });
});
