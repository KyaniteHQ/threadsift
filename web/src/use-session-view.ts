import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";

import { fetchSession } from "./access-api.ts";
import { setUnauthorizedListener } from "./calls.ts";
import { useSessionDatabase } from "./database-context.ts";
import {
  enterDatabase,
  forgetLibraryEntries,
  forgetTabDraftsOfOtherLibraries,
  observedLater,
} from "./database-storage.ts";
import { UNREACHABLE, libraryOf, reduceSession, startSession } from "./session-state.ts";
import type { SessionEvent, View } from "./session-state.ts";
import { useFlow } from "./use-flow.ts";

const CHECK_DEADLINE_MS = 10_000;

async function readSession(check: Readonly<AbortController>) {
  try {
    return await fetchSession(
      AbortSignal.any([check.signal, AbortSignal.timeout(CHECK_DEADLINE_MS)]),
    );
  } catch {
    return UNREACHABLE;
  }
}

interface Flow {
  readonly send: (event: SessionEvent) => boolean;
  readonly read: () => Readonly<{ view: View }>;
  readonly live: RefObject<Readonly<AbortController> | null>;
}

function heldLibrary(flow: Readonly<Flow>, library: string, startedAt: number): boolean {
  return libraryOf(flow.read().view) === library && enterDatabase(library, startedAt);
}

async function answer(check: Readonly<AbortController>, flow: Readonly<Flow>) {
  const startedAt = Date.now();
  const view = await readSession(check);
  const library = view.state === "signed-in" ? view.database : null;
  const stale = library !== null && !observedLater(library, startedAt);
  const event = { kind: "answer", check, view, stale, startedAt, arrivedAt: Date.now() } as const;

  if (!flow.send(event) || library === null) return;

  if (!heldLibrary(flow, library, startedAt)) begin(flow, "check");
}

function begin(flow: Readonly<Flow>, kind: "check" | "logged-out" | "signed-in") {
  const check = new AbortController();

  flow.live.current?.abort();
  flow.send({ kind, check });
  follow(flow, check);
}

function follow(flow: Readonly<Flow>, check: Readonly<AbortController>) {
  flow.live.current = check;
  void answer(check, flow);
}

function useObserving() {
  const [flow, send, read] = useFlow(reduceSession, startSession(), true);
  const live = useRef<Readonly<AbortController> | null>(null);
  const observing = useMemo(() => ({ send, read, live }), [send, read]);

  useEffect(
    () => () => {
      live.current?.abort();
    },
    [],
  );

  return [flow, observing] as const;
}

export function useSessionView() {
  const [loginNotice, setLoginNotice] = useState<string>();
  const [flow, observing] = useObserving();

  const refresh = useCallback(() => {
    begin(observing, "check");
  }, [observing]);

  useEffect(refresh, [refresh]);

  const signedIn = useCallback(() => {
    setLoginNotice(undefined);
    begin(observing, "signed-in");
  }, [observing]);

  const unauthorized = useCallback(() => {
    const check = new AbortController();

    if (observing.send({ kind: "unauthorized", check })) follow(observing, check);
  }, [observing]);

  useUnauthorized(unauthorized);
  useTabDraftsFollowLibrary();

  const loggedOut = useCallback(
    (notice?: string) => {
      setLoginNotice(notice);
      begin(observing, "logged-out");
      forgetLibraryEntries();
    },
    [observing],
  );

  const adopt = useAdopt(observing);
  const database = useSessionDatabase(flow, { recheck: refresh, adopt });

  return { view: flow.view, loginNotice, database, refresh, signedIn, loggedOut };
}

function useAdopt(flow: Readonly<Flow>) {
  return useCallback(
    (library: string, startedAt: number): boolean => {
      if (!observedLater(library, startedAt)) return false;

      flow.send({ kind: "adopt", database: library, startedAt, arrivedAt: Date.now() });

      return heldLibrary(flow, library, startedAt);
    },
    [flow],
  );
}

function useUnauthorized(listener: () => void) {
  useEffect(() => {
    setUnauthorizedListener(listener);

    return () => {
      setUnauthorizedListener(null);
    };
  }, [listener]);
}

function useTabDraftsFollowLibrary() {
  useEffect(() => {
    const leaving = new AbortController();

    for (const kind of ["storage", "pageshow"] as const) {
      addEventListener(kind, forgetTabDraftsOfOtherLibraries, { signal: leaving.signal });
    }

    return () => {
      leaving.abort();
    };
  }, []);
}
