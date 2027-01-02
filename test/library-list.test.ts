import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { describe, it, onTestFinished, vi } from "vitest";

import { LINK_OPENING_MS } from "../src/core/contract/request-waits.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { READ_DEADLINE_MS } from "../web/src/base/calls.ts";
import { NavigateContext, RouteContext } from "../web/src/base/navigate-context.ts";
import { startRoute } from "../web/src/base/route-state.ts";
import { useRouting } from "../web/src/base/routing.ts";
import { useWaitingLinks } from "../web/src/library/use-waiting-links.ts";
import { WAITING_LINKS } from "../web/src/library/waiting-text.ts";
import type { LibraryItems } from "../web/src/store/library-items.ts";
import { useLibraryStore } from "../web/src/store/library-store.ts";
import { useLibrary } from "../web/src/store/library.ts";
import { readFor } from "../web/src/store/list-state.ts";
import { keepWaitingLink } from "../web/src/store/queries.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { heldTimers } from "./held-timers.ts";
import { Instance } from "./instance.ts";
import { inLibrary } from "./library-frame.ts";
import { readyOf } from "./list-fixtures.ts";
import { drawn, giveWindow, lastDrawn, openOn, reactPage } from "./react-page.ts";
import { opens } from "./reading-fixtures.ts";
import { databaseNameOf } from "./session-fixtures.ts";
import { shownTexts } from "./shown-messages.ts";
import { seedTopicItems } from "./topic-fixtures.ts";
import { until } from "./until.ts";
import { numberedLink, waitingFrom } from "./waiting-fixtures.ts";

const { createElement, useLayoutEffect } = await import("react");

const ITEMS = 60;
const READS = ["/api/v1/items?", "/api/waiting-links"];
const LINK = "https://example.com/new";
const PAGE = { title: "A new page", markdown: "Words of the page. ".repeat(40) };

type Library = ReturnType<typeof useLibrary>;
type Drawn = Readonly<{
  library: Library;
  items: LibraryItems;
  waiting: ReturnType<typeof useWaitingLinks>;
  route: ReturnType<typeof useRouting>;
}>;

const { state: ENTERED } = startRoute({ address: "/", back: null, at: 0 });

const isRead = ({ list, query }: Library) => readFor(list, query);

const waits = (link: string) =>
  `insert into waiting_links (normalized_url, typed_url, state, next_try_at) values ('${link}', '${link}', 'unopened', 99999999999999)`;

function seenAgain(): void {
  document.dispatchEvent(new window.Event("visibilitychange", { bubbles: true }));
}

function opensPage(init: RequestInit): RequestInit {
  if (init.method !== "POST" || typeof init.body !== "string") return init;

  return { ...init, body: init.body.replace(/\}$/u, `,"page":${JSON.stringify(PAGE)}}`) };
}

