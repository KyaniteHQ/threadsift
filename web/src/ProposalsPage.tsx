import { useLayoutEffect } from "react";

import { ListPage } from "./ListPage.tsx";
import { ProposalList } from "./ProposalList.tsx";
import { PROPOSALS_PAGE } from "./proposals-text.ts";
import { SequencedAnnouncement } from "./SequencedAnnouncement.tsx";
import { useProposalsPage } from "./use-proposals-page.ts";

function useResultFocus(requested: boolean, done: () => void) {
  useLayoutEffect(() => {
    if (!requested) return;

    const target = document.querySelector<HTMLElement>("main h2, main button");

    target?.focus();
    done();
  }, [requested, done]);
}

export function ProposalsPage() {
  const { source, rowFor, announcement, notice, focusResult, focusedResult, press } =
    useProposalsPage();

  useResultFocus(focusResult, focusedResult);

  return (
    <>
      <ListPage source={source} text={PROPOSALS_PAGE} notice={notice}>
        {(state) => (
          <ProposalList state={state} loadMore={source.loadMore} rowFor={rowFor} press={press} />
        )}
      </ListPage>
      <SequencedAnnouncement {...announcement} phase="decision" />
    </>
  );
}
