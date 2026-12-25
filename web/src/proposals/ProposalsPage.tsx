import { useLayoutEffect } from "react";

import { PROPOSALS_PAGE } from "../base/proposals-text.ts";
import { useVisitor } from "../data/database-context.ts";
import { ListPage } from "../frame/ListPage.tsx";
import { SequencedAnnouncement } from "../kit/SequencedAnnouncement.tsx";
import { ProposalList } from "./ProposalList.tsx";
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
  const visitor = useVisitor();

  useResultFocus(focusResult, focusedResult);

  return (
    <>
      <ListPage
        source={source}
        text={PROPOSALS_PAGE}
        help={visitor ? undefined : PROPOSALS_PAGE.help}
        rows="proposals"
      >
        {(state) => (
          <>
            {notice === null ? null : <p className="pr-notice">{notice}</p>}
            <ProposalList state={state} loadMore={source.loadMore} rowFor={rowFor} press={press} />
          </>
        )}
      </ListPage>
      <SequencedAnnouncement {...announcement} phase="decision" />
    </>
  );
}
