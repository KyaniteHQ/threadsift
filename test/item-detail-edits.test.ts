import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { DatabaseContext } from "../web/src/data/database-context.ts";
import { putNote } from "../web/src/data/keeping-api.ts";
import { sendNote } from "../web/src/reader/note-saves.ts";
import { useItemDetail } from "../web/src/reader/use-item-detail.ts";
import { LibraryStoreContext, useNewLibraryStore } from "../web/src/store/library-store.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { enter } from "./note-storage.ts";
import { DATABASE, openOn, reactPage } from "./react-page.ts";
import { databaseNameOf } from "./session-fixtures.ts";
import { until } from "./until.ts";

const { createElement } = await import("react");

type Shown = ReturnType<typeof useItemDetail>;

const CONTROLS = {
  forget: () => {},
  reloadList: () => {},
  reloadSearch: () => {},
  listed: true,
  confirm: () => Promise.resolve(true),
};

const reattributed = (instance: Instance, id: number, author: string) => {
  instance.database.exec("update items set author = ? where id = ?", author, id);
};

const noted = async (instance: Instance, id: number) => {
  const saved = await putNote(id, { body: "A note.", revision: 0 }, await databaseNameOf(instance));

  assert.ok(saved.kind === "saved");

  return saved.itemRevision;
};

describe("the open Item after an edit in its Reader", () => {
  const page = reactPage();

  async function opened() {
    const instance = await Instance.start();

    await instance.setUp();

    const name = await databaseNameOf(instance);
    const id = await paste(instance, "open", { title: "First", postText: "The first text." });
    const item = await instance.detail(id);
    let latest: Shown | null = null;

    function Probe() {
      latest = useItemDetail(item, CONTROLS);

      return null;
    }

    function Library() {
      const store = useNewLibraryStore();

      return createElement(LibraryStoreContext, { value: store }, createElement(Probe));
    }

    const draw = () =>
      openOn(
        page,
        createElement(DatabaseContext, { value: { ...DATABASE, name } }, createElement(Library)),
      );
    const shown = () => {
      assert.ok(latest !== null);

      return latest;
    };
    const detail = () => {
      const { state } = shown();

      return state.status === "ready" ? state.detail : null;
    };

    return { instance, id, item, name, draw, shown, detail };
  }

  it("reads the Item again when it changed elsewhere before the Note was saved", async () => {
    const { instance, id, draw, shown, detail } = await opened();

    fetchStandIn((path, init) => instance.request(path, init));

    const { close } = await draw();

    await until(() => detail() !== null);
    reattributed(instance, id, "Second");
    shown().actions.noteSaved(await noted(instance, id));
    await until(() => detail()?.author === "Second");
    await close();
    await instance.close();
  });

  it("does not read again when only the Note changed", async () => {
    const { instance, id, draw, shown, detail } = await opened();
    let reads = 0;

    fetchStandIn((path, init) => {
      if (path === `/api/items/${String(id)}`) reads += 1;

      return instance.request(path, init);
    });

    const { close } = await draw();

    await until(() => detail() !== null);

    const before = reads;
    const itemRevision = await noted(instance, id);

    shown().actions.noteSaved(itemRevision);
    await until(() => detail()?.revision === itemRevision);
    assert.equal(reads, before);
    await close();
    await instance.close();
  });

  it("reads again when the Item was opened anew and its answer is older than the Note saved before", async () => {
    const { instance, id, name, draw, detail } = await opened();
    const older = await instance.request(`/api/items/${String(id)}`, {});
    let first = true;

    fetchStandIn((path, init) => {
      if (path === `/api/items/${String(id)}` && first) {
        first = false;

        return Promise.resolve(older);
      }

      return instance.request(path, init);
    });

    await enter(name);
    await sendNote(name, id, { body: "A note.", revision: 0 });

    const { close } = await draw();

    await until(() => detail() !== null);
    assert.equal(detail()?.note.body, "A note.");
    await close();
    await instance.close();
  });

  it("drops an answer that was read before the Note was saved", async () => {
    const { instance, id, draw, shown, detail } = await opened();
    const held = Promise.withResolvers<void>();
    let holding = false;

    fetchStandIn(async (path, init) => {
      const answer = await instance.request(path, init);

      if (holding && path === `/api/items/${String(id)}`) {
        holding = false;
        await held.promise;
      }

      return answer;
    });

    const { close } = await draw();

    await until(() => detail() !== null);
    holding = true;
    shown().actions.reload();
    await until(() => !holding);

    const itemRevision = await noted(instance, id);

    shown().actions.noteSaved(itemRevision);
    held.resolve();
    await until(() => detail()?.note.body === "A note.");
    assert.equal(detail()?.revision, itemRevision);
    await close();
    await instance.close();
  });
});
