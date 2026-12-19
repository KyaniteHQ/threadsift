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
  const intro = visitor ? null : <p className="rl-intro">{PROPOSALS_PAGE.intro}</p>;

  return state.proposals.length === 0 ? (
    <>
      {intro}
      <EmptyState
        heading={PROPOSALS_PAGE.emptyHeading}
        demoLine={PROPOSALS_PAGE.demoEmptyLine}
        line={proposalsEmptyLine(
          state.provider,
          state.checkedAt === null ? null : localDate(state.checkedAt),
        )}
        link={visitor || state.provider ? null : "ai-settings"}
      />
    </>
  ) : (
    <ListRows
      ready={state}
      loadMore={loadMore}
      text={PROPOSALS_PAGE}
      count={state.proposals.length}
      head={PROPOSALS_PAGE.head}
      focus={REJECT_SELECTOR}
    >
      {intro}
      <ol role="list" className="rl-list">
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
