import { useCallback, useEffect, useState } from "react";

import type { ProposalPage } from "../../src/core/contract/proposal-contract.ts";
import { openProposals, useProposalsReport } from "./open-proposals.ts";
import { fetchProposals } from "./proposals-api.ts";
import { samePages, usePagedRead } from "./use-paged-read.ts";
import { usePolling } from "./use-polling.ts";
import { usePresses } from "./use-proposal-presses.ts";

const PROPOSAL_READS = samePages(fetchProposals);

const SILENT = "";

function coversLoaded(shown: Readonly<ProposalPage>, loaded: Readonly<ProposalPage>) {
  const loadedLast = loaded.proposals.at(-1);
  const shownLast = shown.proposals.at(-1);

  return loadedLast === undefined || shownLast === undefined || shownLast.id <= loadedLast.id;
}

function withMoreProposals(shown: Readonly<ProposalPage>, added: Readonly<ProposalPage>) {
  return { ...added, proposals: [...shown.proposals, ...added.proposals] };
}

export function useProposalsPage() {
  const source = usePagedRead(PROPOSAL_READS, withMoreProposals);
  const { state, retry, refresh } = source;
  const reportOpen = useProposalsReport();

  useEffect(() => {
    if (state.status === "ready") reportOpen(openProposals(state));
  }, [state, reportOpen]);

  const reload = useCallback(() => refresh(coversLoaded), [refresh]);
  const [focusResult, setFocusResult] = useState(false);
  const [announcement, setAnnouncement] = useState({ text: SILENT, press: 0 });
  const [notice, setNotice] = useState<string | null>(null);

  const begin = useCallback(() => {
    setNotice(null);
  }, []);

  const finish = useCallback(
    async (text: string | null) => {
      setNotice(text);

      await retry();
      setFocusResult(true);
    },
    [retry],
  );

  const focusedResult = useCallback(() => {
    if (notice !== null) setAnnouncement((last) => ({ text: notice, press: last.press + 1 }));
    setFocusResult(false);
  }, [notice]);

  const { rowFor, ...press } = usePresses({ begin, finish });

  usePolling(
    state.status === "ready" && state.proposals.some(({ state: each }) => each === "applying"),
    reload,
  );

  return { source, rowFor, announcement, notice, focusResult, focusedResult, press };
}
