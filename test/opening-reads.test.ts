import assert from "node:assert/strict";

import { beforeEach, describe, it, vi } from "vitest";

import { DATABASE_HEADER } from "../src/core/contract/access-contract.ts";
import { askOpeningReads } from "../web/src/app/opening-reads.ts";
import { useSessionView } from "../web/src/app/use-session-view.ts";
import { WriteDeadline, call, post, setUnauthorizedListener } from "../web/src/base/calls.ts";
import { dropEarly } from "../web/src/base/early-reads.ts";
import { NO_FILTERS, listQueryOf } from "../web/src/base/filters.ts";
import { readLook } from "../web/src/look/look-api.ts";
import { openLookQueue } from "../web/src/look/look-queue.ts";
import { cacheChoices } from "../web/src/look/look-storage.ts";
import { fetchItems } from "../web/src/store/api.ts";
import { readShelf } from "../web/src/store/shelf-api.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { keptGlobals } from "./kept-globals.ts";
import { COUNTS } from "./list-fixtures.ts";
import { LIBRARY, noteLibraryAsAnotherTab } from "./note-storage.ts";
import { drawn, giveWindow, openOn, reactPage } from "./react-page.ts";

const { createElement } = await import("react");

const LIST = "/api/items?view=to-read&sort=saved-newest";
const SHELF = "/api/shelf";
const LOOK = "/api/settings/look";
const NO_ITEMS = { items: [], next: null, counts: COUNTS };
const NO_SHELF = { day: 0, reading: null, newToday: [], older: null, restoring: false };

const ignored = vi.fn<() => void>();
const signal = () => new AbortController().signal;

function Session() {
  useSessionView(ignored, ignored);

  return null;
}

function standIn(answers: Readonly<Record<string, () => Response>> = {}) {
  const asked: Array<string> = [];
  const named: Array<string | null> = [];

  fetchStandIn((path, init) => {
    asked.push(path);
    named.push(new Headers(init.headers).get(DATABASE_HEADER));

    return Promise.resolve(answers[path]?.() ?? Response.json({}));
  });

  return { asked, named };
}

const answers = {
  [LIST]: () => Response.json(NO_ITEMS),
  [SHELF]: () => Response.json(NO_SHELF),
  [LOOK]: () => Response.json({ style: "desk" }),
};

const open = (address = "/") => {
  askOpeningReads(address, "saved-newest");
};

const startLook = () => {
  giveWindow("setTimeout", setTimeout);

  return openLookQueue({ adopt: ignored, changed: ignored, signal: signal() }).started;
};

const signedInTo = (database: string) => ({
  state: "signed-in",
  database,
  noItems: false,
  spentResetCodeIn: null,
  signIn: "this-sign-in",
});

const timesAsked = (asked: ReadonlyArray<string>, path: string): number =>
  asked.filter((each) => each === path).length;

describe("the reads that the page asks for before the session answer", () => {
  const page = reactPage();

  beforeEach(() => {
    dropEarly(() => true);
  });

  it("answer the first list, shelf and look, each asked once and naming the Library", async () => {
    const { asked, named } = standIn(answers);

    open();
    await fetchItems(listQueryOf(NO_FILTERS, "saved-newest"), signal());
    await readShelf(LIBRARY, [], signal());
    await readLook(signal());

    assert.deepEqual(asked.toSorted(), [LIST, LOOK, SHELF]);
    assert.deepEqual(named, [LIBRARY, LIBRARY, LIBRARY]);
  });

  it("answer only once: the next read asks again", async () => {
    const { asked } = standIn(answers);

    open();
    await call("GET", LIST);
    await call("GET", LIST);

    assert.equal(timesAsked(asked, LIST), 2);
  });

  it("ask nothing in a browser that is signed out or never entered a Library", () => {
    const { asked } = standIn(answers);

    noteLibraryAsAnotherTab(null);
    open();
    localStorage.clear();
    open();

    assert.deepEqual(asked, []);
  });

  it("ask for no list where the page shows none", () => {
    const { asked } = standIn(answers);

    open("/items/7");
    open("/settings");

    assert.deepEqual([...new Set(asked)], [LOOK]);
  });

  it("are asked again after a refusal, which alone signs nobody out", async (t) => {
    const signedOut = vi.fn<() => void>();
    const { asked } = standIn({ [LIST]: () => new Response(null, { status: 401 }) });

    setUnauthorizedListener(signedOut);
    t.onTestFinished(() => {
      setUnauthorizedListener(null);
    });
    open();
    await drawn();
    assert.equal(signedOut.mock.calls.length, 0);

    await call("GET", LIST);
    assert.equal(timesAsked(asked, LIST), 2);
    assert.equal(signedOut.mock.calls.length, 1);
  });

  it("are dropped by a write, which may change what they said", async () => {
    const { asked } = standIn(answers);

    open();
    await call(post(new WriteDeadline(0)), "/api/login");
    await call("GET", LIST);

    assert.equal(timesAsked(asked, LIST), 2);
  });

  it("are dropped when nobody took them for 20 seconds", async () => {
    const { asked } = standIn(answers);
    const now = vi.spyOn(performance, "now");

    now.mockReturnValue(1000);
    open();
    now.mockReturnValue(21_001);
    await call("GET", LIST);
    now.mockRestore();

    assert.equal(timesAsked(asked, LIST), 2);
  });

  const sessions = [
    { name: "keep the list for the same Library", session: signedInTo(LIBRARY), times: 1 },
    { name: "drop the list of another Library", session: signedInTo("restored"), times: 2 },
    {
      name: "drop the list when the session is signed out",
      session: { state: "signed-out", resetWay: "log" },
      times: 2,
    },
  ];

  for (const { name, session, times } of sessions) {
    it(name, async (t) => {
      const { asked } = standIn({ ...answers, "/api/session": () => Response.json(session) });

      t.onTestFinished(keptGlobals(["addEventListener"]));
      Object.defineProperty(globalThis, "addEventListener", { configurable: true, value: ignored });
      open();

      const { close } = await openOn(page, createElement(Session));

      await call("GET", LIST);
      await close();
      assert.equal(timesAsked(asked, LIST), times);
    });
  }

  it("stop waiting when the page no longer wants the answer", async () => {
    const leaving = new AbortController();

    fetchStandIn(
      (_, { signal: limit }) =>
        new Promise((_resolve, reject) => {
          const stop = () => {
            reject(new Error("stopped"));
          };

          if (limit?.aborted === true) stop();
          else limit?.addEventListener("abort", stop);
        }),
    );
    open();

    const waiting = call("GET", LIST, { signal: leaving.signal });

    leaving.abort();
    await assert.rejects(waiting, /stopped/u);
  });

  it("give the look its first answer", async () => {
    const { asked } = standIn(answers);

    open();
    await startLook();
    assert.equal(timesAsked(asked, LOOK), 1);
  });

  it("leave the look to a new read when another tab changed it meanwhile", async () => {
    const { asked } = standIn(answers);

    open();
    cacheChoices({ style: "field" });
    await startLook();
    assert.equal(timesAsked(asked, LOOK), 2);
  });

  it("do not ask for the look while a choice waits to be saved", () => {
    const { asked } = standIn(answers);

    localStorage.setItem("threadsift.look-pending.style.1-1", "desk");
    open();
    assert.equal(asked.includes(LOOK), false);
  });
});
