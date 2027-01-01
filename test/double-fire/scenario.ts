import type { BaseName } from "./bases.ts";
import type { Facts, Json } from "./facts.ts";
import type { Answer, Loose, Target, Telling, World } from "./world.ts";

type Arrange = (world: World, facts: Facts) => Promise<Partial<Facts>>;

export type Act = (world: World, facts: Facts) => Promise<Answer | null>;

export interface Scenario {
  readonly name: string;
  readonly covers: string;
  readonly base: BaseName;
  readonly only?: Target | undefined;
  readonly copies?: boolean | undefined;
  readonly pictures?: boolean | undefined;
  readonly isPair?: boolean;
  readonly isCrossed?: boolean;
  readonly stormOnly?: string;
  readonly arrange?: Arrange | undefined;
  readonly arrangeOther?: Arrange | undefined;
  readonly outside?: ((world: World) => void) | undefined;
  readonly fire: Act;
  readonly other?: Act;
  readonly refuses?: Readonly<{ call: "fire" | "other"; why: string }>;
  readonly again?: string;
  readonly later?: string;
  readonly partial?: Loose;
  readonly mixes?: string | undefined;
  readonly free?: ReadonlyArray<string>;
  readonly loose?: ReadonlyArray<Loose>;
  readonly tells?: ReadonlyArray<Telling>;
  readonly says?: ReadonlyArray<Loose & { readonly answer: RegExp }>;
  readonly check?: ((world: World) => Promise<ReadonlyArray<string>>) | undefined;
  readonly drainMs?: number;
}

const READ_FROM_ITS_LINK =
  "digests|item_tags|media|related_items|search_parts|thread_comments|threads|x_authors|x_posts";

export const linesOfItem = (link: string, signs = "~"): RegExp =>
  new RegExp(
    `^(?:[${signs}] items |[~+-] (?:${READ_FROM_ITS_LINK}) ).*"https://${link}|^[+-] (?:files items file|tags|topics) `,
    "u",
  );

type Said<Value> = Value | ((facts: Facts) => Value);

function pathOf(path: string, facts: Facts): string {
  const numbers = new Map(Object.entries(facts).filter(([, value]) => typeof value === "number"));

  return path.replaceAll(/:([a-zA-Z]+)/gu, (_, name: string) => String(numbers.get(name)));
}

const bodyOf = (body: Said<Json>, facts: Facts): Json =>
  typeof body === "function" ? body(facts) : body;

export const call =
  (method: string, path: string, body: Said<Json> = null): Act =>
  (world, facts) =>
    world.send(method, pathOf(path, facts), bodyOf(body, facts));

export const asAgent =
  (method: string, path: string, body: Said<Json> = null): Act =>
  (world, facts) =>
    world.fromBot(method, pathOf(path, facts), bodyOf(body, facts), facts.token);

export const ready =
  (act: (world: World, facts: Facts) => Promise<object | string | null>): Arrange =>
  async (world, facts) => {
    await act(world, facts);

    return {};
  };
