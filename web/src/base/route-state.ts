import {
  LIBRARY_PATH,
  canonical,
  isItem,
  refined,
  returnAddress,
  settingAt,
  settled,
} from "./address.ts";

interface Place {
  readonly address: string;
  readonly back: string | null;
}

export interface Entry extends Place {
  readonly at: number | null;
}

export interface Opener {
  readonly page: string;
  readonly link: string;
}

type Openers = ReadonlyArray<Readonly<{ at: number; opener: Opener }>>;

interface Shown extends Place {
  readonly opener: Opener | null;
  readonly visit: number;
}

export interface RouteState extends Shown {
  readonly at: number;
  readonly openers: Openers;
  readonly drawn: Shown;
  readonly arrived: boolean;
  readonly held: boolean;
}

export type Write = Place & { readonly kind: "push" | "replace"; readonly at: number };

export interface RouteStep {
  readonly state: RouteState;
  readonly writes: ReadonlyArray<Write>;
}

export type RouteEvent =
  | { readonly kind: "arrive"; readonly entry: Entry }
  | { readonly kind: "open"; readonly to: string }
  | { readonly kind: "replace"; readonly to: string; readonly visit: number }
  | { readonly kind: "rename"; readonly to: string; readonly visit: number }
  | { readonly kind: "refine"; readonly to: string; readonly visit: number }
  | { readonly kind: "leave" }
  | { readonly kind: "gone"; readonly visit: number }
  | { readonly kind: "deliver"; readonly visit: number }
  | { readonly kind: "hold"; readonly visit: number }
  | { readonly kind: "renew" }
  | { readonly kind: "drawn"; readonly drawn: Shown };

const NOTHING_DRAWN: Shown = { address: "", back: null, opener: null, visit: 0 };

function unmoved(state: RouteState): RouteStep {
  return { state, writes: [] };
}

function shownOf({ address, back, opener, visit }: Shown): Shown {
  return { address, back, opener, visit };
}

function visited(now: RouteState, { address, back }: Place): RouteState {
  const reading = isItem(now.address) || isItem(address);

  return {
    ...now,
    address,
    back,
    opener: reading ? now.opener : null,
    visit: now.visit + 1,
    arrived: false,
    held: false,
  };
}

function openersAt(openers: Openers, at: number, opener: Opener | null): Openers {
  const before = openers.filter((each) => each.at < at);

  return opener === null ? before : [...before, { at, opener }];
}

function followedInPage(now: RouteState): RouteStep {
  const { address, back, opener } = now;
  const at = now.at + 1;

  return {
    state: { ...now, at, openers: openersAt(now.openers, at, opener) },
    writes: [{ kind: "replace", address, back, at }],
  };
}

function arrived(now: RouteState, entry: Entry): RouteStep {
  const address = canonical(entry.address);
  const madeByBrowser = entry.at === null && entry.back === null && entry.address !== address;

  if (madeByBrowser && address === now.address) return followedInPage(now);

  const back = entry.back !== null && isItem(address) ? returnAddress(entry.back) : null;
  const at = entry.at ?? 0;
  const openers = entry.at === null ? [] : now.openers;
  const state = { ...visited(now, { address, back }), at, openers, arrived: true };

  return {
    state: isItem(address)
      ? { ...state, opener: openers.find((each) => each.at === at)?.opener ?? null }
      : state,
    writes:
      address === entry.address && entry.at !== null
        ? []
        : [{ kind: "replace", address, back, at }],
  };
}

function replaced(now: RouteState, { address, back }: Place): RouteStep {
  return {
    state: visited(now, { address, back }),
    writes: [{ kind: "replace", address, back, at: now.at }],
  };
}

function renamed(now: RouteState, address: string): RouteStep {
  return {
    state: { ...now, address, back: null },
    writes: [{ kind: "replace", address, back: null, at: now.at }],
  };
}

function backFrom({ address, back }: Place): string | null {
  return isItem(address) ? back : settled(address);
}

function delivered(now: RouteState): RouteStep {
  const address = settled(now.address);

  return address === now.address
    ? unmoved(now)
    : {
        state: { ...now, address, held: false },
        writes: [{ kind: "replace", address, back: now.back, at: now.at }],
      };
}

function pushed(now: RouteState, { address, back }: Place, opener: Opener | null): RouteStep {
  const at = now.at + 1;
  const openers = openersAt(now.openers, at, isItem(address) ? opener : null);

  return {
    state: { ...visited(now, { address, back }), at, opener, openers },
    writes: [...(now.held ? delivered(now).writes : []), { kind: "push", address, back, at }],
  };
}

function isUndrawn({ drawn, visit }: RouteState): boolean {
  return drawn.visit !== visit;
}

function isArriving(now: RouteState): boolean {
  return now.arrived && isUndrawn(now);
}

function pageOnScreen(now: RouteState): Shown {
  return isUndrawn(now) && (now.arrived || isItem(now.address)) ? now.drawn : now;
}

function openedItem(now: RouteState, address: string): RouteStep {
  const from = pageOnScreen(now);
  const place = { address, back: backFrom(from) };
  const opener = isItem(from.address)
    ? from.opener
    : { page: settled(from.address), link: address };

  if (from === now || now.arrived) return pushed(now, place, opener);

  const { state, writes } = replaced(now, place);

  return { state: { ...state, opener, openers: openersAt(now.openers, now.at, opener) }, writes };
}

function opened(now: RouteState, to: string): RouteStep {
  const address = settled(to);

  const toItem = isItem(address);

  if (address === settled(now.address) && !(toItem && isArriving(now))) {
    return unmoved(settingAt(address) === null ? now : visited(now, now));
  }

  if (toItem) return openedItem(now, address);

  return pushed(
    now,
    { address: canonical(to), back: null },
    now.back === address ? now.opener : null,
  );
}

export function reduceRoute(now: RouteState, event: RouteEvent): RouteStep {
  if ("visit" in event && event.visit !== now.visit) return unmoved(now);

  switch (event.kind) {
    case "arrive":
      return arrived(now, event.entry);
    case "open":
      return opened(now, event.to);
    case "replace": {
      const address = settled(event.to);

      return replaced(now, { address, back: isItem(address) ? now.back : null });
    }
    case "rename":
      return renamed(now, settled(event.to));
    case "refine": {
      const entry = { address: refined(now.address, event.to), back: null };
      const { state, writes } = replaced(now, entry);

      return { state: { ...state, held: now.held }, writes };
    }
    case "leave":
      return isItem(now.address) && !isArriving(now)
        ? opened(now, now.back ?? LIBRARY_PATH)
        : unmoved(now);
    case "gone":
      return isItem(now.address)
        ? replaced(now, { address: now.back ?? LIBRARY_PATH, back: null })
        : unmoved(now);
    case "deliver":
      return delivered(now);
    case "hold":
      return unmoved({ ...now, held: true });
    case "renew":
      return unmoved(visited(now, now));
    case "drawn":
      return unmoved({ ...now, drawn: shownOf(event.drawn) });
    default:
      return event satisfies never;
  }
}

export function startRoute(entry: Entry): RouteStep {
  const { state, writes } = arrived(
    {
      ...NOTHING_DRAWN,
      at: 0,
      openers: [],
      drawn: NOTHING_DRAWN,
      arrived: false,
      held: false,
    },
    entry,
  );

  return { state: { ...state, drawn: shownOf(state) }, writes };
}
