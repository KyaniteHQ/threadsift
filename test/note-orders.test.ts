import assert from "node:assert/strict";

import { describe, it } from "vitest";

import type { NoteView } from "../src/core/contract/note-contract.ts";
import { storedNoteBody } from "../src/core/contract/note-contract.ts";
import type { NoteSaveResult } from "../web/src/data/keeping-api.ts";
import type { NoteDraft } from "../web/src/reader/note-draft.ts";
import { noteFlags, noteReducer, noteStart, sendRevision } from "../web/src/reader/note-state.ts";
import type { NoteAction, NoteState } from "../web/src/reader/note-state.ts";

const DEPTH = 9;

interface World {
  readonly state: NoteState;
  readonly server: NoteView;
  readonly unseen: string | null;
  readonly open: { readonly sent: NoteDraft; readonly flying: boolean } | null;
  readonly lost: NoteDraft | null;
  readonly read: NoteView | null;
}

type Step = (world: World) => World | null;

interface Served {
  readonly server: NoteView;
  readonly answer: NoteSaveResult | null;
}

const next = ({ revision }: NoteView, body: string): NoteView => ({
  body: storedNoteBody(body),
  revision: revision + 1,
});

const SERVED: Record<
  NoteSaveResult["kind"] | "lost" | "dropped",
  (server: NoteView, sent: NoteDraft) => Served | null
> = {
  saved: (server, sent) => {
    if (sent.revision !== server.revision) return null;

    const note = next(server, sent.body);

    return { server: note, answer: { kind: "saved", note, itemRevision: note.revision } };
  },
  newer: (server, sent) =>
    sent.revision === server.revision ? null : { server, answer: { kind: "newer", note: server } },
  restoring: (server) => ({ server, answer: { kind: "restoring" } }),
  "library-changed": (server) => ({
    server: next(server, "restored"),
    answer: { kind: "library-changed" },
  }),
  lost: (server, sent) =>
    sent.revision === server.revision ? { server: next(server, sent.body), answer: null } : null,
  dropped: (server) => ({ server, answer: null }),
};

function reduced(world: World, action: NoteAction): World {
  const state = noteReducer(world.state, action);
  const forgotten =
    state.unanswered === null && state.attempt !== "saving" && world.open?.flying === false;

  return { ...world, state, open: forgotten ? null : world.open };
}

function sending(world: World, revision: number): World {
  const sent = { body: world.state.draft, revision };

  return { ...reduced(world, { kind: "send" }), open: { sent, flying: true } };
}

const served =
  (serve: (typeof SERVED)[keyof typeof SERVED]): Step =>
  (world) => {
    if (world.open?.flying !== true) return null;

    const { sent } = world.open;
    const result = serve(world.server, sent);

    if (result === null) return null;

    const { server, answer } = result;
    const keptLost = answer?.kind === "restoring" ? world.lost : null;
    const unanswered = answer === null ? sent : keptLost;
    const wrote = server.revision !== world.server.revision;

    return reduced(
      {
        ...world,
        server,
        unseen: wrote ? null : world.unseen,
        open: unanswered === null ? null : { sent: unanswered, flying: false },
        lost: unanswered,
      },
      { kind: "answer", answer, sent },
    );
  };

const typed =
  (text: (world: World) => string): Step =>
  (world) =>
    reduced(world, { kind: "type", text: text(world) });

const ACTIONS: Record<NoteAction["kind"], Record<string, Step>> = {
  type: {
    "type a": typed(() => "a"),
    "type b": typed(() => "b"),
    "clear the box": typed(() => ""),
    "type the saved text back": typed(({ state }) => state.saved.body ?? ""),
  },
  send: {
    save: (world) =>
      noteFlags(world.state).canSave ? sending(world, sendRevision(world.state)) : null,
    "keep mine": (world) => {
      const { newer } = world.state;
      const { pending, tooLong } = noteFlags(world.state);

      return newer === null || pending || tooLong ? null : sending(world, newer.revision);
    },
  },
  answer: Object.fromEntries(
    Object.entries(SERVED).map(([kind, serve]) => [`the save ends: ${kind}`, served(serve)]),
  ),
  "take-newer": {
    "use newer": (world) =>
      world.state.newer === null ? null : reduced(world, { kind: "take-newer" }),
  },
  read: {
    "the Note is read": (world) => ({ ...world, read: world.server }),
    "the read arrives": (world) =>
      world.read === null
        ? null
        : reduced({ ...world, read: null }, { kind: "read", note: world.read }),
  },
};

