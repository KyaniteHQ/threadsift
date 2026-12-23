import { LIBRARY_PATH, canonical, isItem, refined, returnAddress, settled } from "./address.ts";

export interface Entry {
  readonly address: string;
  readonly back: string | null;
}

export interface Opener {
  readonly page: string;
  readonly link: string;
}

export interface RouteState extends Entry {
  readonly opener: Opener | null;
  readonly visit: number;
  readonly drawn: number;
  readonly held: boolean;
}

export type Write = Entry & { readonly kind: "push" | "replace" };

export interface RouteStep {
  readonly state: RouteState;
  readonly writes: ReadonlyArray<Write>;
}

export type RouteEvent =
  | { readonly kind: "arrive"; readonly entry: Entry }
  | { readonly kind: "open"; readonly to: string }
  | { readonly kind: "step"; readonly to: string }
  | { readonly kind: "replace"; readonly to: string; readonly visit: number }
  | { readonly kind: "refine"; readonly to: string; readonly visit: number }
  | { readonly kind: "leave" }
  | { readonly kind: "gone"; readonly visit: number }
  | { readonly kind: "deliver"; readonly visit: number }
  | { readonly kind: "hold"; readonly visit: number }
  | { readonly kind: "renew" }
  | { readonly kind: "drawn"; readonly drawn: number };

const NO_VISIT = 0;

function unmoved(state: RouteState): RouteStep {
  return { state, writes: [] };
}

function visited(now: RouteState, { address, back }: Entry): RouteState {
  const reading = isItem(now.address) || isItem(address);

  return {
    address,
    back,
    opener: reading ? now.opener : null,
    visit: now.visit + 1,
    drawn: now.drawn,
    held: false,
  };
}

function arrived(now: RouteState, entry: Entry): RouteStep {
  const address = canonical(entry.address);
  const back = entry.back !== null && isItem(address) ? returnAddress(entry.back) : null;

  return {
    state: visited(now, { address, back }),
    writes: address === entry.address ? [] : [{ kind: "replace", address, back }],
  };
}

function replaced(now: RouteState, entry: Entry): RouteStep {
  return { state: visited(now, entry), writes: [{ kind: "replace", ...entry }] };
}

function backFrom(now: RouteState): string | null {
  return isItem(now.address) ? now.back : settled(now.address);
}

function delivered(now: RouteState): RouteStep {
  const address = settled(now.address);

  return address === now.address
    ? unmoved(now)
    : {
        state: { ...now, address, held: false },
        writes: [{ kind: "replace", address, back: now.back }],
      };
}

function opened(now: RouteState, to: string): RouteStep {
  const address = settled(to);

  if (address === settled(now.address)) return unmoved(now);

  const entry = { address, back: isItem(address) ? backFrom(now) : null };
  const undrawnItem = isItem(now.address) && now.drawn !== now.visit;

  if (undrawnItem && isItem(address)) return replaced(now, entry);

  const opener = isItem(now.address) ? now.opener : { page: settled(now.address), link: address };

  return {
    state: {
      ...visited(now, entry),
      opener: isItem(address) || now.back === address ? opener : null,
    },
    writes: [...(now.held ? delivered(now).writes : []), { kind: "push", ...entry }],
  };
}

export function reduceRoute(now: RouteState, event: RouteEvent): RouteStep {
  if ("visit" in event && event.visit !== now.visit) return unmoved(now);

  switch (event.kind) {
    case "arrive":
      return arrived(now, event.entry);
    case "open":
      return opened(now, event.to);
    case "step":
      return isItem(now.address)
        ? replaced(now, { address: settled(event.to), back: now.back })
        : unmoved(now);
    case "replace": {
      const address = settled(event.to);

      return replaced(now, { address, back: isItem(address) ? now.back : null });
    }
    case "refine": {
      const entry = { address: refined(now.address, event.to), back: null };
      const { state, writes } = replaced(now, entry);

      return { state: { ...state, held: now.held }, writes };
    }
    case "leave":
      return isItem(now.address) ? opened(now, now.back ?? LIBRARY_PATH) : unmoved(now);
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
      return unmoved({ ...now, drawn: event.drawn });
    default:
      return event satisfies never;
  }
}

export function startRoute(entry: Entry): RouteStep {
  return arrived(
    { address: "/", back: null, opener: null, visit: NO_VISIT, drawn: NO_VISIT, held: false },
    entry,
  );
}
