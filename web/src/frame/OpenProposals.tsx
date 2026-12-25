import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { PAGE } from "../base/pages.ts";
import { useVisitor } from "../data/database-context.ts";
import { fetchProposals } from "../data/proposals-api.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import {
  OpenProposalsContext,
  noticeText,
  openProposals,
  useWaitingProposals,
} from "./open-proposals.ts";
import type { OpenProposals } from "./open-proposals.ts";

export function OpenProposalsProvider({ children }: Readonly<{ children: ReactNode }>) {
  const visitor = useVisitor();
  const [open, report] = useState<OpenProposals | null>(null);
  const value = useMemo(() => ({ open, report }), [open]);

  useEffect(() => {
    if (visitor) return NOTHING;

    const reading = new AbortController();

    async function read(): Promise<void> {
      const page = await fetchProposals(null, reading.signal).catch(() => null);

      if (page !== null) report((shown) => shown ?? openProposals(page));
    }

    void read();

    return () => {
      reading.abort();
    };
  }, [visitor]);

  return <OpenProposalsContext value={value}>{children}</OpenProposalsContext>;
}

export function ProposalsNotice() {
  const waiting = useWaitingProposals();

  return waiting === null ? null : (
    <InternalLink className="mh-notice" to={PAGE.proposals.path}>
      {noticeText(waiting)}
    </InternalLink>
  );
}
