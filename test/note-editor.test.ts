import assert from "node:assert/strict";
import { after, before, describe, it, mock } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";

import { parseHTML } from "linkedom";

import { DatabaseContext } from "../web/src/database-context.ts";
import { openSave, sendNote } from "../web/src/note-saves.ts";
import { useNote } from "../web/src/use-note.ts";
import { ITEM, LIBRARY, withFreshStorage } from "./note-storage.ts";

const { createElement, useLayoutEffect, useRef } = await import("react");

const LONGER_THAN_A_TURN_OF_REACT_MS = 20;

const READ = { body: "A", revision: 1 };

const SENT = { body: "B", revision: 1 };

const DATABASE = {
  viewer: "owner",
  name: LIBRARY,
  noItems: false,
  spentResetCodeIn: null,
  mount: 1,
  recheck: mock.fn(),
  adopt: () => Promise.resolve(false),
} as const;

const NAMES = ["window", "document"] as const;

const ignored = mock.fn();

function Editor({ beforeEffects }: Readonly<{ beforeEffects: () => void }>) {
  const field = useRef(null);
  const { draft, pending, failed } = useNote(ITEM, READ, { field, saved: ignored });

  useLayoutEffect(beforeEffects, [beforeEffects]);

  return createElement("p", null, `${draft} ${pending ? "saving" : ""}${failed ? "failed" : ""}`);
}

describe("an editor of a Note whose save runs", () => {
  const kept = NAMES.map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  const { window, document } = parseHTML("<!doctype html><main></main>");

  withFreshStorage();

  before(() => {
    for (const [name, value] of Object.entries({ window, document })) {
      Object.defineProperty(globalThis, name, { configurable: true, value });
    }
  });

  after(() => {
    mock.restoreAll();
    for (const [name, descriptor] of kept) {
      if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, descriptor);
    }
  });

  it("takes the answer that arrives between its first drawing and its effects", async () => {
    const { createRoot } = await import("react-dom/client");
    const { promise, reject } = Promise.withResolvers<Response>();
    const page = document.querySelector("main");

    assert.ok(page);
    mock.method(globalThis, "fetch", () => promise);

    const answer = sendNote(LIBRARY, ITEM, SENT);

    const loseAnswer = (): void => {
      const until = performance.now() + LONGER_THAN_A_TURN_OF_REACT_MS;

      assert.equal(page.textContent, "B saving");
      reject(new TypeError("no connection"));
      while (performance.now() < until);
    };

    const root = createRoot(page);

    root.render(
      createElement(
        DatabaseContext,
        { value: DATABASE },
        createElement(Editor, { beforeEffects: loseAnswer }),
      ),
    );
    await answer;
    await nextTurn();
    await nextTurn();
    await nextTurn();
    assert.equal(page.textContent, "B failed");
    assert.equal(openSave(LIBRARY, ITEM)?.running, false);
    root.unmount();
    await nextTurn();
  });
});
