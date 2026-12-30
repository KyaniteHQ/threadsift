import assert from "node:assert/strict";

import { describe, it } from "vitest";

import type { NoteView, SaveNoteRequest } from "../src/core/contract/note-contract.ts";
import { storedNoteBody } from "../src/core/contract/note-contract.ts";
import type { NoteSaveResult } from "../web/src/data/keeping-api.ts";
import { cleanNote, noteFlags, noteReducer, sendRevision } from "../web/src/reader/note-state.ts";
import type { NoteAction, NoteState } from "../web/src/reader/note-state.ts";

const DEPTH = 9;

interface World {
  readonly state: NoteState;
  readonly server: NoteView;
  readonly unseen: string | null;
  readonly flying: SaveNoteRequest | null;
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
  (server: NoteView, sent: SaveNoteRequest) => Served | null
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
  gone: (server) => ({ server, answer: { kind: "gone" } }),
  lost: (server, sent) =>
    sent.revision === server.revision ? { server: next(server, sent.body), answer: null } : null,
  dropped: (server) => ({ server, answer: null }),
};

const reduced = (world: World, action: NoteAction): World => ({
  ...world,
  state: noteReducer(world.state, action),
});

function sending(world: World): World {
  const flying = { body: world.state.draft, revision: sendRevision(world.state) };

  return { ...reduced(world, { kind: "send" }), flying };
}

const served =
  (serve: (typeof SERVED)[keyof typeof SERVED]): Step =>
  (world) => {
    const { flying } = world;

    if (flying === null) return null;

    const result = serve(world.server, flying);

    if (result === null) return null;

    const { server, answer } = result;
    const wrote = server.revision !== world.server.revision;

    return reduced(
      { ...world, server, unseen: wrote ? null : world.unseen, flying: null },
      { kind: "answer", answer },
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
    save: (world) => (noteFlags(world.state).canSave ? sending(world) : null),
    "keep mine": (world) => {
      const { newer } = world.state;
      const { pending, tooLong } = noteFlags(world.state);

      return newer === null || pending || tooLong ? null : sending(world);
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
};

const over = ({ state }: World) => state.attempt === "replaced" || state.attempt === "gone";

const idle = (world: World) => {
  const { dirty, pending } = noteFlags(world.state);

  return !dirty && !pending && !over(world);
};

const press: Step = (world) =>
  ACTIONS.send["keep mine"]?.(world) ?? ACTIONS.send["save"]?.(world) ?? null;

function finished(world: World, presses = 3): boolean {
  const ended = served(SERVED.saved)(world) ?? served(SERVED.newer)(world) ?? world;

  if (over(ended) || idle(ended)) return true;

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
    after.flying !== null && after.state.attempt !== "saving",
  "a save with no answer is not shown as done": ({ state }) =>
    state.unansweredRevision !== null && (state.attempt === "idle" || state.attempt === "saved"),
  "typed text goes only when the owner drops it": (after, before, step) =>
    noteFlags(before.state).dirty &&
    !ACTIONS.type[step] &&
    step !== "use newer" &&
    storedNoteBody(after.state.draft) !== storedNoteBody(before.state.draft),
  "every screen can still end with its text saved": (after) => !finished(after),
};

const FIRST: World = {
  state: cleanNote({ body: null, revision: 1 }),
  server: { body: null, revision: 1 },
  unseen: null,
  flying: null,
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
