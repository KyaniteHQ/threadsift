import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { topicApiPath } from "../src/core/contract/topic-path.ts";
import { useTopicPage } from "../web/src/use-topic-page.ts";
import { saveHeldProvider } from "./library-fixtures.ts";
import { STAYS, TOPIC, picturePage } from "./picture-page.ts";
import type { PictureOf } from "./picture-page.ts";
import { drawn, lastDrawn, reactPage } from "./react-page.ts";

const { useLayoutEffect } = await import("react");

const topicDrawn = mock.fn<(topic: ReturnType<typeof useTopicPage>) => void>();

const OverviewState: PictureOf = ({ shows }) => {
  const topic = useTopicPage(TOPIC, STAYS);
  const { state } = topic;

  useLayoutEffect(() => {
    topicDrawn(topic);
    shows(
      state.status === "ready" ? state.overview.state : state.status,
      state.status === "ready" ? state.items.map(({ id }) => id) : [],
    );
  });

  return null;
};

describe("the read of a Topic page after a delete", () => {
  const page = reactPage();

  it("changes nothing when the owner asked for a new overview meanwhile, and the page reads again", async (t) => {
    const held = new AsyncDisposableStack();

    t.after(() => held.disposeAsync());

    const { instance, shows, press, send, hold, readsAgain, holdsDeleted, ...opened } =
      await picturePage(t, page, OverviewState);

    await shows("idle");
    press();
    send();

    const late = hold(topicApiPath(TOPIC));

    await readsAgain();
    await late.read();
    await saveHeldProvider({ instance, held });
    lastDrawn(topicDrawn).writeOverview();
    await shows("pending");
    late.release();
    await drawn();
    assert.deepEqual([opened.picture(), holdsDeleted()], ["pending", true]);

    await opened.poll();
    await opened.dropsDeleted();
    assert.equal(opened.picture(), "pending");
    await opened.close();
  });
});
