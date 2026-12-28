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

type Move = readonly [string, World];

const reduced = (world: World, event: RevokeEvent): World => ({
  ...world,
  flow: reduceRevoke(world.flow, event),
});

const listed = ({ gone }: World) => TOKENS.filter((id) => !gone.includes(id));

function ended(world: World, { request }: Request): World {
  return { ...world, out: world.out.filter((one) => one.request !== request) };
}

const MOVES: Record<RevokeEvent["kind"], (world: World) => ReadonlyArray<Move>> = {
  ask: (world) =>
    listed(world).map((id) => [`press Revoke on ${id}`, reduced(world, { kind: "ask", id })]),
  cancel: (world) =>
    listed(world).map((id) => [`press Cancel on ${id}`, reduced(world, { kind: "cancel", id })]),
  begin: (world) =>
    listed(world).map((id) => {
      const request = world.requests + 1;
      const next = reduced(world, { kind: "begin", id, request });

      return [
        `confirm ${id}`,
        next.flow === world.flow
          ? world
          : { ...next, out: [...world.out, { id, request }], requests: request },
      ];
    }),
  refuse: (world) =>
    world.out.map((sent) => [
      `the request for ${sent.id} fails`,
      reduced(ended(world, sent), { kind: "refuse", ...sent }),
    ]),
  revoked: (world) =>
    world.out.map((sent) => {
      const gone = [...world.gone, sent.id];
      const next = TOKENS.find((id) => !gone.includes(id)) ?? null;

      return [
        `the request for ${sent.id} succeeds`,
        reduced({ ...ended(world, sent), gone }, { kind: "revoked", ...sent, next }),
      ];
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
  "the confirmation on the screen starts a revoke": ({ flow, out, requests }) => {
    const id = askedId(flow);

    return (
      id !== null &&
      out.length === 0 &&
      reduceRevoke(flow, { kind: "begin", id, request: requests + 1 }).kind !== "revoking"
    );
  },
  "a revoked token is no longer asked about": ({ flow, gone }) => {
    const asked = askedId(flow);

    return asked !== null && gone.includes(asked);
  },
};

function brokenPromises(): Map<string, string> {
  const first: World = { flow: START, out: [], gone: [], requests: 0 };
  const broken = new Map<string, string>();
  const seen = new Set([JSON.stringify(first)]);
  let layer: Array<readonly [World, ReadonlyArray<string>]> = [[first, []]];

  const walk = (before: World, trace: ReadonlyArray<string>) => {
    const reached: Array<readonly [World, ReadonlyArray<string>]> = [];

    for (const [name, after] of Object.values(MOVES).flatMap((moves) => moves(before))) {
      for (const [promise, breaks] of Object.entries(PROMISES)) {
        if (!broken.has(promise) && breaks(after, before)) {
          broken.set(promise, [...trace, name].join(" > "));
        }
      }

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

  return broken;
}

describe("revoking a token", () => {
  it("keeps its promises in every order of presses and answers", () => {
    assert.deepEqual(Object.fromEntries(brokenPromises()), {});
  });
});
