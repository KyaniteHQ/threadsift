import assert from "node:assert/strict";

import { beforeEach, describe, it, onTestFinished } from "vitest";

import { Instance } from "./instance.ts";
import { enter } from "./library-storage.ts";
import { reactPage } from "./react-page.ts";
import { ReadingNetwork, openReader } from "./reading-tab.ts";

describe("a long page that the owner scrolls", () => {
  const page = reactPage();

  beforeEach(() => {
    Object.assign(document, { fonts: { ready: Promise.resolve() } });
  });

  it("leaves the Item Read when it reached the end", async (t) => {
    const instance = await Instance.start();

    t.onTestFinished(() => instance.close());
    await instance.setUp();
    await enter(instance.database.libraryName());

    const network = new ReadingNetwork(instance);
    const reader = await openReader(page, instance);
    onTestFinished(() => reader.close());

    reader.scrollTo(100);
    reader.pause();
    await network.quiet();
    assert.deepEqual(await reader.stored(), { percent: 100, read: true });
  });

  it("keeps the place the owner left it at, also when an earlier one still waits to be sent", async (t) => {
    const instance = await Instance.start();

    t.onTestFinished(() => instance.close());
    await instance.setUp();
    await enter(instance.database.libraryName());

    const network = new ReadingNetwork(instance);
    const reader = await openReader(page, instance);

    for (const percent of [40, 60]) {
      reader.scrollTo(percent);
      reader.pause();
    }

    reader.scrollTo(50);
    await reader.close();
    await network.quiet();
    assert.deepEqual(await reader.stored(), { percent: 50, read: false });
  });
});
