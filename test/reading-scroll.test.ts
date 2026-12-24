import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { TestContext } from "node:test";

import { openingOf, rememberedItem } from "../web/src/remembered-item.ts";
import { Instance } from "./instance.ts";
import { enter } from "./note-storage.ts";
import { reactPage } from "./react-page.ts";
import { ReadingNetwork, openReader } from "./reading-tab.ts";

const UNREAD = { percent: null, read: false };

const OTHER_ITEM = 1000;

async function tab(t: TestContext) {
  const instance = await Instance.start();

  t.after(() => instance.close());
  await instance.setUp();
  await enter(instance.database.libraryName());

  return { instance, network: new ReadingNetwork(t, instance) };
}

describe("a Reader that the owner scrolls", () => {
  const page = reactPage();

  beforeEach(() => {
    Object.assign(document, { fonts: { ready: Promise.resolve() } });
  });

  it("stores no scroll that was made before a mark as unread and recorded after it", async (t) => {
    const { instance, network } = await tab(t);
    const reader = await openReader(page, instance, { read: true });

    reader.scrollTo(40);
    reader.mark(false);
    await network.quiet();
    reader.pause();
    await network.quiet();
    await reader.close();
    await network.quiet();
    assert.deepEqual(await reader.stored(), UNREAD);
  });

  it("stores neither the open record nor the waiting one after a mark as unread", async (t) => {
    const { instance, network } = await tab(t);
    const reader = await openReader(page, instance, { read: true });
    const release = network.holdNext();

    reader.scrollTo(20);
    reader.pause();
    reader.scrollTo(70);
    reader.pause();
    reader.mark(false);
    await reader.markStored();
    release();
    await network.quiet();
    await reader.close();
    await network.quiet();
    assert.deepEqual(await reader.stored(), UNREAD);
  });

  it("sends a refused percent again when the owner scrolls within it", async (t) => {
    const { instance, network } = await tab(t);
    const reader = await openReader(page, instance);

    network.refuseNext();
    reader.scrollTo(40);
    reader.pause();
    await network.quiet();
    assert.deepEqual(await reader.stored(), UNREAD);
    reader.scrollTo(40.1);
    reader.pause();
    await network.quiet();
    assert.deepEqual(await reader.stored(), { percent: 40, read: false });
    await reader.close();
  });

  it("makes its Item the one last read at the scroll, before the pause that stores it", async (t) => {
    const { instance } = await tab(t);
    const library = instance.database.libraryName();
    const reader = await openReader(page, instance);

    openingOf(library, OTHER_ITEM).acted();
    reader.scrollTo(40);
    assert.equal(rememberedItem(library), reader.id);
    await reader.close();
  });

  it("counts a short Item as read once its fonts arrive, without replacing what another tab read meanwhile", async (t) => {
    const { instance, network } = await tab(t);
    const library = instance.database.libraryName();
    const { promise, resolve } = Promise.withResolvers<void>();

    Object.assign(document, { fonts: { ready: promise } });

    const reader = await openReader(page, instance, { heightPx: 80 });

    openingOf(library, OTHER_ITEM).acted();
    resolve();
    await network.quiet();
    assert.deepEqual(await reader.stored(), { percent: 100, read: true });
    assert.equal(rememberedItem(library), OTHER_ITEM);
    await reader.close();
  });
});
