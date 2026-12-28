import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { START, askedId, reduceRevoke } from "../web/src/settings/token-revoke.ts";
import type { RevokeFlow } from "../web/src/settings/token-revoke.ts";

const DEPTH = 8;
const TOKENS = [1, 2] as const;

type RevokeEvent = Parameters<typeof reduceRevoke>[1];

interface Request {
  readonly id: number;
  readonly request: number;
}

interface World {
  readonly flow: RevokeFlow;
  readonly out: ReadonlyArray<Request>;
  readonly gone: ReadonlyArray<number>;
  readonly requests: number;
}

interface Move {
  readonly name: string;
  readonly after: World;
  readonly wrong?: string | false;
  readonly ends?: string;
}

const reduced = (world: World, event: RevokeEvent): World => ({
  ...world,
  flow: reduceRevoke(world.flow, event),
});

const listed = ({ gone }: World) => TOKENS.filter((id) => !gone.includes(id));

function ended(world: World, { request }: Request): World {
  return { ...world, out: world.out.filter((one) => one.request !== request) };
}

function confirmed(world: World, id: number): Move {
  const request = world.requests + 1;
  const next = reduced(world, { kind: "begin", id, request });
  const after =
    next.flow === world.flow
      ? world
      : { ...next, out: [...world.out, { id, request }], requests: request };
  const onScreen = askedId(world.flow) === id && world.out.length === 0;
  const started = after.out.length === 1 && after.out[0]?.id === id;

  return {
    name: `confirm ${id}`,
    after,
    wrong:
      onScreen &&
      !(started && askedId(after.flow) === id && after.flow.kind === "revoking") &&
      "confirming on the screen starts that revoke",
  };
}

const MOVES: Record<RevokeEvent["kind"], (world: World) => ReadonlyArray<Move>> = {
  ask: (world) =>
    listed(world).map((id) => {
      const after = reduced(world, { kind: "ask", id });

      return {
        name: `press Revoke on ${id}`,
        after,
        wrong:
          world.out.length === 0 &&
          askedId(after.flow) !== id &&
          "a press of Revoke asks about that token",
      };
    }),
  cancel: (world) =>
    listed(world).map((id) => ({
      name: `press Cancel on ${id}`,
      after: reduced(world, { kind: "cancel", id }),
    })),
  begin: (world) => listed(world).map((id) => confirmed(world, id)),
  refuse: (world) =>
    world.out.map((sent) => ({
      name: `the request for ${sent.id} fails`,
      after: reduced(ended(world, sent), { kind: "refuse", ...sent }),
      ends: `${sent.id} refused`,
    })),
  revoked: (world) =>
    world.out.map((sent) => {
      const gone = [...world.gone, sent.id];
      const next = TOKENS.find((id) => !gone.includes(id)) ?? null;

      return {
        name: `the request for ${sent.id} succeeds`,
        after: reduced({ ...ended(world, sent), gone }, { kind: "revoked", ...sent, next }),
        ends: `${sent.id} revoked`,
      };
    }),
};

const PROMISES: Record<string, (after: World, before: World) => boolean> = {
  "a token that is gone is never shown as not revoked": ({ flow, gone }) =>
    flow.kind === "failed" && gone.includes(flow.id),
  "the screen shows the revoke for as long as a request is out": ({ flow, out, gone }) =>
    out.some(({ id }) => !gone.includes(id)) && flow.kind !== "revoking",
  "a failed revoke of a token that is still there is told": (after, before) =>
    before.out.some(
      ({ id, request }) =>
        !after.gone.includes(id) &&
        !after.out.some((one) => one.request === request) &&
        !(after.flow.kind === "failed" && after.flow.id === id),
    ),
  "a revoked token is no longer asked about": ({ flow, gone }) => {
    const asked = askedId(flow);

    return asked !== null && gone.includes(asked);
  },
};

function walked() {
  const first: World = { flow: START, out: [], gone: [], requests: 0 };
  const broken = new Map<string, string>();
  const ends = new Set<string>();
  const seen = new Set([JSON.stringify(first)]);
  let layer: Array<readonly [World, ReadonlyArray<string>]> = [[first, []]];

  const walk = (before: World, trace: ReadonlyArray<string>) => {
    const reached: Array<readonly [World, ReadonlyArray<string>]> = [];

    for (const { name, after, wrong, ends: end } of Object.values(MOVES).flatMap((moves) =>
      moves(before),
    )) {
      const failed = Object.entries(PROMISES).flatMap(([promise, breaks]) =>
        breaks(after, before) ? [promise] : [],
      );

      for (const promise of [...failed, ...(typeof wrong === "string" ? [wrong] : [])]) {
        if (!broken.has(promise)) broken.set(promise, [...trace, name].join(" > "));
      }

      if (end !== undefined) ends.add(end);

      if (!seen.has(JSON.stringify(after))) {
        seen.add(JSON.stringify(after));
        reached.push([after, [...trace, name]]);
      }
    }

    return reached;
  };

  for (let depth = 0; depth < DEPTH; depth += 1) {
    layer = layer.flatMap(([world, trace]) => walk(world, trace));
  }

  return { broken, ends };
}

describe("revoking a token", () => {
  it("keeps its promises in every order of presses and answers", () => {
    const { broken, ends } = walked();

    assert.deepEqual(Object.fromEntries(broken), {});
    assert.deepEqual(
      [...ends].toSorted(),
      TOKENS.flatMap((id) => [`${id} refused`, `${id} revoked`]),
      "each token's revoke both failed and succeeded in the walk",
    );
  });
});
