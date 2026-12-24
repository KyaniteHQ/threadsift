import type { TestContext } from "node:test";

import type { FunctionComponent } from "react";

import { media } from "../src/core/kernel/schema.ts";
import { DatabaseContext } from "../web/src/database-context.ts";
import { LibraryStoreContext, useNewLibraryStore } from "../web/src/library-store.ts";
import { signInOf } from "./guarded-delete-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, until } from "./library-fixtures.ts";
import { SIGNED_IN, drawn, giveWindow, openOn } from "./react-page.ts";

const { createElement, useLayoutEffect } = await import("react");

export const TOPIC = "pictured";

export const STAYS = { replace: () => {}, visit: 1 } as const;

type Store = ReturnType<typeof useNewLibraryStore>;

type Picture = string | null;

type Shows = (picture: Picture, items: ReadonlyArray<number | null>) => void;

export type PictureOf = FunctionComponent<Readonly<{ shows: Shows }>>;

interface LibraryProps {
  readonly draws: PictureOf;
  readonly shows: Shows;
  readonly holds: (store: Store) => void;
}

function Library({ draws, shows, holds }: LibraryProps) {
  const store = useNewLibraryStore();

  useLayoutEffect(() => {
    holds(store);
  });

  return createElement(LibraryStoreContext, { value: store }, createElement(draws, { shows }));
}

export async function storedPicture(db: Instance["core"]["db"], itemId: number, file: string) {
  await db.insert(media).values({
    itemId,
    kind: "image",
    sourceUrl: file,
    position: 0,
    outcome: "stored",
    fileKey: `items/${String(itemId)}/${file}`,
    contentType: "image/png",
    size: 1,
    alt: file,
  });
}

async function pictured(t: TestContext) {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  t.after(() => instance.close());
  await instance.setUp();

  const older = await paste(instance, "older", { title: "Older", topic: TOPIC });
  const newer = await paste(instance, "newer", { title: "Newer", topic: TOPIC });

  await storedPicture(instance.core.db, older, "older.png");
  await storedPicture(instance.core.db, newer, "newer.png");

  return { instance, item: await instance.settledItem(newer) };
}

function heldTimers() {
  const waits: Array<() => void> = [];
  const polls = new Map<number, () => void>();
  let last = 0;

  giveWindow("setTimeout", (run: () => void) => waits.push(run));
  giveWindow("clearTimeout", () => {});
  giveWindow("setInterval", (run: () => void) => {
    last += 1;
    polls.set(last, run);

    return last;
  });
  giveWindow("clearInterval", (timer: number) => {
    polls.delete(timer);
  });

  return { waits, polls };
}

function answersOf(t: TestContext, instance: Instance) {
  const asked: Array<string> = [];
  const late = new Map<string, () => Promise<null>>();

  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    asked.push(path);

    const answer = await instance.request(path, init);
    const wait = late.get(path);

    late.delete(path);
    await wait?.();

    return answer;
  });

  return {
    asked,
    hold: (path: string) => {
      const release = Promise.withResolvers<null>();

      late.set(path, () => release.promise);

      return {
        read: () =>
          until(
            `the page read ${path} while its answer was held`,
            () => ({ waiting: late.has(path), asked }),
            ({ waiting }) => !waiting,
          ),
        release: () => {
          release.resolve(null);
        },
      };
    },
  };
}

export async function picturePage(t: TestContext, page: Readonly<Element>, draws: PictureOf) {
  const { instance, item } = await pictured(t);
  const { id, revision } = item;
  const { waits, polls } = heldTimers();
  const { asked, hold } = answersOf(t, instance);
  const pictures: Array<Picture> = [];
  let drawnItems: ReadonlyArray<number | null> = [];
  let store: Store | null = null;

  const poll = async () => {
    for (const run of polls.values()) run();
    await drawn();
  };

  const { close } = await openOn(
    page,
    createElement(
      DatabaseContext,
      {
        value: {
          ...SIGNED_IN,
          name: instance.database.libraryName(),
          signIn: await signInOf(instance),
        },
      },
      createElement(Library, {
        draws,
        shows: (picture, items) => {
          drawnItems = items;
          if (pictures.at(-1) !== picture) pictures.push(picture);
        },
        holds: (held) => {
          store = held;
        },
      }),
    ),
  );

  return {
    instance,
    close,
    hold,
    poll,
    picture: () => pictures.at(-1),
    holdsDeleted: () => drawnItems.includes(id),
    shows: (picture: Picture) =>
      until(
        `the page shows ${picture ?? "no picture"}`,
        () => {
          const at = pictures.indexOf(picture);

          if (at >= 0) pictures.splice(0, at);

          return Promise.resolve({ at, pictures });
        },
        ({ at }) => at >= 0,
      ),
    press: () => {
      store?.deletions.press({ id, revision, title: "Newer", processing: false });
    },
    undo: () => {
      store?.deletions.keep(id);
    },
    send: () => {
      waits.at(-1)?.();
    },
    readsAgain: async () => {
      await until(
        "the page reads again after the delete",
        () => ({ hiding: store?.deletions.hidden().get(id), polls: polls.size }),
        ({ hiding, polls: running }) => hiding === "gone" && running > 0,
      );
      await poll();
    },
    dropsDeleted: () =>
      until(
        "the page dropped the deleted Item",
        () => drawnItems,
        (items) => !items.includes(id),
      ),
    markElsewhere: () =>
      instance.send("PUT", `/api/items/${String(id)}/read`, { read: true, itemRevision: revision }),
    reads: (path: string) => asked.filter((each) => each === path).length,
  };
}
