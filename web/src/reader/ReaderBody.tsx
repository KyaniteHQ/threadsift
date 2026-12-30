import type { Item } from "../../../src/core/contract/item-wire.ts";
import { reloadPage } from "../base/module-unavailable.ts";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import { useOpened } from "../store/use-opened.ts";
import type { DetailState } from "./detail-state.ts";
import { useTextReady } from "./post-text-module.tsx";
import { ReaderHead } from "./ReaderColumn.tsx";
import { ReaderContent } from "./ReaderContent.tsx";
import { ReaderNotices } from "./ReaderNotices.tsx";
import { drawsMarkdown } from "./ReaderOriginal.tsx";
import type { ContentsList } from "./use-contents.ts";
import type { DetailActions } from "./use-item-detail.ts";

const TEXT_FAILED: DetailState = { status: "failed" };

export function ReaderBody({
  item,
  state,
  actions,
  contents,
  announce,
  markOpened,
  now,
  titleId,
  focusTitle,
  tryAgain,
}: Readonly<{
  item: Item;
  state: DetailState;
  actions: DetailActions;
  contents: ContentsList;
  announce: (text: string) => void;
  markOpened: (id: number) => void;
  now: number;
  titleId: string;
  focusTitle: boolean;
  tryAgain: RetryOpened;
}>) {
  const textReady = useTextReady(state.status === "ready" && drawsMarkdown(state.detail));
  const shown = textReady ? state : TEXT_FAILED;
  const content = { item, actions, contents, announce, tryAgain, now };

  useOpened(shown.status === "ready" ? item : null, markOpened);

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
