import type { TestContext } from "node:test";

import type { FunctionComponent } from "react";

import { media } from "../src/core/kernel/schema.ts";
import { DatabaseContext } from "../web/src/database-context.ts";
import { LibraryStoreContext, useNewLibraryStore } from "../web/src/library-store.ts";
import { signInOf } from "./guarded-delete-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste, until } from "./library-fixtures.ts";
import { SIGNED_IN, drawn, giveWindow, openOn } from "./react-page.ts";

const { createElement, useLayoutEffect } = await import("react");

const POLL_MS = 5;

type Store = ReturnType<typeof useNewLibraryStore>;

type Picture = string | null;

export type PictureOf = FunctionComponent<Readonly<{ shows: (picture: Picture) => void }>>;

interface LibraryProps {
  readonly draws: PictureOf;
  readonly shows: (picture: Picture) => void;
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

async function pictured(t: TestContext, topic: string) {
  const instance = await Instance.start();

  t.after(() => instance.close());
  await instance.setUp();

  const older = await paste(instance, "older", { title: "Older", topic });
  const newer = await paste(instance, "newer", { title: "Newer", topic });

  await storedPicture(instance.core.db, older, "older.png");
  await storedPicture(instance.core.db, newer, "newer.png");

  return { instance, item: await instance.settledItem(newer) };
}

export async function picturePage(
  t: TestContext,
  page: Readonly<Element>,
  { topic, draws }: Readonly<{ topic: string; draws: PictureOf }>,
) {
  const { instance, item } = await pictured(t, topic);
  const { id, revision } = item;
  const asked: Array<string> = [];
  const pictures: Array<Picture> = [];
  const timers: Array<() => void> = [];
  let store: Store | null = null;

  giveWindow("setTimeout", (run: () => void) => timers.push(run));
  giveWindow("clearTimeout", () => {});
  giveWindow("setInterval", (run: () => void) => setInterval(run, POLL_MS));
  giveWindow("clearInterval", (timer: ReturnType<typeof setInterval>) => {
    clearInterval(timer);
  });
  t.mock.method(globalThis, "fetch", (path: string, init: RequestInit) => {
    asked.push(path);

    return instance.request(path, init);
  });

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
        shows: (picture) => {
          if (pictures.at(-1) !== picture) pictures.push(picture);
        },
        holds: (held) => {
          store = held;
        },
      }),
    ),
  );

  return {
    close,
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
      timers.at(-1)?.();
    },
    markElsewhere: () =>
      instance.send("PUT", `/api/items/${String(id)}/read`, { read: true, itemRevision: revision }),
    reads: (path: string, times: number) =>
      until(
        `the page read ${path} ${String(times)} times`,
        async () => {
          await drawn();

          return asked.filter((each) => each === path).length;
        },
        (count) => count === times,
      ),
  };
}
