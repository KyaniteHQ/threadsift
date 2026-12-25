import { use, useEffect } from "react";
import type { RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { reloadPage } from "../base/module-unavailable.ts";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import type { ReaderControls } from "../frame/use-reader-controls.ts";
import type { DetailState } from "./detail-state.ts";
import { postTextReady } from "./post-text-module.tsx";
import { ReaderHead } from "./ReaderColumn.tsx";
import { ReaderContent } from "./ReaderContent.tsx";
import { ReaderNotices } from "./ReaderNotices.tsx";
import { drawsMarkdown } from "./ReaderOriginal.tsx";
import type { ContentsList } from "./use-contents.ts";
import type { DetailActions } from "./use-item-detail.ts";
import { useReadingPlace } from "./use-reading-place.ts";

const TEXT_FAILED: DetailState = { status: "failed" };

function useTextReady(state: DetailState): boolean {
  useEffect(() => {
    void postTextReady();
  }, []);

  return state.status === "ready" && drawsMarkdown(state.detail) ? use(postTextReady()) : true;
}

function useShownState(
  state: DetailState,
  slot: RefObject<HTMLElement | null>,
  item: Item,
  progress: ReaderControls["progress"],
) {
  const textReady = useTextReady(state);
  const shown = textReady ? state : TEXT_FAILED;

  useReadingPlace(slot, item, shown, progress);

  return { textReady, shown };
}

export function ReaderBody({
  item,
  slot,
  state,
  actions,
  contents,
  announce,
  progress,
  now,
  titleId,
  focusTitle,
  tryAgain,
}: Readonly<{
  item: Item;
  slot: RefObject<HTMLElement | null>;
  state: DetailState;
  actions: DetailActions;
  contents: ContentsList;
  announce: (text: string) => void;
  progress: ReaderControls["progress"];
  now: number;
  titleId: string;
  focusTitle: boolean;
  tryAgain: RetryOpened;
}>) {
  const { textReady, shown } = useShownState(state, slot, item, progress);
  const content = { item, actions, contents, announce, tryAgain, now };

  return (
    <>
      <ReaderHead
        item={item}
        detail={state.status === "ready" ? state.detail : null}
        now={now}
        titleId={titleId}
        focusTitle={focusTitle}
        loading={shown.status === "loading"}
        tryAgain={tryAgain}
      />
      <ReaderNotices
        state={shown}
        retry={textReady ? actions.retry : reloadPage}
        announce={announce}
      />
      {shown.status === "ready" ? <ReaderContent {...content} state={shown} /> : null}
    </>
  );
}
