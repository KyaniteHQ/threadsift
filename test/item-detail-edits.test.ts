import assert from "node:assert/strict";

import { describe, it, onTestFinished } from "vitest";

import { putNote } from "../web/src/data/keeping-api.ts";
import { NoteBox } from "../web/src/reader/NoteBox.tsx";
import { useItemDetail } from "../web/src/reader/use-item-detail.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { inLibrary } from "./library-frame.ts";
import { drawn, openOn, reactPage } from "./react-page.ts";
import { databaseNameOf } from "./session-fixtures.ts";
import { typeInto } from "./typing.ts";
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

    onTestFinished(() => instance.close());
    await instance.setUp();

    const name = await databaseNameOf(instance);
    const id = await paste(instance, "open", { title: "First", postText: "The first text." });
    const item = await instance.detail(id);
    let latest: Shown | null = null;

    function Reader() {
      const { state, actions } = (latest = useItemDetail(item, CONTROLS));

      return state.status === "ready"
        ? createElement(NoteBox, {
            itemId: id,
            read: state.detail.note,
            saved: actions.noteSaved,
          })
        : null;
    }

    const reader = inLibrary(name, createElement(Reader));
    const draw = () => openOn(page, reader);
    const shown = () => {
      assert.ok(latest !== null);

      return latest;
    };
    const detail = () => {
      const { state } = shown();

      return state.status === "ready" ? state.detail : null;
    };

    return { instance, id, reader, closed: inLibrary(name, null), draw, shown, detail };
  }

  it("reads the Item again when it changed elsewhere before the Note was saved", async () => {
    const { instance, id, draw, shown, detail } = await opened();

    fetchStandIn((path, init) => instance.request(path, init));

    const { close } = await draw();
    onTestFinished(close);

    await until(() => detail() !== null);
    reattributed(instance, id, "Second");
    shown().actions.noteSaved(await noted(instance, id));
    await until(() => detail()?.author === "Second");
  });

  it("does not read again when only the Note changed", async () => {
    const { instance, id, draw, shown, detail } = await opened();
    let reads = 0;

    fetchStandIn((path, init) => {
      if (path === `/api/items/${String(id)}`) reads += 1;

      return instance.request(path, init);
    });

    const { close } = await draw();
    onTestFinished(close);

    await until(() => detail() !== null);

    const before = reads;
    const itemRevision = await noted(instance, id);

    shown().actions.noteSaved(itemRevision);
    await until(() => detail()?.revision === itemRevision);
    assert.equal(reads, before);
  });

  it("shows the new Note when the Item is opened anew while its save is still out", async () => {
    const { instance, id, reader, closed, draw, detail } = await opened();
    const held = Promise.withResolvers<void>();

    fetchStandIn(async (path, init) => {
      if (path.endsWith("/note")) await held.promise;

      return instance.request(path, init);
    });

    const { draw: redraw, close } = await draw();
    onTestFinished(close);

    await until(() => page.querySelector("textarea") !== null);

    const field = page.querySelector("textarea");

    assert.ok(field !== null);
    typeInto(field, "A note.");
    await until(() => page.querySelector("button") !== null);
    page.querySelector("button")?.dispatchEvent(new window.Event("click", { bubbles: true }));
    await redraw(closed);
    await redraw(reader);
    await instance.detail(id);
    await drawn();
    held.resolve();
    await until(() => detail() !== null);
    assert.equal(detail()?.note.body, "A note.");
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
    onTestFinished(close);

    await until(() => detail() !== null);
    holding = true;
    shown().actions.reload();
    await until(() => !holding);

    const itemRevision = await noted(instance, id);

    shown().actions.noteSaved(itemRevision);
    held.resolve();
    await until(() => detail()?.note.body === "A note.");
    assert.equal(detail()?.revision, itemRevision);
  });
});
