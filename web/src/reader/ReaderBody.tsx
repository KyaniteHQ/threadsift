import type { ComponentProps, RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { reloadPage } from "../base/module-unavailable.ts";
import type { ReaderControls } from "../frame/use-reader-controls.ts";
import type { DetailState } from "./detail-state.ts";
import { useTextReady } from "./post-text-module.tsx";
import { ReaderHead } from "./ReaderColumn.tsx";
import { ReaderContent } from "./ReaderContent.tsx";
import { ReaderNotices } from "./ReaderNotices.tsx";
import { drawsMarkdown } from "./ReaderOriginal.tsx";
import { useReadingPlace } from "./use-reading-place.ts";

const TEXT_FAILED: DetailState = { status: "failed" };

function useShownState(
  state: DetailState,
  slot: RefObject<HTMLElement | null>,
  item: Item,
  progress: ReaderControls["progress"],
) {
  const textReady = useTextReady(state.status === "ready" && drawsMarkdown(state.detail));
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
}: Pick<
  ComponentProps<typeof ReaderContent>,
  "item" | "actions" | "contents" | "announce" | "now" | "tryAgain"
> &
  Pick<ComponentProps<typeof ReaderHead>, "titleId" | "focusTitle"> &
  Readonly<{
    slot: RefObject<HTMLElement | null>;
    state: DetailState;
    progress: ReaderControls["progress"];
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
