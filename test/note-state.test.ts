import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { NoteView } from "../src/core/contract/note-contract.ts";
import { noteFlags, noteReducer, noteStart, sendRevision } from "../web/src/note-state.ts";
import type { NoteAction, NoteState } from "../web/src/note-state.ts";

const noteAt = (body: string | null, revision: number): NoteView => ({ body, revision });

const A = noteAt("A", 1);

const SENT = { body: "B", revision: 1 };

const NO_ANSWER: NoteAction = { kind: "answer", answer: null, sent: SENT };

const after = (state: NoteState, ...actions: ReadonlyArray<NoteAction>): NoteState =>
  actions.reduce((now, action) => noteReducer(now, action), state);

const typed = (text: string): NoteAction => ({ kind: "type", text });

const read = (note: NoteView): NoteAction => ({ kind: "read", note });

const saving = after(noteStart(A, null, null), typed("B"), { kind: "send" });

const failed = after(saving, NO_ANSWER);

const shown = (state: NoteState) => ({
  draft: state.draft,
  attempt: state.attempt,
  newer: state.newer?.body,
  dirty: noteFlags(state).dirty,
});

describe("a Note save that runs", () => {
  it("takes no edit, no newer version and no second save", () => {
    assert.equal(after(saving, typed("A")), saving);
    assert.equal(after(saving, read(noteAt("C", 3))), saving);
    assert.equal(noteFlags(saving).canSave, false);
  });

  it("shows the sent text and stays running in an editor that opens again", () => {
    const opened = noteStart(
      A,
      { body: "B", revision: 1 },
      { ...SENT, answer: Promise.resolve(null) },
    );

    assert.deepEqual(shown(opened), {
      draft: "B",
      attempt: "saving",
      newer: undefined,
      dirty: true,
    });

    const answer = { kind: "saved", note: noteAt("B", 2), itemRevision: 5 } as const;
    const saved = after(opened, { kind: "answer", answer, sent: SENT });

    assert.deepEqual(shown(saved), {
      draft: "B",
      attempt: "saved",
      newer: undefined,
      dirty: false,
    });
    assert.equal(noteFlags(after(saved, typed("A"))).canSave, true);
    assert.equal(sendRevision(saved), 2);
  });
});

describe("a Note save that was never answered", () => {
  it("keeps the last known text unsaved and sends it with the same revision", () => {
    const again = after(failed, typed("A"));

    assert.deepEqual(shown(again), {
      draft: "A",
      attempt: "failed",
      newer: undefined,
      dirty: true,
    });
    assert.equal(noteFlags(again).canSave, true);
    assert.equal(sendRevision(again), 1);
  });

  it("proves nothing by a read at its revision, also in an editor that opens again", () => {
    const again = after(failed, typed("A"));
    const opened = noteStart(A, { body: "A", revision: 1 }, { ...SENT, answer: null });

    assert.equal(after(again, read(noteAt("A", 1))), again);
    assert.deepEqual(shown(opened), shown(again));
    assert.equal(sendRevision(opened), 1);
  });

  it("asks when a read above its revision differs, and is clean when the read is the same", () => {
    const again = after(failed, typed("A"));
    const asked = after(again, read(noteAt("B", 2)));
    const opened = noteStart(noteAt("B", 2), { body: "A", revision: 1 }, { ...SENT, answer: null });

    for (const state of [asked, opened]) {
      assert.deepEqual(shown(state), { draft: "A", attempt: "idle", newer: "B", dirty: true });
      assert.equal(state.unanswered, null);
    }

    const stored = after(failed, read(noteAt("B", 2)));

    assert.deepEqual(shown(stored), {
      draft: "B",
      attempt: "idle",
      newer: undefined,
      dirty: false,
    });
    assert.equal(stored.unanswered, null);
    assert.equal(
      noteFlags(noteStart(noteAt("B", 2), { body: "B", revision: 1 }, { ...SENT, answer: null }))
        .dirty,
      false,
    );
  });

  it("keeps the revision a kept version was sent with", () => {
    const asked = after(saving, {
      kind: "answer",
      answer: { kind: "newer", note: noteAt("C", 4) },
      sent: SENT,
    });
    const lost = after(
      asked,
      { kind: "send" },
      {
        kind: "answer",
        answer: null,
        sent: { body: "B", revision: 4 },
      },
    );

    assert.equal(sendRevision(lost), 4);
    assert.equal(after(lost, read(noteAt("C", 4))), lost);
    assert.equal(after(lost, read(noteAt("B", 5))).newer, null);
  });

  it("withdraws the version it was to replace, until the Instance says what it holds", () => {
    const lost = after(
      saving,
      { kind: "answer", answer: { kind: "newer", note: noteAt("C", 2) }, sent: SENT },
      { kind: "send" },
      { kind: "answer", answer: null, sent: { body: "B", revision: 2 } },
    );

    assert.deepEqual(shown(lost), {
      draft: "B",
      attempt: "failed",
      newer: undefined,
      dirty: true,
    });
    assert.equal(after(lost, { kind: "take-newer" }), lost);
    assert.equal(noteFlags(lost).canSave, true);
    assert.equal(sendRevision(lost), 2);

    const stored = noteAt("B", 3);

    assert.deepEqual(after(lost, read(stored)), noteStart(stored, null, null));
  });

  it("stays unanswered while a restore refuses the next save", () => {
    const refused = after(
      failed,
      { kind: "send" },
      {
        kind: "answer",
        answer: { kind: "restoring" },
        sent: SENT,
      },
    );

    assert.equal(refused.attempt, "restoring");
    assert.equal(noteFlags(after(refused, typed("A"))).dirty, true);
  });
});