describe("the list of the Library", () => {
  const page = reactPage();

  async function opened({
    count = ITEMS,
    loads = true,
    seed = "",
  }: Readonly<{ count?: number; loads?: boolean; seed?: string }> = {}) {
    const instance = await Instance.start();

    onTestFinished(() => instance.close());
    await instance.setUp();
    seedTopicItems(instance, { topicId: null, from: 1, items: count });
    instance.database.script(seed);
    giveWindow("history", { pushState: vi.fn<() => void>(), replaceState: vi.fn<() => void>() });

    const draws = vi.fn<(drawn: Drawn) => void>();
    let hold: Readonly<{ method: string; until: Promise<void> }> | null = null;
    let failing = !loads;
    let waiting = 0;
    const asked: Array<string> = [];
    const signals: Array<RequestInit["signal"]> = [];

    const pasted: Array<RequestInit["signal"]> = [];

    fetchStandIn(async (path, init) => {
      const reads = init.method === "GET" && READS.some((read) => path.startsWith(read));

      if (reads) {
        asked.push(path);
        signals.push(init.signal);
      }
      if (init.method === "POST") pasted.push(init.signal);

      const answer = await instance.request(path, opensPage(init));

      if (hold !== null && (reads || init.method === "POST") && hold.method === init.method) {
        waiting += 1;
        await hold.until;
      }
      if (reads && failing) throw new TypeError("the answer was lost");

      return answer;
    });

    function List({ route }: Readonly<{ route: Drawn["route"] }>) {
      const library = useLibrary("saved-newest");
      const { items } = useLibraryStore();
      const waitingLinks = useWaitingLinks();

      useLayoutEffect(() => {
        draws({ library, items, waiting: waitingLinks, route });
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

    await until(() => (loads ? rows().length === 50 : more() === "failed"), "the first answer");

    return {
      instance,
      library,
      items,
      rows,
      more,
      timesAsked: (part: string) => asked.filter((path) => path.includes(part)).length,
      signals,
      pasted,
      close,
      waiting: () => lastDrawn(draws).waiting,
      navigate: (to: string) => {
        lastDrawn(draws).route.navigate(to);
      },
      holding: (method = "GET") => {
        const held = Promise.withResolvers<void>();

        hold = { method, until: held.promise };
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

  it("keeps every loaded page in a new read, and reads again after an answer from before a change", async () => {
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

  it("lets a running read end while Items settle, and then reads once more", async () => {
    const { instance, items, rows, timesAsked, signals, holding } = await opened();
    const before = timesAsked("/api/v1/items?");
    const { reached, release } = holding();

    items().reload();
    await reached();
    instance.database.exec("update items set author = ? where id = ?", "Later", ITEMS);
    items().reload();
    items().reload();
    assert.equal(signals.at(-1)?.aborted, false);
    release();
    await until(() => rows()[0]?.author === "Later", "the changed Item");
    await drawn();
    assert.equal(timesAsked("/api/v1/items?"), before + 2);
  });

  it("loads the next page before the read that is owed", async () => {
    const { library, items, rows, timesAsked, holding } = await opened();
    const older = holding();

    items().reload();
    await older.reached();
    library().more();
    await drawn();
    items().reload();
    older.release();

    const next = holding();

    await next.reached();
    assert.equal(timesAsked("cursor"), 1);
    next.release();
    await until(() => rows().length === ITEMS, "the next page");
  });

  it("keeps its rows while other filters are read and when a new read fails", async () => {
    const { items, rows, more, navigate, holding, fails } = await opened();
    const before = rows();
    const { reached, release } = holding();

    navigate("/?source=x");
    await reached();
    assert.deepEqual(rows(), before);
    release();
    await until(() => rows().length === 0 && more() === "idle", "the filtered list");
    navigate("/");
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
    const { library, rows, pasted, navigate, holding } = await opened();
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const { reached, release } = holding();

    navigate("/?view=to-read");
    await until(() => library().query.includes("to-read"), "the address of To read");
    await reached();

    const saved = await library().save({ kind: "paste", url: LINK });

    assert.equal(saved.kind, "item");

    const deadline = timeout.mock.results.findIndex(({ value }) => value === pasted[0]);

    assert.equal(timeout.mock.calls[deadline]?.[0], LINK_OPENING_MS + READ_DEADLINE_MS);
    release();
    await until(() => isRead(library()), "To read");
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
    const { instance, library, items, rows, navigate } = await opened();

    navigate("/?view=to-read");
    await until(() => library().query.includes("to-read") && isRead(library()), "To read");
    await opens(instance, ITEMS);
    items().opened(ITEMS);
    await until(() => rows()[0]?.opened === true, "the opened row");
    assert.equal(rows()[0]?.id, ITEMS);
    items().reload();
    await until(() => rows()[0]?.id === ITEMS - 1, "the next read");
  });

  it("keeps the last loaded row when new links came in front of two full pages", async () => {
    const { library, items, rows, instance } = await opened({ count: 100 });

    library().more();
    await until(() => rows().length === 100, "both pages");
    seedTopicItems(instance, { topicId: null, from: 101, items: 3 });
    items().reload();
    await until(() => rows()[0]?.id === 103, "the new links");
    assert.equal(rows().at(-1)?.id, 1);
  });

  it("reads again when the tab is seen while an older read still runs", async () => {
    const { instance, items, rows, holding } = await opened();
    const { reached, release } = holding();

    items().reload();
    await reached();
    instance.database.exec("update items set author = ? where id = ?", "Later", ITEMS);
    seenAgain();
    release();
    await until(() => rows()[0]?.author === "Later", "the changed Item");
  });

  it("stays failed while a tab that is seen again reads its first page", async () => {
    const { more, waiting, holding, fails } = await opened({ loads: false });
    const { reached, release } = holding();

    await until(() => waiting().failed, "the unread Waiting links");
    fails(false);
    seenAgain();
    waiting().reload();
    await reached();
    await drawn();
    assert.equal(more(), "failed");
    assert.equal(waiting().failed, true);
    release();
    await until(() => more() === "idle" && !waiting().failed, "the first page");
  });

  it("keeps offering the next page that failed while the list is read again", async () => {
    const { library, items, more, holding, fails } = await opened();

    fails(true);
    library().more();
    await until(() => more() === "failed", "the failed page");
    fails(false);

    const { reached, release } = holding();

    items().reload();
    await reached();
    await drawn();
    assert.equal(more(), "failed");
    release();
    await until(() => more() === "idle", "the new read");
  });

  it("loads the next page after a running read, but not once that read failed", async () => {
    const { library, items, rows, more, timesAsked, holding, fails } = await opened();
    const first = holding();

    items().reload();
    await first.reached();
    fails(true);
    assert.equal(library().more(), true);
    await until(() => more() === "loading", "the note that it loads");
    first.release();
    await until(() => more() === "reload-failed", "the failed read");
    await drawn();
    assert.equal(timesAsked("cursor"), 0);
    fails(false);

    const second = holding();

    items().reload();
    await second.reached();
    library().more();
    second.release();
    await until(() => rows().length === ITEMS, "the next page");
  });

  it("asks for no next page when the list was left while it waited", async () => {
    const { library, items, timesAsked, navigate, close, holding } = await opened();
    const first = holding();

    items().reload();
    await first.reached();
    library().more();
    navigate("/?source=other");
    await until(() => library().query.includes("other"), "the other address");
    first.release();
    await until(() => isRead(library()), "the other list");

    const second = holding();

    items().reload();
    await second.reached();
    library().more();
    await close();
    second.release();
    await delay(50);
    assert.equal(timesAsked("cursor"), 0);
  });

  it("keeps the newer status of an Item when an older read answers at the same revision", async () => {
    const { instance, library, items, rows, holding } = await opened();
    const { reached, release } = holding();
    const { loadedAt } = readyOf(library().list);

    items().reload();
    await reached();
    instance.database.script(
      `insert into jobs (kind, item_id, state, next_attempt_at, attempts, stale_requeues) values ('digest', ${String(ITEMS)}, 'queued', 99999999999999, 0, 0)`,
    );
    await items().confirm(ITEMS);
    await until(() => rows()[0]?.status === "processing", "the newer status");
    release();
    await until(() => readyOf(library().list).loadedAt > loadedAt, "the older answer");
    assert.equal(rows()[0]?.status, "processing");
  });

  it("drops a row from a filtered list when its Tag is gone", async () => {
    const { instance, library, items, rows, navigate } = await opened({
      seed: `insert into tags (id, key, name) values (900, 'decoder', 'decoder');
        insert into item_tags (item_id, tag_id) values (${String(ITEMS)}, 900), (1, 900);`,
    });

    navigate("/?tag=decoder");
    await until(() => library().query.includes("decoder") && isRead(library()), "the Tag");
    assert.equal(rows().length, 2);
    instance.database.script(`delete from item_tags where item_id = ${String(ITEMS)}`);
    await items().confirm(ITEMS);
    await until(() => rows().length === 1, "the list without the row");
  });

  it("starts over with the whole library, without the search, the filters and the view", async () => {
    const { library, rows, navigate } = await opened();

    navigate("/?view=to-read&source=x&q=late");
    await until(() => isRead(library()) && rows().length === 0, "the search");
    library().search("later");
    await until(() => library().searchText === "later", "the typed search");

    const pass = heldTimers();

    library().startOver();
    await until(() => library().searchText === "", "the empty search field");
    pass();
    await until(() => isRead(library()) && rows().length === 50, "the whole library");
    assert.equal(library().query, "?view=all&sort=saved-newest");
  });

  it("keeps the newer status of an Item when a link that was sent earlier answers", async () => {
    const { instance, library, items, rows, holding } = await opened();
    const paste = holding("POST");
    const saving = library().save({ kind: "paste", url: String(rows()[0]?.originalUrl) });

    await paste.reached();
    await items().confirm(ITEMS);
    await until(() => rows()[0]?.status === "processing", "the status with the new job");
    instance.database.script(`delete from jobs where item_id = ${String(ITEMS)}`);
    await items().confirm(ITEMS);
    await until(() => rows()[0]?.status === "ready", "the newer status");
    paste.release();

    const { reached, release } = holding();

    await saving;
    await reached();
    assert.equal(rows()[0]?.status, "ready");
    release();
  });

  it("reads a list again that was left and opened again at once", async () => {
    const { instance, library, rows, navigate } = await opened();

    const pass = heldTimers();

    navigate("/?source=reddit");
    await until(() => library().query.includes("reddit"), "the other address");
    instance.database.exec("update items set author = 'Second' where id = ?", ITEMS);
    navigate("/");
    await until(() => !library().query.includes("reddit"), "the first address");
    await drawn();
    pass();
    await until(() => isRead(library()) && rows()[0]?.author === "Second", "a new read");
  });

  it("does not read the list again when a removal replaces a poll of the Waiting links", async () => {
    const url = "https://late.test/page";
    const later = "https://late.test/later";

    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });

    const { instance, waiting, timesAsked, holding } = await opened({
      seed: waits(url),
    });

    await until(() => waiting().links.length === 1 && vi.getTimerCount() > 0, "the poll's timer");

    const before = timesAsked("/api/v1/items?");
    const { reached, release } = holding();

    vi.advanceTimersByTime(MINUTE_MS);
    await reached();

    const polled = timesAsked("/api/waiting-links");

    instance.database.script(waits(later));
    waiting().links.forEach(waiting().remove);
    window.dispatchEvent(new window.Event("pagehide"));
    await until(() => timesAsked("/api/waiting-links") > polled, "the read after the removal");
    assert.deepEqual(waiting().links, []);
    release();
    await until(() => waiting().links[0]?.url === later, "the answer after the removal");
    await drawn();
    assert.equal(timesAsked("/api/v1/items?"), before);
  });

  it("loads the next Waiting links, and counts all of them also after a removal", async () => {
    const { waiting, holding } = await opened({ seed: waitingFrom(1, 120) });

    await until(() => waiting().links.length === 50, "the first Waiting links");
    assert.equal(waiting().count, 120);

    waiting().loadMore();
    await until(() => waiting().links.length === 100, "the second page");
    assert.equal(waiting().links.at(-1)?.url, numberedLink(21));
    assert.equal(waiting().count, 120);

    const { reached, release } = holding();

    waiting().remove({ url: numberedLink(21), claim: null });
    window.dispatchEvent(new window.Event("pagehide"));
    await reached();
    await until(() => waiting().removing.size === 0, "the answer of the removal");
    assert.deepEqual([waiting().links.length, waiting().count], [99, 119]);
    release();
    await until(() => waiting().links.at(-1)?.url === numberedLink(20), "the pages read again");
    assert.equal(waiting().count, 119);
  });

  it("finds every Waiting link for Try all again, but not one that is being removed", async () => {
    const { waiting, timesAsked } = await opened({ seed: waitingFrom(1, 120) });

    await until(() => waiting().links.length === 50, "the first Waiting links");
    waiting().remove({ url: numberedLink(100), claim: null });
    await drawn();

    const found = await waiting().everyUrl();

    assert.equal(new Set(found).size, 119);
    assert.deepEqual([found[0], found.at(-1)], [numberedLink(120), numberedLink(1)]);
    assert.ok(!found.includes(numberedLink(100)));
    assert.equal(timesAsked("/api/waiting-links?cursor="), 2);
    assert.equal(waiting().links.length, 50);
  });

  it("finds no Waiting link for Try all again when a page fails, and says so", async () => {
    const { waiting, fails } = await opened({ seed: waitingFrom(1, 120) });

    await until(() => waiting().links.length === 50, "the first Waiting links");
    fails(true);
    assert.deepEqual(await waiting().everyUrl(), []);
    assert.deepEqual(shownTexts(), [WAITING_LINKS.noneTried]);

    fails(false);
    assert.equal((await waiting().everyUrl()).length, 120);
    assert.deepEqual(shownTexts(), []);
  });

  it("does not try a Waiting link again that was removed while the others load, but one with Undo", async () => {
    const { waiting, holding } = await opened({ seed: waitingFrom(1, 120) });

    await until(() => waiting().links.length === 50, "the first Waiting links");

    const { reached, release } = holding();
    const finding = waiting().everyUrl();

    await reached();
    waiting().remove({ url: numberedLink(100), claim: null });
    window.dispatchEvent(new window.Event("pagehide"));
    await until(() => waiting().removing.size === 0, "the answer of the removal");
    waiting().remove({ url: numberedLink(99), claim: null });
    waiting().undoRemove(numberedLink(99));
    release();

    const found = await finding;

    assert.equal(found.length, 119);
    assert.ok(!found.includes(numberedLink(100)));
    assert.ok(found.includes(numberedLink(99)));
  });

  it("keeps a Waiting link whose address is being fixed when others arrive in front", async () => {
    const { instance, waiting } = await opened({ seed: waitingFrom(1, 160) });
    const fixed = numberedLink(111);
    const close = keepWaitingLink(fixed);

    onTestFinished(close);
    await until(() => waiting().links.at(-1)?.url === fixed, "the first Waiting links");
    instance.database.script(waitingFrom(161, 300));

    for (const _ of [1, 2, 3]) {
      const { readAt } = waiting();

      waiting().reload();
      await until(() => waiting().readAt > readAt, "the links read again");
      assert.equal(waiting().links.length, 200);
      assert.equal(waiting().links.at(-11)?.url, fixed);
    }

    close();
    waiting().reload();
    await until(() => waiting().links.length === 50, "one page");
    assert.equal(waiting().links[0]?.url, numberedLink(300));
  });

  it("reads the list again when a Waiting link that is not loaded was saved", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });

    const { instance, waiting, timesAsked } = await opened({ seed: waitingFrom(1, 120) });

    await until(() => waiting().links.length === 50 && vi.getTimerCount() > 0, "the poll's timer");

    const before = timesAsked("/api/v1/items?");

    instance.database.script(`delete from waiting_links where typed_url = '${numberedLink(1)}'`);
    vi.advanceTimersByTime(MINUTE_MS);
    await until(() => timesAsked("/api/v1/items?") > before, "the list read again");
    await until(() => waiting().count === 119, "the new number");
  });
});
