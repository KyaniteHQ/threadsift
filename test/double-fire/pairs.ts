import type { Scenario } from "./scenario.ts";
import type { Loose } from "./world.ts";

const TIDIED: Loose = {
  why: "a tidying claimed before a Digest is published tidies that Digest too",
  line: /^. tid(?:yings|ied_items) |^~ search_parts .*kind="topic"|^~ items .*: topic_id "[^"]*" not "[^"]*"$/u,
};

const UPLOAD_LEFT: Loose = {
  why: "a Restore that waits for its upload holds nothing, so the library may fill before it is cancelled",
  line: /^\+ restores .*"cancelled"/u,
};

const TOKENLESS: Loose = {
  why: "a check that lost its worker and its token is claimed again once a token is saved",
  line: /^~ x_checks .*state "claimed" not "failed"/u,
};

const TOKEN_GONE: Loose = {
  why: "a link that was being opened when its token was revoked waits, and the owner can try it again",
  line: /^\+ waiting_links .*"next_try_at":null,.*"added_by_token":\d/u,
};

function looseFor(one: Scenario, two: Scenario): ReadonlyArray<Loose> {
  const covers = new Set([one.covers, two.covers]);

  return [
    ...(one.loose ?? []),
    ...(two.loose ?? []),
    ...(covers.has("job tidy") ? [TIDIED] : []),
    ...(one.base === "x" ? [TOKENLESS] : []),
    ...(covers.has("DELETE /api/tokens") ? [TOKEN_GONE] : []),
    ...(covers.has("POST /api/restore") ? [UPLOAD_LEFT] : []),
  ];
}

function pairOf(one: Scenario, two: Scenario): Scenario {
  return {
    name: `${one.name} + ${two.name}`,
    covers: one.covers,
    base: one.base,
    isPair: true,
    isCrossed: true,
    only: one.only ?? two.only,
    copies: one.copies === true || two.copies === true,
    pictures: one.pictures === true || two.pictures === true,
    tells: [...(one.tells ?? []), ...(two.tells ?? [])],
    says: [...(one.says ?? []), ...(two.says ?? [])],
    mixes: one.mixes ?? two.mixes,
    free: [...(one.free ?? []), ...(two.free ?? [])],
    loose: looseFor(one, two),
    arrange: one.arrange,
    arrangeOther: two.arrange,
    outside: (world) => {
      one.outside?.(world);
      two.outside?.(world);
    },
    fire: one.fire,
    other: two.fire,
  };
}

export function pairsOf(all: ReadonlyArray<Scenario>): ReadonlyArray<Scenario> {
  const single = all.filter(({ isPair, stormOnly }) => isPair !== true && stormOnly === undefined);

  return single.flatMap((one) =>
    single.flatMap((two) => (one !== two && one.base === two.base ? [pairOf(one, two)] : [])),
  );
}
