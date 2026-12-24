import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { faceOf } from "../web/src/paste-card.ts";
import { attempt, shownOf } from "../web/src/use-paste.ts";
import type { Save, SaveOutcome } from "../web/src/use-paste.ts";

const TARGET = { kind: "paste", url: "https://example.org/kept" } as const;

function face(outcome: SaveOutcome) {
  const shown = faceOf(shownOf(outcome, "field", TARGET, 1), []);

  assert.ok(shown !== null);

  return { title: shown.title, note: shown.note, actions: shown.actions };
}

async function failing(error: Error) {
  const save = mock.fn<Save>(() => {
    throw error;
  });

  return face(await attempt(save, TARGET, () => {}));
}

describe("the message of a link that could not be saved from the link field", () => {
  it("names a lost connection, a late answer and any other failure, and offers Try again", async () => {
    assert.deepEqual(await failing(new TypeError("Failed to fetch")), {
      title: "Can’t reach Threadsift",
      note: null,
      actions: "retry",
    });
    assert.deepEqual(await failing(new DOMException("late", "TimeoutError")), {
      title: "Threadsift didn’t answer in time",
      note: null,
      actions: "retry",
    });
    assert.deepEqual(await failing(new Error("POST /api/items answered 500")), {
      title: "Couldn’t save this link.",
      note: null,
      actions: "retry",
    });
  });

  it("offers Try again after a restore, and only Dismiss for a link that must change first", () => {
    assert.deepEqual(face({ kind: "notice", notice: "restoring" }), {
      title: "Couldn’t save during a restore",
      note: "Nothing was saved. Press Try again after the restore finishes, or cancel it under Backup in Settings.",
      actions: "retry",
    });
    assert.equal(face({ kind: "notice", notice: "invalid" }).actions, "dismiss");
    assert.equal(face({ kind: "notice", notice: "private" }).actions, "dismiss");
  });
});
