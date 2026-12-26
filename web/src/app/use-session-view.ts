import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";

import { setUnauthorizedListener } from "../base/calls.ts";
import { dropEarly } from "../base/early-reads.ts";
import { useFlow } from "../base/use-flow.ts";
import { fetchSession } from "../data/access-api.ts";
import { useSessionDatabase } from "../data/database-context.ts";
import { libraryEnteredSince } from "../data/entered-library.ts";
import type { Observation } from "../data/entered-library.ts";
import { resumeActivation, settleActivation, stopActivation } from "../data/held-activation.ts";
import {
  enterDatabase,
  forgetLibraryEntries,
  forgetTabNotesOfOtherLibraries,
} from "../data/library-switch.ts";
import { UNREACHABLE, libraryOf, reduceSession, startSession } from "../data/session-state.ts";
import type { SessionEvent, View } from "../data/session-state.ts";
import { reconcileDrafts } from "../data/unsaved-notes.ts";
import type { SignOutOwner, SignOutRun } from "../frame/shell-context.ts";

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
  readonly read: () => Readonly<{ view: View; signIn: number }>;
  readonly live: RefObject<Readonly<AbortController> | null>;
  readonly askedAt: () => number;
}

function shows(flow: Readonly<Flow>, event: SessionEvent, library: string): boolean {
  flow.send(event);

  return libraryOf(flow.read().view) === library;
}

async function answer(check: Readonly<AbortController>, flow: Readonly<Flow>) {
  const startedAt = flow.askedAt();
  const view = await readSession(check);
  const arrivedAt = Date.now();
  const library = libraryOf(view);

  if (flow.live.current === check) dropEarly((_, database) => database !== library);

  const event = { kind: "answer", check, view, startedAt, arrivedAt } as const;

  if (view.state !== "signed-in") {
    if (view.state !== "signed-out" || !libraryEnteredSince(startedAt)) flow.send(event);
    else if (flow.live.current === check) begin(flow, "check");
    return;
  }

  const { database } = view;
  const entered = await enterDatabase({ database, startedAt, arrivedAt }, () =>
    shows(flow, event, database),
  );

  if (!entered && flow.live.current === check) begin(flow, "check");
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

function useAskedAt() {
  const preloaded = useRef(true);

  return useCallback(() => {
    const askedAt = preloaded.current ? Math.round(performance.timeOrigin) : Date.now();

    preloaded.current = false;

    return askedAt;
  }, []);
}

function useObserving() {
  const [flow, send, read] = useFlow(reduceSession, startSession(), true);
  const live = useRef<Readonly<AbortController> | null>(null);
  const askedAt = useAskedAt();
  const observing = useMemo(() => ({ send, read, live, askedAt }), [send, read, askedAt]);

  useEffect(
    () => () => {
      live.current?.abort();
    },
    [],
  );

  return [flow, observing] as const;
}

export function useSessionView(onSignedIn: () => void, onSignedOut: () => void) {
  const [loginNotice, setLoginNotice] = useState<string>();
  const [flow, observing] = useObserving();

  const refresh = useCallback(() => {
    begin(observing, "check");
  }, [observing]);

  useEffect(refresh, [refresh]);

  const signedIn = useCallback(() => {
    onSignedIn();
    setLoginNotice(undefined);
    begin(observing, "signed-in");
  }, [observing, onSignedIn]);

  useUnauthorizedAnswer(observing);
  useTabNotesFollowLibrary();

  const signOut = useSigningOut(observing, setLoginNotice, onSignedOut);

  const adopt = useAdopt(observing);
  const database = useSessionDatabase(flow, { recheck: refresh, adopt });

  return { view: flow.view, loginNotice, database, refresh, signedIn, signOut };
}

function useSigningOut(
  observing: Readonly<Flow>,
  setLoginNotice: (notice: string | undefined) => void,
  onSignedOut: () => void,
): SignOutOwner {
  const [running, setRunning] = useState(false);
  const outstanding = useRef(false);

  const start = useCallback((): SignOutRun | null => {
    if (outstanding.current) return null;

    outstanding.current = true;
    setRunning(true);
    stopActivation();

    const { signIn } = observing.read();
    const current = () => observing.read().signIn === signIn;
    const settle = () => {
      outstanding.current = false;
      setRunning(false);
    };

    return {
      finish: (notice) => {
        settle();

        if (!current()) return;

        setLoginNotice(notice);
        begin(observing, "logged-out");
        void forgetLibraryEntries(current);
        onSignedOut();
      },
      fail: () => {
        settle();
        resumeActivation();
      },
    };
  }, [observing, onSignedOut, setLoginNotice]);

  return useMemo(() => ({ running, start }), [running, start]);
}

function useAdopt(flow: Readonly<Flow>) {
  return useCallback(
    (observed: Readonly<Observation>, publish: (switching: () => boolean) => boolean) =>
      enterDatabase(observed, () =>
        publish(() => shows(flow, { kind: "adopt", ...observed }, observed.database)),
      ),
    [flow],
  );
}

function useUnauthorizedAnswer(observing: Readonly<Flow>) {
  const unauthorized = useCallback(() => {
    const swap = async () => {
      if (await settleActivation()) return;

      const check = new AbortController();

      if (observing.send({ kind: "unauthorized", check })) follow(observing, check);
    };

    void swap();
  }, [observing]);

  useUnauthorized(unauthorized);
}

function useUnauthorized(listener: () => void) {
  useEffect(() => {
    setUnauthorizedListener(listener);

    return () => {
      setUnauthorizedListener(null);
    };
  }, [listener]);
}

function useTabNotesFollowLibrary() {
  useEffect(() => {
    const leaving = new AbortController();

    reconcileDrafts();

    for (const kind of ["storage", "pageshow"] as const) {
      addEventListener(kind, forgetTabNotesOfOtherLibraries, { signal: leaving.signal });
    }

    return () => {
      leaving.abort();
    };
  }, []);
}
