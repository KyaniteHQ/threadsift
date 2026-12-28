import assert from "node:assert/strict";

import { afterEach, beforeAll, beforeEach, describe, it, onTestFinished } from "vitest";
import type { TestContext } from "vitest";

import { DatabaseContext } from "../web/src/data/database-context.ts";
import type { LibraryDatabase } from "../web/src/data/database-context.ts";
import { useRestore } from "../web/src/settings/use-restore.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { answering } from "./hook-page.ts";
import { Instance } from "./instance.ts";
import { until as eventually } from "./library-fixtures.ts";
import { DATABASE, openOn, reactPage } from "./react-page.ts";
import { restoreStatus, settledRestore } from "./restore-fixtures.ts";
import { databaseNameOf } from "./session-fixtures.ts";
import { until } from "./until.ts";

const { createElement } = await import("react");

const SCREEN_DEADLINE_MS = 30_000;

const shownDone = (flow: () => ReturnType<typeof useRestore>) =>
  eventually(
    "the screen shows the finished Restore",
    () => flow().view?.state,
    (state) => state === "done",
    SCREEN_DEADLINE_MS,
  );

describe("the Restore that Settings shows", () => {
  const page = reactPage();
  let zip: File;
  let instance: Instance;

  beforeAll(async () => {
    const source = await Instance.start();

    try {
      await source.setUp();
      zip = new File([Uint8Array.from(await exportedZip(source))], "library.zip");
    } finally {
      await source.close();
    }
  });

  beforeEach(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterEach(() => instance.close());

  async function settings() {
    const database: LibraryDatabase = {
      ...DATABASE,
      name: await databaseNameOf(instance),
      adopt: (_, publish) => Promise.resolve(publish(() => true)),
    };
    let latest: ReturnType<typeof useRestore> | null = null;

    function Probe() {
      latest = useRestore();

      return null;
    }

    const { close } = await openOn(
      page,
      createElement(DatabaseContext, { value: database }, createElement(Probe)),
    );
    const flow = () => {
      assert.ok(latest !== null);

      return latest;
    };

    await until(() => flow().view !== null);

    return { flow, close };
  }

  it("still shows an upload as running after the owner left Settings and came back, and then its Restore", async (t: TestContext) => {
    const held = Promise.withResolvers<void>();
    let sending = false;

    answering(t, async (path, init) => {
      if (path.includes("/parts/")) {
        sending = true;
        await held.promise;
      }

      return instance.request(path, init);
    });

    const first = await settings();

    first.flow().choose(zip);
    await until(() => sending);
    await first.close();

    const second = await settings();
    onTestFinished(() => second.close());

    assert.equal(second.flow().acting, "choose");
    assert.deepEqual(second.flow().progress, { kind: "sending", sent: 0, parts: 1 });

    held.resolve();
    await shownDone(second.flow);
    assert.deepEqual([second.flow().acting, second.flow().result], [null, null]);
  });

  it("follows a Restore whose start and next status got no answer", async (t: TestContext) => {
    let losing = 0;

    answering(t, async (path, init) => {
      const answer = await instance.request(path, init);

      if (path.endsWith("/start")) losing = 2;
      if (losing === 0) return answer;

      losing -= 1;
      throw new TypeError("the answer was lost");
    });

    const { flow, close } = await settings();
    onTestFinished(close);

    flow().choose(zip);
    await until(() => flow().result !== null);
    await settledRestore(instance, ["done"]);
    assert.equal((await restoreStatus(instance)).state, "done");
    await shownDone(flow);
  });
});
