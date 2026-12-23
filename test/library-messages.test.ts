import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { NOW_HEADER } from "../src/core/contract/access-contract.ts";
import { DatabaseContext } from "../web/src/database-context.ts";
import { hearInstanceTime } from "../web/src/instance-clock.ts";
import { useNewLibraryStore } from "../web/src/library-store.ts";
import { MESSAGES, act, partsOf } from "../web/src/messages.ts";
import { ITEM } from "./note-storage.ts";
import { DATABASE, drawn, openOn, reactPage } from "./react-page.ts";

const { createElement, useLayoutEffect } = await import("react");

type Store = ReturnType<typeof useNewLibraryStore>;

type Call = Readonly<PromiseWithResolvers<Response>>;

const PRESSED = { id: ITEM, revision: 1, title: "Private title", processing: false } as const;

const SIGNED_IN = { ...DATABASE, signIn: "this-sign-in" } as const;

function Library({ drawsStore }: Readonly<{ drawsStore: (store: Store) => void }>) {
  const store = useNewLibraryStore();

  useLayoutEffect(() => {
    drawsStore(store);
  });

  return null;
}

async function openLibrary(page: Readonly<Element>) {
  const draws = mock.fn<(store: Store) => void>();
  const close = await openOn(
    page,
    createElement(
      DatabaseContext,
      { value: SIGNED_IN },
      createElement(Library, { drawsStore: draws }),
    ),
  );
  const store = draws.mock.calls.at(-1)?.arguments[0];

  assert.ok(store);

  return { store, close };
}

function heldFetch() {
  const calls: Array<Call> = [];

  mock.method(globalThis, "fetch", () => {
    const call = Promise.withResolvers<Response>();

    calls.push(call);

    return call.promise;
  });

  return calls;
}

const texts = () =>
  MESSAGES.shown().map((message) => {
    const { before, title, after } = partsOf(message);

    return `${before}${title ?? ""}${after}`;
  });

const lost = () => new TypeError("no connection");

describe("the messages of a library that is left", () => {
  const page = reactPage();

  it("closes the message of a mark that failed, because it holds a title", async () => {
    const calls = heldFetch();
    const { store, close } = await openLibrary(page);

    store.marks.press(PRESSED, true);
    calls[0]?.reject(lost());
    await drawn();
    assert.deepEqual(texts(), ["No answer. “Private title” may not be marked."]);
    await close();
    assert.deepEqual(texts(), []);
  });

  const lateEnds = [
    [
      "is lost",
      (call: Call) => {
        call.reject(lost());
      },
    ],
    [
      "is a refusal",
      (call: Call) => {
        call.resolve(new Response(null, { status: 403 }));
      },
    ],
    [
      "names another library",
      (call: Call) => {
        call.resolve(new Response(null, { status: 412 }));
      },
    ],
    [
      "finds no route",
      (call: Call) => {
        call.resolve(new Response(null, { status: 404 }));
      },
    ],
  ] as const;

  for (const [end, ends] of lateEnds) {
    it(`says nothing and sends no waiting press when the late answer of a mark ${end}`, async () => {
      const calls = heldFetch();
      const { store, close } = await openLibrary(page);
      const rechecks = DATABASE.recheck.mock.callCount();

      store.marks.press(PRESSED, true);
      store.marks.press(PRESSED, false);
      await close();

      const [call] = calls;

      assert.ok(call);
      ends(call);
      await drawn();
      assert.deepEqual(texts(), []);
      assert.equal(calls.length, 1);
      assert.equal(store.marks.wishes().size, 0);
      assert.equal(DATABASE.recheck.mock.callCount(), rechecks);
    });
  }

  it("closes the message of a delete that waits, and never sends it", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
    hearInstanceTime(new Headers({ [NOW_HEADER]: "1000" }));

    const calls = heldFetch();
    const { store, close } = await openLibrary(page);

    store.deletions.press(PRESSED);
    assert.deepEqual(texts(), ["Deleting “Private title”"]);
    await close();
    assert.deepEqual(texts(), []);
    t.mock.timers.tick(60_000);
    assert.equal(calls.length, 0);
  });
});

describe("the message of a delete", () => {
  const page = reactPage();

  it("says Deleting while it waits and while its request is on the way, and offers Undo only until then", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
    hearInstanceTime(new Headers({ [NOW_HEADER]: "1000" }));

    const calls = heldFetch();
    const { store, close } = await openLibrary(page);

    store.deletions.press(PRESSED);
    assert.deepEqual(texts(), ["Deleting “Private title”"]);
    assert.equal(MESSAGES.shown()[0]?.action?.label, "Undo");
    t.mock.timers.tick(8000);
    assert.equal(calls.length, 1);
    assert.deepEqual(texts(), ["Deleting “Private title”"]);
    assert.equal(MESSAGES.shown()[0]?.action, undefined);
    calls[0]?.resolve(Response.json({ outcome: "deleted" }));
    await drawn();
    assert.deepEqual(texts(), []);
    await close();
  });

  it("keeps the Item when Undo is pressed", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
    hearInstanceTime(new Headers({ [NOW_HEADER]: "1000" }));

    const calls = heldFetch();
    const { store, close } = await openLibrary(page);

    store.deletions.press(PRESSED);

    const [message] = MESSAGES.shown();

    assert.ok(message);
    act(message);
    t.mock.timers.tick(60_000);
    assert.equal(calls.length, 0);
    assert.equal(store.deletions.hidden().size, 0);
    await close();
  });
});
