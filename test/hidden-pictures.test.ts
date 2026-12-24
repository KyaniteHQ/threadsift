import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { useIndexPage } from "../web/src/use-index-page.ts";
import { useTopicPage } from "../web/src/use-topic-page.ts";
import { useWallItem } from "../web/src/use-wall-item.ts";
import { STAYS, TOPIC, picturePage } from "./picture-page.ts";
import type { PictureOf } from "./picture-page.ts";
import { reactPage } from "./react-page.ts";
import { closeMessages } from "./shown-messages.ts";

const { useLayoutEffect } = await import("react");

const NO_PANE = { current: null } as const;

const NONE = [] as const;

const IndexPicture: PictureOf = ({ shows }) => {
  const { state } = useIndexPage();
  const topics = state.status === "ready" ? state.topics : NONE;

  useLayoutEffect(() => {
    shows(
      state.status === "ready" ? (topics[0]?.image?.alt ?? null) : state.status,
      topics.map(({ itemId }) => itemId),
    );
  });

  return null;
};

const WallPicture: PictureOf = ({ shows }) => {
  const { state } = useTopicPage(TOPIC, STAYS);
  const items = state.status === "ready" ? state.items : NONE;
  const item = useWallItem(items, NO_PANE);

  useLayoutEffect(() => {
    shows(
      state.status === "ready" ? (item?.image?.alt ?? null) : state.status,
      items.map(({ id }) => id),
    );
  });

  return null;
};

const PLACES = [
  { place: "the Index", draws: IndexPicture, path: "/api/topics", meanwhile: null },
  {
    place: "the wall of a Topic page",
    draws: WallPicture,
    path: `/api/topics/${TOPIC}`,
    meanwhile: "older.png",
  },
] as const;

describe("the picture of an Item that this tab hides", () => {
  const page = reactPage();

  for (const { place, draws, path, meanwhile } of PLACES) {
    it(`leaves ${place} while the delete waits, comes back with Undo, and gives way to the next one after one more read`, async (t) => {
      const opened = await picturePage(t, page, draws);
      const { shows, press, undo, send, reads, close } = opened;

      await shows("newer.png");
      press();
      await shows(meanwhile);
      undo();
      await shows("newer.png");
      press();
      send();
      await opened.readsAgain();
      await opened.dropsDeleted();
      assert.equal(opened.picture(), "older.png");
      await opened.poll();
      assert.equal(reads(path), 2);
      await close();
    });

    it(`comes back to ${place} when the Instance refuses the delete`, async (t) => {
      t.after(closeMessages);

      const { shows, press, send, markElsewhere, poll, reads, close } = await picturePage(
        t,
        page,
        draws,
      );

      await markElsewhere();
      await shows("newer.png");
      press();
      send();
      await shows(meanwhile);
      await shows("newer.png");
      await poll();
      assert.equal(reads(path), 1);
      await close();
    });
  }
});
