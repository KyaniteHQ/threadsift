import assert from "node:assert/strict";

import { beforeEach, describe, it } from "vitest";

import { Instance } from "./instance.ts";
import { enter } from "./note-storage.ts";
import { reactPage } from "./react-page.ts";
import { ReadingNetwork, openReader } from "./reading-tab.ts";

describe("a long page that the owner scrolls to its end", () => {
  const page = reactPage();

  beforeEach(() => {
    Object.assign(document, { fonts: { ready: Promise.resolve() } });
  });

  it("leaves the Item Read", async (t) => {
    const instance = await Instance.start();

    t.onTestFinished(() => instance.close());
    await instance.setUp();
    await enter(instance.database.libraryName());

    const network = new ReadingNetwork(t, instance);
    const reader = await openReader(page, instance);

    reader.scrollTo(100);
    reader.pause();
    await network.quiet();
    assert.deepEqual(await reader.stored(), { percent: 100, read: true });
    await reader.close();
  });
});
