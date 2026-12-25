import { createContext, use } from "react";

import type { ProposalPage } from "../../../src/core/contract/proposal-contract.ts";
import { filled } from "../base/filled.ts";
import { provided } from "../base/provided.ts";

export interface OpenProposals {
  readonly count: number;
  readonly more: boolean;
}

export function openProposals({
  proposals,
  next,
}: Readonly<Pick<ProposalPage, "proposals" | "next">>): OpenProposals {
  return { count: proposals.filter(({ state }) => state === "open").length, more: next !== null };
}

const NOTICE_ONE = "1 proposal";
const NOTICE_MANY = "{count} proposals";
const MENU_NAME = "Menu, {notice}";

export function noticeText({ count, more }: OpenProposals): string {
  if (count === 1 && !more) return NOTICE_ONE;

  return filled(NOTICE_MANY, { count: more ? `${String(count)}+` : String(count) });
}

export function menuNameWith(open: OpenProposals): string {
  return filled(MENU_NAME, { notice: noticeText(open) });
}

export interface ProposalsReport {
  readonly open: OpenProposals | null;
  readonly report: (open: OpenProposals) => void;
}

export const OpenProposalsContext = createContext<ProposalsReport | null>(null);

export function useProposalsReport(): ProposalsReport["report"] {
  return provided(use(OpenProposalsContext), "useProposalsReport").report;
}

export function useWaitingProposals(): OpenProposals | null {
  const { open } = provided(use(OpenProposalsContext), "useWaitingProposals");

  return open !== null && open.count > 0 ? open : null;
}
