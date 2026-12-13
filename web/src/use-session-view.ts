import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import { fetchSession } from "./access-api.ts";
import { setUnauthorizedListener } from "./calls.ts";
import { useSessionDatabase } from "./database-context.ts";
import {
  enterDatabase,
  forgetLibraryEntries,
  forgetTabDraftsOfOtherLibraries,
  supersededEntry,
} from "./database-storage.ts";
import { UNREACHABLE, reduceSession, startSession } from "./session-state.ts";
import type { SessionEvent } from "./session-state.ts";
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

async function answer(check: Readonly<AbortController>, send: (event: SessionEvent) => boolean) {
  const askedAt = Date.now();
  const view = await readSession(check);

  if (send({ kind: "answer", check, view, askedAt }) && view.state === "signed-in") {
    enterDatabase(view.database, askedAt);
  }
}

function begin(
  live: RefObject<Readonly<AbortController> | null>,
  send: (event: SessionEvent) => boolean,
  kind: "check" | "logged-out" | "signed-in",
) {
  const check = new AbortController();

  live.current?.abort();
  live.current = check;
  send({ kind, check });
  void answer(check, send);
}

export function useSessionView() {
  const [loginNotice, setLoginNotice] = useState<string>();
  const [flow, send] = useFlow(reduceSession, startSession(), true);
  const live = useRef<Readonly<AbortController> | null>(null);

  const refresh = useCallback(() => {
    begin(live, send, "check");
  }, [send]);

  useEffect(
    () => () => {
      live.current?.abort();
    },
    [],
  );

  useEffect(refresh, [refresh]);

  const signedIn = useCallback(() => {
    setLoginNotice(undefined);
    begin(live, send, "signed-in");
  }, [send]);

  const unauthorized = useCallback(() => {
    const check = new AbortController();

    if (send({ kind: "unauthorized", check })) {
      live.current = check;
      void answer(check, send);
    }
  }, [send]);

  useUnauthorized(unauthorized);
  useTabDraftsFollowLibrary();

  const loggedOut = useCallback(
    (notice?: string) => {
      setLoginNotice(notice);
      begin(live, send, "logged-out");
      forgetLibraryEntries();
    },
    [send],
  );

  const adopt = useAdopt(send);
  const database = useSessionDatabase(flow, { recheck: refresh, adopt });

  return { view: flow.view, loginNotice, database, refresh, signedIn, loggedOut };
}

function useAdopt(send: (event: SessionEvent) => boolean) {
  return useCallback(
    (library: string, askedAt: number) => {
      if (supersededEntry(library, askedAt)) return;
      if (send({ kind: "adopt", database: library, askedAt })) enterDatabase(library, askedAt);
    },
    [send],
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
