import type { TestContext } from "vitest";

import { NOW_HEADER } from "../src/core/contract/access-contract.ts";
import { setUnauthorizedListener } from "../web/src/base/calls.ts";
import { hearInstanceTime } from "../web/src/base/instance-clock.ts";
import { libraryDeletions } from "../web/src/store/library-deletions.ts";
import type { PressedItem } from "../web/src/store/pressed-item.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { signInOf } from "./guarded-delete-fixtures.ts";
import { Instance } from "./instance.ts";
import { keptGlobals } from "./kept-globals.ts";
import { listening } from "./loopback-server.ts";
import { storedItem } from "./reading-fixtures.ts";

const TITLE = "Private title";

export interface Way {
  readonly library?: string;
  readonly signIn?: string;
  readonly cookie?: string;
  readonly route?: string;
  readonly aheadMs?: number;
  readonly processing?: true;
}

async function reachedBy(
  t: TestContext,
  instance: Instance,
  { cookie = instance.ownerCookie, route = "delete" }: Way,
): Promise<void> {
  const server = await listening((request) => instance.fetch(request));
  const send = globalThis.fetch;

  t.onTestFinished(() => server.stop());
  fetchStandIn((path, init) => {
    const headers = new Headers(init.headers);

    headers.set("cookie", cookie);
    headers.set("origin", server.url);

    return send(`${server.url}${path.replace(/delete$/u, route)}`, { ...init, headers });
  });
}

function pageTimers(t: TestContext) {
  const timers = new Map<number, () => void>();
  const waits: Array<number> = [];
  let next = 0;

  t.onTestFinished(keptGlobals(["window"]));
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      setTimeout: (run: () => void, ms: number) => {
        next += 1;
        waits.push(ms);
        timers.set(next, run);

        return next;
      },
      clearTimeout: (timer: number) => {
        timers.delete(timer);
      },
    },
  });

  return { timers, waits };
}

export async function deletingPage(t: TestContext, way: Way = {}) {
  const instance = await Instance.start();

  t.onTestFinished(() => instance.close());
  await instance.setUp();

  const id = await storedItem(instance.core.db, { title: TITLE });
  const signIn = way.signIn ?? (await signInOf(instance));
  const library = way.library ?? instance.database.libraryName();
  const events: Array<string> = [];
  const notes = (event: string) => () => {
    events.push(event);
  };
  const { timers, waits } = pageTimers(t);

  await reachedBy(t, instance, way);
  hearInstanceTime(new Headers({ [NOW_HEADER]: String(Date.now() + (way.aheadMs ?? 0)) }));
  setUnauthorizedListener(notes("signed out"));
  t.onTestFinished(() => {
    setUnauthorizedListener(null);
  });

  const deletions = libraryDeletions(
    { name: library, recheck: notes("reads the session again") },
    { current: signIn },
    () => ({
      take: ({ revision }) => {
        events.push(`takes revision ${String(revision)}`);
      },
      confirm: () => Promise.resolve(true),
      reload: notes("reads the list again"),
    }),
    () => {},
  );
  const pressed: PressedItem = {
    id,
    revision: 0,
    title: TITLE,
    processing: way.processing ?? false,
  };

  return {
    instance,
    id,
    library,
    events,
    waits,
    deletions,
    press: () => {
      deletions.press(pressed);
      [...timers.values()].at(-1)?.();
    },
    pressOnly: (item: number) => deletions.press({ ...pressed, id: item }),
    undoWindowEnds: () => {
      for (const run of Array.from(timers.values())) run();
      timers.clear();
    },
  };
}
