import type { Proposal } from "../../src/core/contract/proposal-contract.ts";
import { useVisitor } from "./database-context.ts";
import { EmptyState } from "./EmptyState.tsx";
import { isEmptyResult } from "./filters.ts";
import { ListRows } from "./ListPage.tsx";
import { localDate } from "./log-date.ts";
import { REJECT_SELECTOR } from "./proposal-dom.ts";
import { ProposalRow } from "./ProposalRow.tsx";
import { PROPOSALS_PAGE, proposalsEmptyLine } from "./proposals-text.ts";
import { useShownRows } from "./use-hidden.ts";
import type { useProposalsPage } from "./use-proposals-page.ts";

type Proposals = ReturnType<typeof useProposalsPage>;

interface ProposalListProps {
  readonly state: Extract<Proposals["source"]["state"], { status: "ready" }>;
  readonly loadMore: Proposals["source"]["loadMore"];
  readonly rowFor: Proposals["rowFor"];
  readonly press: Readonly<Proposals["press"]>;
}

function itemsOf(proposal: Readonly<Proposal>): ReadonlyArray<number> {
  switch (proposal.kind) {
    case "highlight-lost":
      return [proposal.highlight.item.id];
    case "items-disagree":
      return [proposal.first.id, proposal.second.id];
    case "tag-merge":
    case "topic-merge":
    case "overview-gap":
      return [];
    default:
      return proposal satisfies never;
  }
}

export function ProposalList({ state, loadMore, rowFor, press }: ProposalListProps) {
  const visitor = useVisitor();
  const proposals = useShownRows(state.proposals, itemsOf);
  const intro = visitor ? null : <p className="rl-intro">{PROPOSALS_PAGE.intro}</p>;

  return isEmptyResult(proposals.length, state.next) ? (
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
      count={proposals.length}
      head={PROPOSALS_PAGE.head}
      focus={REJECT_SELECTOR}
    >
      {intro}
      <ol role="list" className="rl-list">
        {proposals.map((proposal) => (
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
