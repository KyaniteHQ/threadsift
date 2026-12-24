import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TestContext } from "node:test";

import { tellDeletion } from "../web/src/deletion-messages.ts";
import type { DeleteAnswer } from "../web/src/deletion.ts";
import { createDeletions } from "../web/src/deletions.ts";
import { escapeNewest } from "../web/src/message-escape.ts";
import { MESSAGES } from "../web/src/messages.ts";
import { useRevealed } from "../web/src/use-revealed.ts";
import { drawn, openOn, reactPage } from "./react-page.ts";
import { closeMessages, shownTexts } from "./shown-messages.ts";

const { createElement, useRef } = await import("react");

const UNDO_MS = 8000;

const REFUSED: DeleteAnswer = { kind: "refused" };

const pressed = (id: number, title: string) =>
  ({ id, revision: 1, title, processing: false }) as const;

const [first, second] = [pressed(1, "First"), pressed(2, "Second")];

const ESCAPE = {
  key: "Escape",
  repeat: false,
  isComposing: false,
  defaultPrevented: false,
  preventDefault: () => {},
};

const openings = () => MESSAGES.shown().map(({ opened }) => opened);

function deletionsOf(t: TestContext) {
  const sent: Array<number> = [];

  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });

  const deletions = createDeletions(
    {
      send: (id) => {
        sent.push(id);

        return Promise.resolve(REFUSED);
      },
      instanceNow: () => Date.now(),
      now: () => Date.now(),
      after: (ms, run) => {
        const timer = setTimeout(run, ms);

        return () => {
          clearTimeout(timer);
        };
      },
    },
    {
      signIn: () => "this sign-in",
      hides: () => {},
      gone: () => {},
      kept: () => {},
      refused: () => {},
      tell: (item, notice) => {
        tellDeletion(deletions, item, notice);
      },
      silence: () => {},
    },
  );

  return { deletions, sent };
}

function Card({ opened }: Readonly<{ opened: number }>) {
  const card = useRef<HTMLDivElement>(null);

  useRevealed(card, opened);

  return createElement("div", { ref: card });
}

describe("the message of a delete that the owner presses again", () => {
  const page = reactPage();

  it("comes last, so Escape takes back the newest delete, and keeps its place until then", async (t) => {
    t.after(closeMessages);
    t.mock.method(document, "querySelector", () => null);

    const { deletions, sent } = deletionsOf(t);

    deletions.press(first);

    const [opened = 0] = openings();

    t.mock.timers.tick(UNDO_MS);
    await drawn();
    deletions.press(second);
    assert.deepEqual(shownTexts(), [
      "The deletion of “First” did not go through.",
      "Deleting “Second”",
    ]);
    assert.deepEqual(openings(), [opened, opened + 1]);

    deletions.press(first);
    assert.deepEqual(shownTexts(), ["Deleting “Second”", "Deleting “First”"]);
    assert.deepEqual(openings(), [opened + 1, opened + 2]);

    escapeNewest(ESCAPE);
    assert.deepEqual(shownTexts(), ["Deleting “Second”"]);
    t.mock.timers.tick(UNDO_MS);
    assert.deepEqual(sent, [first.id, second.id]);
  });

  it("is scrolled into view when it opens and when it opens again, and not when only its text changes", async (t) => {
    const seen: Array<ScrollIntoViewOptions> = [];

    t.after(() => Reflect.deleteProperty(window.HTMLElement.prototype, "scrollIntoView"));

    Object.defineProperty(window.HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: (options: ScrollIntoViewOptions) => {
        seen.push(options);
      },
    });

    const { draw, close } = await openOn(page, createElement(Card, { opened: 1 }));

    await draw(createElement(Card, { opened: 1 }));
    assert.equal(seen.length, 1);
    await draw(createElement(Card, { opened: 2 }));
    assert.deepEqual(seen, [{ block: "nearest" }, { block: "nearest" }]);
    await close();
  });
});
