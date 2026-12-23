import { addressIn } from "../web/src/address.ts";
import { reduceRoute, startRoute } from "../web/src/route-state.ts";
import type { Entry, RouteEvent, RouteState, RouteStep } from "../web/src/route-state.ts";

export interface Tab {
  readonly entries: ReadonlyArray<Entry>;
  readonly at: number;
  readonly state: RouteState;
}

const entryAt = (entries: ReadonlyArray<Entry>, at: number): Entry => {
  const entry = entries[at];

  if (entry === undefined) throw new Error("no entry " + String(at));

  return entry;
};

const written = (
  { entries, at }: Readonly<Pick<Tab, "entries" | "at">>,
  { state, writes }: RouteStep,
): Tab => {
  const tab = { entries: [...entries], at };

  for (const { kind, address, back, at: place } of writes) {
    if (kind === "push") tab.at += 1;
    tab.entries = [
      ...tab.entries.slice(0, tab.at),
      { address, back, at: place },
      ...(kind === "push" ? [] : tab.entries.slice(tab.at + 1)),
    ];
  }

  return { ...tab, state };
};

export const openTab = (address: string, back: string | null = null): Tab => {
  const entry = { address, back, at: null };

  return written({ entries: [entry], at: 0 }, startRoute(entry));
};

export const send = (tab: Tab, event: RouteEvent): Tab =>
  written(tab, reduceRoute(tab.state, event));

export const drawn = (tab: Tab): Tab => send(tab, { kind: "drawn", drawn: tab.state });

export const travel = (tab: Tab, by: number): Tab => {
  const at = tab.at + by;
  const entry = entryAt(tab.entries, at);

  return written({ entries: tab.entries, at }, reduceRoute(tab.state, { kind: "arrive", entry }));
};

export const followFragment = ({ entries, at, state }: Tab, fragment: "#" | "#part"): Tab => {
  const followed = new URL(`${entryAt(entries, at).address}${fragment}`, "https://app.test");
  const entry = { address: addressIn(followed), back: null, at: null };

  return written(
    { entries: [...entries.slice(0, at + 1), entry], at: at + 1 },
    reduceRoute(state, { kind: "arrive", entry }),
  );
};

export const refreshed = (tab: Tab): Tab => written(tab, startRoute(entryAt(tab.entries, tab.at)));

export const canTravel = (tab: Tab, by: number): boolean => tab.entries[tab.at + by] !== undefined;

export const open = (tab: Tab, to: string): Tab => drawn(send(tab, { kind: "open", to }));

export const leave = (tab: Tab): Tab => drawn(send(tab, { kind: "leave" }));

export const addressesOf = (tab: Tab): ReadonlyArray<string> =>
  tab.entries.map(({ address }) => address);
