import { useCallback } from "react";

import type { Proposal } from "../../../src/core/contract/proposal-contract.ts";
import {
  PROPOSAL_WORDS,
  acceptLabel,
  acceptRetryLabel,
  applyFailedNote,
  buttonWords,
  helpText,
  isMerge,
  rejectLabel,
  rejectRetryLabel,
} from "../base/proposals-text.ts";
import { RETRY_LABEL } from "../base/text.ts";
import type { Busy, Failure } from "../data/proposals-api.ts";
import { AssertiveNote } from "../kit/Alert.tsx";
import { HelpTip } from "../kit/HelpTip.tsx";
import { PlaceLink } from "../kit/PlaceLink.tsx";
import { REJECT_CLASS, finalId, rowDescription } from "./proposal-dom.ts";
import type { RowState } from "./use-proposal-presses.ts";

export interface RowControls {
  readonly proposal: Proposal;
  readonly overviewFollows: boolean;
  readonly row: RowState;
  readonly accept: (proposal: Proposal) => void;
  readonly reject: (proposal: Proposal) => void;
}

const BUSY_NOTES = {
  "merge-busy": PROPOSAL_WORDS.mergeBusy,
  "no-provider": PROPOSAL_WORDS.noProvider,
} as const satisfies Record<Busy, string>;

const FAILED = {
  accept: PROPOSAL_WORDS.acceptFailed,
  reject: PROPOSAL_WORDS.rejectFailed,
} as const satisfies Record<Failure, string>;

const UNCONFIRMED = {
  accept: PROPOSAL_WORDS.acceptUnconfirmed,
  reject: PROPOSAL_WORDS.rejectUnconfirmed,
} as const satisfies Record<Failure, string>;

interface NoteTexts {
  readonly alert: string | null;
  readonly status: string | null;
}

const NO_NOTES: NoteTexts = { alert: null, status: null };

function notesOf(row: RowState, applying: boolean): NoteTexts {
  if (applying) return { alert: null, status: PROPOSAL_WORDS.applying };

  switch (row.kind) {
    case "failed":
      return {
        alert: (row.unconfirmed ? UNCONFIRMED : FAILED)[row.failure],
        status: null,
      };
    case "busy":
      return { alert: null, status: BUSY_NOTES[row.busy] };
    case "restoring":
      return { alert: null, status: PROPOSAL_WORDS.restoring };
    case "pressing":
    case "idle":
      return NO_NOTES;
    default: {
      const exhaustive: never = row;

      return exhaustive;
    }
  }
}

function Notes({
  proposal,
  row,
  applying,
}: Readonly<{ proposal: Proposal; row: RowState; applying: boolean }>) {
  const { alert, status } = notesOf(row, applying);

  return (
    <>
      <AssertiveNote className="rd-note">{alert}</AssertiveNote>
      <output className="rd-note">{status}</output>
      {row.kind === "busy" && row.busy === "no-provider" ? <PlaceLink to="ai-settings" /> : null}
      {applying && isMerge(proposal) && proposal.failedRuns > 0 && (
        <p className="rd-note">{applyFailedNote(proposal.failedRuns)}</p>
      )}
    </>
  );
}

export function Actions({ proposal, overviewFollows, row, accept, reject }: Readonly<RowControls>) {
  const words = buttonWords(proposal);
  const applying = proposal.state === "applying";
  const locked = row.kind === "pressing" || applying;
  const failure = row.kind === "failed" ? row.failure : undefined;

  const pressAccept = useCallback(() => {
    if (!locked) accept(proposal);
  }, [accept, locked, proposal]);

  const pressReject = useCallback(() => {
    if (!locked) reject(proposal);
  }, [locked, proposal, reject]);

  return (
    <div className="acts">
      <button
        type="button"
        className="btn"
        aria-label={(failure === "accept" ? acceptRetryLabel : acceptLabel)(proposal)}
        aria-describedby={rowDescription(proposal)}
        aria-disabled={locked}
        onClick={pressAccept}
      >
        {failure === "accept" ? RETRY_LABEL : words.accept}
      </button>
      <span className="flex items-center">
        <button
          type="button"
          className={`btn btn-quiet ${REJECT_CLASS}`}
          aria-label={(failure === "reject" ? rejectRetryLabel : rejectLabel)(proposal)}
          aria-describedby={rowDescription(proposal)}
          aria-disabled={locked}
          onClick={pressReject}
        >
          {failure === "reject" ? RETRY_LABEL : words.reject}
        </button>
        {proposal.state === "open" ? (
          <HelpTip
            id={finalId(proposal.id)}
            name={words.accept}
            text={helpText(proposal, overviewFollows)}
          />
        ) : null}
      </span>
      <Notes proposal={proposal} row={row} applying={applying} />
    </div>
  );
}
