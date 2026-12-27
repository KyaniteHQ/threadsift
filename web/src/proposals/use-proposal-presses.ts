import { useCallback, useRef, useState } from "react";

import type { Proposal } from "../../../src/core/contract/proposal-contract.ts";
import {
  PROPOSAL_WORDS,
  acceptedAnnouncement,
  rejectedAnnouncement,
} from "../base/proposals-text.ts";
import type { Restoring } from "../base/unavailable.ts";
import { useLoadedDatabase } from "../data/database-context.ts";
import { sendAccept, sendReject } from "../data/proposals-api.ts";
import type { Answer, Busy, Failure } from "../data/proposals-api.ts";
import { stateAfterWaiting } from "./proposal-check.ts";

export type RowState =
  | { readonly kind: "idle" }
  | { readonly kind: "pressing" }
  | { readonly kind: "failed"; readonly failure: Failure; readonly unconfirmed: boolean }
  | { readonly kind: "busy"; readonly busy: Busy }
  | Restoring;

const IDLE: RowState = { kind: "idle" };

type Result = { readonly row: RowState; readonly text: string | null };

function failed(action: Failure, unconfirmed = false): Result {
  return { row: { kind: "failed", failure: action, unconfirmed }, text: null };
}

const DECISION = { accept: "accepted", reject: "rejected" } as const;

const ANNOUNCED = { accept: acceptedAnnouncement, reject: rejectedAnnouncement } as const;

async function check(proposal: Readonly<Proposal>, action: Failure): Promise<Result> {
  const state = await stateAfterWaiting(proposal.id);

  if (state === null || state === "open") return failed(action, state === null);

  return {
    row: IDLE,
    text: state === DECISION[action] ? ANNOUNCED[action](proposal) : PROPOSAL_WORDS.alreadyDecided,
  };
}

function afterAnswer(proposal: Readonly<Proposal>, answer: Answer): Result | Promise<Result> {
  switch (answer) {
    case "done":
      return { row: IDLE, text: acceptedAnnouncement(proposal) };
    case "applying":
      return { row: IDLE, text: null };
    case "merge-busy":
    case "no-provider":
      return { row: { kind: "busy", busy: answer }, text: null };
    case "not-current":
      return { row: IDLE, text: PROPOSAL_WORDS.alreadyDecided };
    case "not-open":
    case "merge-failed":
    case "unknown":
      return check(proposal, "accept");
    default: {
      const exhaustive: never = answer;

      return exhaustive;
    }
  }
}

async function accept(proposal: Readonly<Proposal>, database: string): Promise<Result> {
  const outcome = await sendAccept(proposal.id, database);

  switch (outcome.kind) {
    case "restoring":
      return { row: outcome, text: null };
    case "library-changed":
      return failed("accept");
    case "answer":
      return afterAnswer(proposal, outcome.answer);
    default: {
      const exhaustive: never = outcome;

      return exhaustive;
    }
  }
}

async function reject(proposal: Readonly<Proposal>, database: string): Promise<Result> {
  const sent = await sendReject(proposal.id, database);

  if (sent === "rejected") return { row: IDLE, text: rejectedAnnouncement(proposal) };

  return sent === "library-changed" ? failed("reject") : check(proposal, "reject");
}

interface Presses {
  readonly begin: () => void;
  readonly finish: (text: string | null) => Promise<void>;
}

export function usePresses({ begin, finish }: Readonly<Presses>) {
  const database = useLoadedDatabase();
  const busyId = useRef<number | null>(null);
  const [row, setRow] = useState<{ readonly id: number; readonly state: RowState } | null>(null);

  const decide = useCallback(
    async (proposal: Readonly<Proposal>, run: () => Promise<Result>) => {
      if (busyId.current !== null) return;

      busyId.current = proposal.id;
      begin();
      setRow({ id: proposal.id, state: { kind: "pressing" } });

      try {
        const result = await run();

        if (result.row.kind === "idle") await finish(result.text);
        setRow({ id: proposal.id, state: result.row });
      } finally {
        busyId.current = null;
        setRow((current) => (current?.state.kind === "pressing" ? null : current));
      }
    },
    [begin, finish],
  );

  const rowFor = useCallback(
    (id: number): RowState => (row?.state.kind === "pressing" || row?.id === id ? row.state : IDLE),
    [row],
  );

  const pressAccept = useCallback(
    (proposal: Readonly<Proposal>) => {
      void decide(proposal, () => accept(proposal, database));
    },
    [database, decide],
  );

  const pressReject = useCallback(
    (proposal: Readonly<Proposal>) => {
      void decide(proposal, () => reject(proposal, database));
    },
    [database, decide],
  );

  return { rowFor, accept: pressAccept, reject: pressReject };
}
