import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { ReactNode } from "react";
import { describe, it, onTestFinished, vi } from "vitest";

import { itemPath } from "../src/core/contract/item-path.ts";
import { NOTHING } from "../src/core/contract/nothing.ts";
import { LIBRARY_PATH } from "../web/src/base/address.ts";
import { POLL_MS } from "../web/src/base/poll-interval.ts";
import { putNote } from "../web/src/data/keeping-api.ts";
import { NoteBox } from "../web/src/reader/NoteBox.tsx";
import { useItemDetail } from "../web/src/reader/use-item-detail.ts";
import { DetailAhead } from "../web/src/store/DetailAhead.tsx";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { heldTimers } from "./held-timers.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { inLibrary } from "./library-frame.ts";
import { drawn, openOn, reactPage } from "./react-page.ts";
import { databaseNameOf } from "./session-fixtures.ts";
import { typeInto } from "./typing.ts";
import { until } from "./until.ts";

const { createElement } = await import("react");

type Shown = ReturnType<typeof useItemDetail>;

const copyOf = ({ state }: Shown) => (state.status === "ready" ? state.copy : state.status);

const reattributed = (instance: Instance, id: number, author: string) => {
  instance.database.exec("update items set author = ? where id = ?", author, id);
};

const noted = async (instance: Instance, id: number) => {
  const saved = await putNote(
    { item: id },
    { body: "A note.", revision: 0 },
    await databaseNameOf(instance),
  );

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
      const { state, actions } = (latest = useItemDetail(item, true));

      return state.status === "ready"
        ? createElement(NoteBox, {
            item: { id, shownTitle: null, normalizedUrl: "" },
            read: state.detail.note,
            saved: actions.noteSaved,
          })
        : null;
    }

    let address = LIBRARY_PATH;
    let moved: () => void = NOTHING;

    const now = () => ({ address, back: null, visit: 1 });
    const watch = (heard: () => void) => {
      moved = heard;

      return NOTHING;
    };
    const pressed = () => {
      address = itemPath(id);
      moved();
    };

    const ArrivingPage = ({ listed }: Readonly<{ listed: boolean }>) => [
      createElement(DetailAhead, {
        key: "ahead",
        route: { now, watch, openId: listed ? id : null, visit: 1 },
      }),
      listed ? createElement(Reader, { key: "reader" }) : null,
    ];

    const reader = inLibrary(name, createElement(Reader));
    const arriving = (listed: boolean) => inLibrary(name, createElement(ArrivingPage, { listed }));
    const draw = () => openOn(page, reader);
    const shown = () => {
      assert.ok(latest !== null);

      return latest;
    };
    const detail = () => {
      const { state } = shown();

      return state.status === "ready" ? state.detail : null;
    };

    const closedDuringSave = async (left: "at once" | "a moment later" = "at once") => {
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

      const pass = left === "at once" ? heldTimers() : null;

      await redraw(inLibrary(name, null));
      if (pass === null) await delay(10);

      return {
        reopen: async (node: ReactNode) => {
          await redraw(node);
          pass?.();
        },
        redraw,
        saves: held.resolve,
      };
    };

    return { instance, id, reader, arriving, pressed, closedDuringSave, draw, shown, detail };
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
      if (path === `/api/v1/items/${String(id)}`) reads += 1;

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

  it.each(["at once", "a moment later"] as const)(
    "shows the new Note when the Item is opened anew %s, while its save is still out",
    async (left) => {
      const { instance, id, reader, closedDuringSave, detail } = await opened();
      const { reopen, saves } = await closedDuringSave(left);

      await reopen(reader);
      await instance.detail(id);
      await drawn();
      saves();
      await until(() => detail() !== null);
      assert.equal(detail()?.note.body, "A note.");
    },
  );

  it("shows the new Note when another page leads back to the Item while its save is still out", async () => {
    vi.stubGlobal("requestAnimationFrame", (draw: () => void) => setTimeout(draw, 0));
    vi.stubGlobal("cancelAnimationFrame", clearTimeout);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    const { instance, id, arriving, pressed, closedDuringSave, detail } = await opened();
    const { reopen, redraw, saves } = await closedDuringSave();

    await reopen(arriving(false));
    pressed();
    await instance.detail(id);
    await drawn();
    await redraw(arriving(true));
    saves();
    await until(() => detail() !== null);
    assert.equal(detail()?.note.body, "A note.");
  });

  it("drops an answer that was read before the Note was saved", async () => {
    const { instance, id, draw, shown, detail } = await opened();
    const held = Promise.withResolvers<void>();
    let holding = false;

    fetchStandIn(async (path, init) => {
      const answer = await instance.request(path, init);

      if (holding && path === `/api/v1/items/${String(id)}`) {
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

  it("does not call an earlier copy current after an edit", async () => {
    const { instance, id, draw, shown, detail } = await opened();
    let failing = false;

    fetchStandIn((path, init) =>
      failing && path === `/api/v1/items/${String(id)}`
        ? Promise.reject(new TypeError("the answer was lost"))
        : instance.request(path, init),
    );

    const { close } = await draw();
    onTestFinished(close);

    await until(() => detail() !== null);
    failing = true;
    shown().actions.reload();
    await until(() => copyOf(shown()) === "earlier");

    const itemRevision = await noted(instance, id);

    shown().actions.noteSaved(itemRevision);
    await until(() => detail()?.revision === itemRevision);
    assert.equal(copyOf(shown()), "earlier");
    failing = false;
    shown().actions.noteSaved(itemRevision);
    await until(() => copyOf(shown()) === "current");
  });

  it("asks once for the Related Items that were picked, also when that read fails", async () => {
    const { instance, id, draw, shown, detail } = await opened();
    const asked: Array<string> = [];

    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    instance.database.script(
      `insert into jobs (kind, item_id, state, next_attempt_at, attempts, stale_requeues) values ('related_pick', ${String(id)}, 'queued', 99999999999999, 0, 0)`,
    );
    fetchStandIn((path, init) => {
      if (path.endsWith("/related-pick")) asked.push("pick");
      if (path !== `/api/v1/items/${String(id)}`) return instance.request(path, init);

      asked.push("detail");

      return asked.length > 1
        ? Promise.reject(new TypeError("the answer was lost"))
        : instance.request(path, init);
    });

    const { close } = await draw();
    onTestFinished(close);

    await until(() => detail()?.relatedPending === true);
    await until(() => vi.getTimerCount() > 0);
    instance.database.script(`delete from jobs where item_id = ${String(id)}`);
    vi.advanceTimersByTime(POLL_MS);
    await until(() => copyOf(shown()) === "earlier" && vi.getTimerCount() === 0);
    vi.advanceTimersByTime(POLL_MS);
    await drawn();
    await drawn();
    assert.deepEqual(asked, ["detail", "pick", "detail"]);
  });
});
