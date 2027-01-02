import {
  addTransitionType,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { MouseEvent, RefObject } from "react";
import { z } from "zod";

import { itemIdOf, itemPath } from "../../../src/core/contract/item-path.ts";
import type { ShareArrival } from "../../../src/core/contract/share-address.ts";
import { WholeCount } from "../../../src/core/contract/whole-count.ts";
import { addressIn, arrivalAt, isItem, pathOf } from "./address.ts";
import { createListeners } from "./listeners.ts";
import type { Listeners } from "./listeners.ts";
import { reduceRoute, startRoute } from "./route-state.ts";
import type { Entry, RouteEvent, RouteState, RouteStep } from "./route-state.ts";

export const SCREEN_TRANSITION = "navigation";

export interface Route extends Pick<RouteState, "address" | "back" | "visit" | "opener"> {
  readonly path: string;
  readonly openId: number | null;
  readonly arrival: ShareArrival | null;
  readonly now: () => Pick<RouteState, "address" | "back" | "visit">;
  readonly watch: Listeners["subscribe"];
  readonly navigate: (to: string) => void;
  readonly step: (id: number) => void;
  readonly leave: () => void;
  readonly renew: () => void;
  readonly replace: (to: string, visit: number) => void;
  readonly refine: (to: string, visit: number) => void;
  readonly gone: (visit: number) => void;
  readonly deliver: (visit: number) => void;
  readonly hold: (visit: number) => void;
}

const EntrySchema = z
  .object({ back: z.string().nullable().catch(null), at: WholeCount.nullable().catch(null) })
  .catch({ back: null, at: null });

function entryHere(): Entry {
  return { address: addressIn(window.location), ...EntrySchema.parse(window.history.state) };
}

function written({ state, writes }: RouteStep): RouteState {
  for (const { kind, address, back, at } of writes) {
    if (kind === "push") window.history.pushState({ back, at }, "", address);
    else window.history.replaceState({ back, at }, "", address);
  }

  return state;
}

export function enterRoute(): RouteState {
  return written(startRoute(entryHere()));
}

function usePopstate(live: RefObject<RouteState>, moved: () => void, draw: () => void): void {
  useEffect(() => {
    let pending: number | undefined;

    const arrive = () => {
      live.current = written(reduceRoute(live.current, { kind: "arrive", entry: entryHere() }));
      moved();
      window.clearTimeout(pending);
      // React renders a transition that starts inside a popstate event synchronously, which shows a Suspense fallback: https://github.com/react/react/blob/v19.3.1/packages/react-dom-bindings/src/client/ReactFiberConfigDOM.js#L788
      pending = window.setTimeout(draw, 0);
    };

    window.addEventListener("popstate", arrive);

    return () => {
      window.clearTimeout(pending);
      window.removeEventListener("popstate", arrive);
    };
  }, [draw, live, moved]);
}

function useRouteState(entered: RouteState) {
  const [drawn, setDrawn] = useState(entered);
  const live = useRef(entered);
  const shown = useRef(entered.address);
  const [{ subscribe: watch, tell: moved }] = useState(createListeners);

  const draw = useCallback(() => {
    const next = live.current;

    startTransition(() => {
      if (isItem(shown.current) !== isItem(next.address)) addTransitionType(SCREEN_TRANSITION);
      setDrawn(next);
    });
  }, []);

  const send = useCallback(
    (event: RouteEvent) => {
      const before = live.current;
      const next = written(reduceRoute(before, event));
      live.current = next;

      if (next.visit !== before.visit || next.address !== before.address) {
        moved();
        draw();
      }
    },
    [draw, moved],
  );

  useLayoutEffect(() => {
    shown.current = drawn.address;
    send({ kind: "drawn", drawn });
  }, [drawn, send]);

  usePopstate(live, moved, draw);

  return { drawn, live, send, watch };
}

function useActions({ live, send, watch }: Omit<ReturnType<typeof useRouteState>, "drawn">) {
  return useMemo(
    () => ({
      now: () => live.current,
      watch,
      navigate: (to: string) => {
        send({ kind: "open", to });
      },
      step: (id: number) => {
        send({ kind: "step", to: itemPath(id) });
      },
      leave: () => {
        send({ kind: "leave" });
      },
      renew: () => {
        send({ kind: "renew" });
      },
      replace: (to: string, visit: number) => {
        send({ kind: "replace", to, visit });
      },
      refine: (to: string, visit: number) => {
        send({ kind: "refine", to, visit });
      },
      gone: (visit: number) => {
        send({ kind: "gone", visit });
      },
      deliver: (visit: number) => {
        send({ kind: "deliver", visit });
      },
      hold: (visit: number) => {
        send({ kind: "hold", visit });
      },
    }),
    [live, send, watch],
  );
}

export function useRouting(entered: RouteState): Route {
  const { drawn, ...moves } = useRouteState(entered);
  const actions = useActions(moves);
  const { address, back, visit, opener } = drawn;

  return useMemo(() => {
    const path = pathOf(address);

    return {
      address,
      back,
      visit,
      opener,
      path,
      openId: itemIdOf(path),
      arrival: arrivalAt(address),
      ...actions,
    };
  }, [actions, address, back, opener, visit]);
}

export function hasModifier({
  metaKey,
  ctrlKey,
  shiftKey,
  altKey,
}: Readonly<Pick<KeyboardEvent, "metaKey" | "ctrlKey" | "shiftKey" | "altKey">>): boolean {
  return metaKey || ctrlKey || shiftKey || altKey;
}

export function useInternalLink(open: (event: MouseEvent<HTMLAnchorElement>) => void) {
  return useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      if (event.button !== 0 || hasModifier(event)) {
        return;
      }

      event.preventDefault();
      open(event);
    },
    [open],
  );
}
