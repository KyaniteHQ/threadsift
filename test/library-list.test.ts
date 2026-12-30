import assert from "node:assert/strict";

import { describe, it, onTestFinished, vi } from "vitest";

import { LINK_OPENING_MS } from "../src/core/contract/request-waits.ts";
import { NavigateContext, RouteContext } from "../web/src/base/navigate-context.ts";
import { startRoute } from "../web/src/base/route-state.ts";
import { useRouting } from "../web/src/base/routing.ts";
import type { LibraryItems } from "../web/src/store/library-items.ts";
import { useLibraryStore } from "../web/src/store/library-store.ts";
import { useLibrary } from "../web/src/store/library.ts";
import { readFor } from "../web/src/store/list-state.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { Instance } from "./instance.ts";
import { inLibrary } from "./library-frame.ts";
import { readyOf } from "./list-fixtures.ts";
import { giveWindow, lastDrawn, openOn, reactPage } from "./react-page.ts";
import { opens } from "./reading-fixtures.ts";
import { databaseNameOf } from "./session-fixtures.ts";
import { seedTopicItems } from "./topic-fixtures.ts";
import { until } from "./until.ts";

const { createElement, useLayoutEffect } = await import("react");

const ITEMS = 60;
const LISTS = "/api/v1/items?";
const LINK = "https://example.com/new";
const PAGE = { title: "A new page", markdown: "Words of the page. ".repeat(40) };

type Library = ReturnType<typeof useLibrary>;
type Drawn = Readonly<{
  library: Library;
  items: LibraryItems;
  route: ReturnType<typeof useRouting>;
}>;

const { state: ENTERED } = startRoute({ address: "/?view=all", back: null, at: 0 });

function opensPage(init: RequestInit): RequestInit {
  if (init.method !== "POST" || typeof init.body !== "string") return init;

  return { ...init, body: init.body.replace(/\}$/u, `,"page":${JSON.stringify(PAGE)}}`) };
}

describe("the list of the Library", () => {
  const page = reactPage();

  async function opened() {
    const instance = await Instance.start();

    onTestFinished(() => instance.close());
    await instance.setUp();
    seedTopicItems(instance, { topicId: null, from: 1, items: ITEMS });
    giveWindow("history", { pushState: vi.fn<() => void>(), replaceState: vi.fn<() => void>() });

    const draws = vi.fn<(drawn: Drawn) => void>();
    let hold: Promise<void> | null = null;
    let failing = false;
    let waiting = 0;

    fetchStandIn(async (path, init) => {
      const answer = await instance.request(path, opensPage(init));

      if (!path.startsWith(LISTS)) return answer;
      if (failing) throw new TypeError("the answer was lost");
      if (hold !== null) {
        waiting += 1;
        await hold;
      }

      return answer;
    });

    function List({ route }: Readonly<{ route: Drawn["route"] }>) {
      const library = useLibrary("saved-newest");
      const { items } = useLibraryStore();

      useLayoutEffect(() => {
        draws({ library, items, route });
      });

      return null;
    }

    function Tab() {
      const route = useRouting(ENTERED);

      return createElement(
        NavigateContext,
        { value: route.navigate },
        createElement(RouteContext, { value: route }, createElement(List, { route })),
      );
    }

    const name = await databaseNameOf(instance);
    const { close } = await openOn(page, inLibrary(name, createElement(Tab)));
    onTestFinished(close);

    const library = () => lastDrawn(draws).library;
    const items = () => lastDrawn(draws).items;
    const rows = () => {
      const { list } = library();

      return list.status === "ready" ? list.items : [];
    };
    const more = () => {
      const { list } = library();

      return list.status === "ready" ? list.more : list.status;
    };

    await until(() => rows().length === 50, "the first page");

    return {
      instance,
      library,
      items,
      rows,
      more,
      navigate: (to: string) => {
        lastDrawn(draws).route.navigate(to);
      },
      holding: () => {
        const held = Promise.withResolvers<void>();

        hold = held.promise;
        waiting = 0;

        return {
          reached: () => until(() => waiting > 0, "a read that waits"),
          release: () => {
            hold = null;
            held.resolve();
          },
        };
      },
      fails: (fail: boolean) => {
        failing = fail;
      },
    };
  }

  it("keeps every loaded page in a new read, and drops an answer from before a change", async () => {
    const { instance, library, items, rows, holding } = await opened();

    library().more();
    await until(() => rows().length === ITEMS, "both pages");

    const { reached, release } = holding();

    items().reload();
    await reached();
    instance.database.exec("update items set author = ? where id = ?", "Later", 60);
    items().reload();
    release();
    await until(() => rows()[0]?.author === "Later", "the changed Item");
    assert.deepEqual(
      rows().map(({ id }) => id),
      Array.from({ length: ITEMS }, (_, at) => ITEMS - at),
    );
  });

  it("keeps its rows while other filters are read and when a new read fails", async () => {
    const { items, rows, more, navigate, holding, fails } = await opened();
    const before = rows();
    const { reached, release } = holding();

    navigate("/?view=all&source=x");
    await reached();
    assert.deepEqual(rows(), before);
    release();
    await until(() => rows().length === 0 && more() === "idle", "the filtered list");
    navigate("/?view=all");
    await until(() => rows().length === 50, "the whole list again");
    fails(true);
    items().reload();
    await until(() => more() === "reload-failed", "the failed read");
    assert.equal(rows().length, 50);
    fails(false);
    items().reload();
    await until(() => more() === "idle", "the read that worked");
  });

  it("puts a new link first at once, and keeps it when an older answer comes after it", async () => {
    const { library, rows, navigate, holding } = await opened();
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const { reached, release } = holding();

    navigate("/");
    await until(() => library().query.includes("to-read"), "the address of To read");
    await reached();

    const saved = await library().save({ kind: "paste", url: LINK });

    assert.equal(saved.kind, "item");
    assert.ok(timeout.mock.calls.some(([ms]) => ms > LINK_OPENING_MS));
    release();
    await until(() => readFor(library().list, library().query), "To read");
    assert.equal(rows()[0]?.originalUrl, LINK);

    const { loadedAt } = readyOf(library().list);
    const again = holding();

    await library().save({ kind: "paste", url: `${LINK}er` });
    await until(() => rows()[0]?.originalUrl === `${LINK}er`, "the row before the next read");
    assert.equal(readyOf(library().list).loadedAt, loadedAt);
    again.release();
    await until(() => readyOf(library().list).loadedAt > loadedAt, "the next read");
    assert.equal(rows()[0]?.originalUrl, `${LINK}er`);
  });

  it("does not make an opened Item new again with an older answer", async () => {
    const { instance, library, items, rows, holding } = await opened();
    const { reached, release } = holding();
    const { loadedAt } = readyOf(library().list);

    items().reload();
    await reached();
    await opens(instance, ITEMS);
    items().opened(ITEMS);
    release();
    await until(() => {
      const now = library().list;

      return now.status === "ready" && now.loadedAt > loadedAt;
    }, "the older answer");
    assert.equal(rows()[0]?.opened, true);
  });

  it("keeps an Item opened from To read in its place until the next read", async () => {
    const { instance, library, items, rows, navigate, more } = await opened();

    navigate("/");
    await until(() => library().query.includes("to-read") && more() === "idle", "To read");
    await opens(instance, ITEMS);
    items().opened(ITEMS);
    await until(() => rows()[0]?.opened === true, "the opened row");
    assert.equal(rows()[0]?.id, ITEMS);
    items().reload();
    await until(() => rows()[0]?.id === ITEMS - 1, "the next read");
  });
});
