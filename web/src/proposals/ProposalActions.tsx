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
import { REJECT_CLASS, finalId, rowDescription, stateId } from "./proposal-dom.ts";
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

const LABELS = { accept: acceptLabel, reject: rejectLabel } as const;

const RETRY_LABELS = { accept: acceptRetryLabel, reject: rejectRetryLabel } as const;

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
    default:
      return row satisfies never;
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
      <output id={stateId(proposal.id)} className="rd-note">
        {status}
      </output>
      {row.kind === "busy" && row.busy === "no-provider" ? <PlaceLink to="ai-settings" /> : null}
      {applying && isMerge(proposal) && proposal.failedRuns > 0 && (
        <p className="rd-note">{applyFailedNote(proposal.failedRuns)}</p>
      )}
    </>
  );
}

function DecisionButton({
  action,
  word,
  className,
  proposal,
  failed,
  locked,
  press,
}: Readonly<{
  action: Failure;
  word: string;
  className: string;
  proposal: Proposal;
  failed: boolean;
  locked: boolean;
  press: (proposal: Proposal) => void;
}>) {
  const pressUnlocked = useCallback(() => {
    if (!locked) press(proposal);
  }, [locked, press, proposal]);

  return (
    <button
      type="button"
      className={className}
      aria-label={(failed ? RETRY_LABELS : LABELS)[action](proposal)}
      aria-describedby={rowDescription(proposal)}
      aria-disabled={locked}
      onClick={pressUnlocked}
    >
      {failed ? RETRY_LABEL : word}
    </button>
  );
}

export function Actions({ proposal, overviewFollows, row, accept, reject }: Readonly<RowControls>) {
  const words = buttonWords(proposal);
  const applying = proposal.state === "applying";
  const locked = row.kind === "pressing" || applying;
  const failure = row.kind === "failed" ? row.failure : undefined;

  return (
    <div className="acts">
      <DecisionButton
        action="accept"
        word={words.accept}
        className="btn"
        proposal={proposal}
        failed={failure === "accept"}
        locked={locked}
        press={accept}
      />
      <span className="flex items-center">
        <DecisionButton
          action="reject"
          word={words.reject}
          className={`btn btn-quiet ${REJECT_CLASS}`}
          proposal={proposal}
          failed={failure === "reject"}
          locked={locked}
          press={reject}
        />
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
