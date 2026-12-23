import { useLayoutEffect } from "react";

import { useVisitor } from "./database-context.ts";
import { EmptyState } from "./EmptyState.tsx";
import { ListPage, ListRows } from "./ListPage.tsx";
import { localDate } from "./log-date.ts";
import { REJECT_SELECTOR } from "./proposal-dom.ts";
import { ProposalRow } from "./ProposalRow.tsx";
import { PROPOSALS_PAGE, proposalsEmptyLine } from "./proposals-text.ts";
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

type Proposals = ReturnType<typeof useProposalsPage>;

interface ProposalListProps {
  readonly state: Extract<Proposals["source"]["state"], { status: "ready" }>;
  readonly loadMore: Proposals["source"]["loadMore"];
  readonly rowFor: Proposals["rowFor"];
  readonly press: Readonly<Proposals["press"]>;
}

function ProposalList({ state, loadMore, rowFor, press }: ProposalListProps) {
  const visitor = useVisitor();

  return state.proposals.length === 0 ? (
    <EmptyState
      heading={PROPOSALS_PAGE.emptyHeading}
      demoLine={PROPOSALS_PAGE.demoEmptyLine}
      line={proposalsEmptyLine(
        state.provider,
        state.checkedAt === null ? null : localDate(state.checkedAt),
      )}
      link={visitor || state.provider ? null : "ai-settings"}
    />
  ) : (
    <ListRows
      ready={state}
      loadMore={loadMore}
      text={PROPOSALS_PAGE}
      count={state.proposals.length}
      link={REJECT_SELECTOR}
      row=".pr-row"
    >
      <ol role="list" className="pr-list">
        {state.proposals.map((proposal) => (
          <ProposalRow
            key={proposal.id}
            proposal={proposal}
            overviewFollows={state.provider}
            row={rowFor(proposal.id)}
            accept={press.accept}
            reject={press.reject}
          />
        ))}
      </ol>
    </ListRows>
  );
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