function shown(world: World): World {
  const { saved, newer } = world.state;
  const { revision } = world.server;

  return saved.revision === revision || newer?.revision === revision
    ? { ...world, unseen: null }
    : world;
}

const STEPS: Record<string, Step> = {
  ...Object.fromEntries(Object.values(ACTIONS).flatMap((group) => Object.entries(group))),
  "another tab saves x": (world) => {
    const server = next(world.server, "x");

    return { ...world, server, unseen: server.body };
  },
  "the Note is opened again": (world) => {
    const { dirty, pending } = noteFlags(world.state);
    const kept =
      dirty || pending ? { body: world.state.draft, revision: world.state.saved.revision } : null;
    const open =
      world.open === null
        ? null
        : { ...world.open.sent, answer: world.open.flying ? Promise.resolve(null) : null };

    return { ...world, state: noteStart(world.server, kept, open), unseen: null, read: null };
  },
};

const idle = ({ state }: World) => {
  const { dirty, pending } = noteFlags(state);

  return !dirty && !pending && state.attempt !== "replaced";
};

const press: Step = (world) =>
  ACTIONS.send["keep mine"]?.(world) ?? ACTIONS.send["save"]?.(world) ?? null;

function finished(world: World, presses = 3): boolean {
  const ended = served(SERVED.saved)(world) ?? served(SERVED.newer)(world) ?? world;

  if (ended.state.attempt === "replaced" || idle(ended)) return true;

  const sent = presses === 0 ? null : press(ended);

  return sent !== null && finished(sent, presses - 1);
}

const PROMISES: Record<string, (after: World, before: World, step: string) => boolean> = {
  "a screen with nothing to save shows the text the Instance holds": (after) =>
    idle(after) && after.unseen === null && storedNoteBody(after.state.draft) !== after.server.body,
  "a screen with nothing to save shows no failed save": (after) =>
    idle(after) && (after.state.attempt === "failed" || after.state.attempt === "restoring"),
  "a text of another tab is written over only after the screen showed it": (after, before) =>
    before.unseen !== null &&
    before.server.body === before.unseen &&
    after.server.body !== before.server.body &&
    after.state.attempt !== "replaced",
  "a screen waits while its save is out": (after) =>
    after.open?.flying === true && after.state.attempt !== "saving",
  "a save with no answer is not shown as done": ({ state }) =>
    state.unanswered !== null && (state.attempt === "idle" || state.attempt === "saved"),
  "typed text goes only when the owner drops it": (after, before, step) =>
    noteFlags(before.state).dirty &&
    !ACTIONS.type[step] &&
    step !== "use newer" &&
    storedNoteBody(after.state.draft) !== storedNoteBody(before.state.draft),
  "every screen can still end with its text saved": (after) => !finished(after),
};

const FIRST: World = {
  state: noteStart({ body: null, revision: 1 }, null, null),
  server: { body: null, revision: 1 },
  unseen: null,
  open: null,
  lost: null,
  read: null,
};

const keyOf = (world: World) =>
  JSON.stringify(world, (name, value: unknown) =>
    name === "revision" && typeof value === "number" ? value - world.server.revision : value,
  );

function brokenPromises(): Map<string, string> {
  const broken = new Map<string, string>();
  const seen = new Set([keyOf(FIRST)]);
  let layer: Array<readonly [World, ReadonlyArray<string>]> = [[FIRST, []]];

  const walk = (before: World, trace: ReadonlyArray<string>) => {
    const reached: Array<readonly [World, ReadonlyArray<string>]> = [];

    for (const [name, step] of Object.entries(STEPS)) {
      const moved = step(before);
      const after = moved === null ? null : shown(moved);

      if (after === null) continue;

      for (const [promise, breaks] of Object.entries(PROMISES)) {
        if (!broken.has(promise) && breaks(after, before, name)) {
          broken.set(promise, [...trace, name].join(" > "));
        }
      }

      if (!seen.has(keyOf(after))) {
        seen.add(keyOf(after));
        reached.push([after, [...trace, name]]);
      }
    }

    return reached;
  };

  for (let depth = 0; depth < DEPTH; depth += 1) {
    layer = layer.flatMap(([world, trace]) => walk(world, trace));
  }

  return broken;
}

describe("the Note editor", () => {
  it("keeps its promises in every order of typing, saving, answers, reads and another tab", () => {
    assert.deepEqual(Object.fromEntries(brokenPromises()), {});
  });
});
