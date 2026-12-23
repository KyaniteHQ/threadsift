import assert from "node:assert/strict";
import { it } from "node:test";

import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { TARGETS } from "./reading-fixtures.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import {
  TODAY,
  beforeOlderWrite,
  emptyDay,
  filled,
  older,
  shelfAnswer,
  storedDays,
  swap,
} from "./shelf-fixtures.ts";

for (const target of TARGETS) {
  it(`${target.name} gives the library that a Restore put in place no pick and no swap of a request made before it`, async (t) => {
    const source = await Instance.start();

    t.after(() => source.close());
    await source.setUp();

    const [x = 0, y = 0] = await filled(source.core.db, TODAY, [{}, {}]);
    const zip = await exportedZip(source);
    const { instance, refresh } = await target(t);
    const { db } = instance.core;
    const untouched = { [x]: null, [y]: null };
    const restored = async () => {
      await filled(db, TODAY, []);
      await startedRestore(instance, zip);
      await restoredDone(instance);
    };

    await restored();
    await refresh();

    const library = instance.database.libraryName();
    const read = await beforeOlderWrite(t, db, restored, () => shelfAnswer(instance, { library }));

    assert.equal(read.status, 412);
    assert.deepEqual(await storedDays(db, TODAY), untouched);
    assert.equal(await emptyDay(db), null);
    await refresh();
    assert.equal(await older(instance), x);

    const shown = instance.database.libraryName();
    const press = () => swap(instance, { replaces: x, day: TODAY, library: shown });

    assert.equal(await beforeOlderWrite(t, db, restored, press), "library-changed");
    assert.deepEqual(await storedDays(db, TODAY), untouched);
    await refresh();
    assert.equal(await older(instance), x);
    assert.equal(await press(), "library-changed");
    assert.equal(await swap(instance, { replaces: x, day: TODAY }), y);
  });
}
