import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { NOTHING } from "../../src/core/contract/nothing.ts";
import { useVisitor } from "./database-context.ts";
import { InternalLink } from "./InternalLink.tsx";
import {
  OpenProposalsContext,
  noticeText,
  openProposals,
  useWaitingProposals,
} from "./open-proposals.ts";
import type { OpenProposals } from "./open-proposals.ts";
import { PAGE } from "./pages.ts";
import { fetchProposals } from "./proposals-api.ts";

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
