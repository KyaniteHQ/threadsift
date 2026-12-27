import { collapsed } from "../../../src/core/contract/format.ts";
import type {
  MergeKind,
  ProposalKind,
  MergeProposal,
  Proposal,
} from "../../../src/core/contract/proposal-contract.ts";
import { ADDED_READ_LIMIT } from "../../../src/core/contract/topic-overview-contract.ts";
import { filled } from "./filled.ts";
import { HIGHLIGHTS_PAGE } from "./highlights-page-text.ts";
import { plural } from "./plural.ts";
import { DEMO_TEXT } from "./text.ts";

export const PROPOSALS_PAGE = {
  masthead: "Proposals",
  title: "Proposals",
  loading: "Loading proposals…",
  emptyHeading: "No open proposals",
  demoEmptyLine: DEMO_TEXT.proposals,
  loadMoreFailed: "Couldn’t load more proposals.",
  help: "Threadsift checks the library once a week. A choice here can’t be undone.",
} as const;

const EMPTY_NO_PROVIDER = "Proposals come from a weekly check. Save a provider so it can run.";
const EMPTY_NOT_CHECKED = "Proposals appear here once the weekly check runs.";
const EMPTY_CHECKED = "The last weekly check started on {date}.";

export function proposalsEmptyLine(provider: boolean, checkedDate: string | null): string {
  if (!provider) return EMPTY_NO_PROVIDER;

  return checkedDate === null ? EMPTY_NOT_CHECKED : filled(EMPTY_CHECKED, { date: checkedDate });
}

type Wording =
  | "effect"
  | "accept"
  | "acceptNamed"
  | "acceptRetryNamed"
  | "accepted"
  | "reject"
  | "rejectNamed"
  | "rejectRetryNamed"
  | "rejected"
  | "help";

const ALREADY_DECIDED = "This proposal was already decided or is no longer in the list.";

const WORDS = {
  "tag-merge": {
    effect: "Merge tag {from} into {into}",
    accept: "Merge tags",
    acceptNamed: "Merge tags: {from} into {into}",
    acceptRetryNamed: "Try again to merge tag {from} into {into}",
    accepted: "Accepted: merge tag “{from}” into “{into}”.",
    reject: "Keep both tags",
    rejectNamed: "Keep both tags: {from} and {into}",
    rejectRetryNamed: "Try again to keep both tags, {from} and {into}",
    rejected: "Rejected: merge tag “{from}” into “{into}”.",
    help: "Merging replaces the first tag with the second on every item. If you keep both tags, this pair is never proposed again.",
  },
  "topic-merge": {
    effect: "Merge topic {from} into {into}",
    accept: "Merge topics",
    acceptNamed: "Merge topics: {from} into {into}",
    acceptRetryNamed: "Try again to merge topic {from} into {into}",
    accepted: "Accepted: merge topic “{from}” into “{into}”.",
    reject: "Keep both topics",
    rejectNamed: "Keep both topics: {from} and {into}",
    rejectRetryNamed: "Try again to keep both topics, {from} and {into}",
    rejected: "Rejected: merge topic “{from}” into “{into}”.",
    help: "Merging moves the first topic’s items into the second and deletes the first topic. Its old address then opens the second topic’s page. If you keep both topics, this pair is never proposed again.",
  },
  "highlight-lost": {
    effect: "Remove this highlight",
    accept: "Remove highlight",
    acceptNamed: "Remove highlight “{quote}” from {title}",
    acceptRetryNamed: "Try again to remove highlight “{quote}” from {title}",
    accepted: "Accepted: remove highlight “{quote}” from “{title}”.",
    reject: "Keep highlight",
    rejectNamed: "Keep highlight “{quote}” in {title}",
    rejectRetryNamed: "Try again to keep highlight “{quote}” in {title}",
    rejected: "Rejected: remove highlight “{quote}” from “{title}”.",
    help: "Threadsift removes the highlight at once.",
  },
  "overview-gap": {
    effect: "Update the overview of topic {topic}",
    accept: "Update overview",
    acceptNamed: "Update overview of topic {topic}",
    acceptRetryNamed: "Try again to update the overview of topic {topic}",
    accepted: "Accepted: update the overview of topic “{topic}”.",
    reject: "Keep overview",
    rejectNamed: "Keep overview of topic {topic}",
    rejectRetryNamed: "Try again to keep the overview of topic {topic}",
    rejected: "Rejected: update the overview of topic “{topic}”.",
    help: `Threadsift writes the topic’s overview again. Each provider call covers up to ${String(ADDED_READ_LIMIT)} items, so a large topic can take several calls. The run stops if a call fails.`,
  },
  "items-disagree": {
    effect: "Two items about {topic} disagree",
    accept: "Show this on the topic page",
    acceptNamed:
      "Show this on the topic page: {first}, “{firstSummary}”, and {second}, “{secondSummary}”",
    acceptRetryNamed:
      "Try again to show the disagreement between {first}, “{firstSummary}”, and {second}, “{secondSummary}”",
    accepted: "Accepted: show the disagreement between “{first}” and “{second}”.",
    reject: "Dismiss",
    rejectNamed:
      "Dismiss the disagreement between {first}, “{firstSummary}”, and {second}, “{secondSummary}”",
    rejectRetryNamed:
      "Try again to dismiss the disagreement between {first}, “{firstSummary}”, and {second}, “{secondSummary}”",
    rejected: "Rejected: show the disagreement between “{first}” and “{second}”.",
    help: "The topic page lists this pair under Known disagreements. Neither item changes.",
  },
} as const satisfies Record<ProposalKind, Record<Wording, string>>;

export function isMerge(proposal: Readonly<Proposal>): proposal is MergeProposal {
  return proposal.kind === "tag-merge" || proposal.kind === "topic-merge";
}

export const PROPOSAL_WORDS = {
  acceptFailed: "Couldn’t accept this proposal.",
  acceptUnconfirmed:
    "Couldn’t confirm whether this proposal was accepted. Reload the page to check, or try again.",
  rejectUnconfirmed:
    "Couldn’t confirm whether this proposal was rejected. Reload the page to check, or try again.",
  applying: "Applying…",
  applyFailedOnce: "Applying this merge failed once. Threadsift will try again.",
  applyFailedMany: "Applying this merge failed {count} times. Threadsift will try again.",
  restoring:
    "Nothing changed during the restore. Try again after it finishes, or cancel it under Backup in Settings.",
  mergeBusy: "Another merge is already running. Try again once it finishes.",
  topicOverviewEffect:
    "After the merge, Threadsift rewrites the remaining topic’s overview to include the moved items.",
  rejectFailed: "Couldn’t reject this proposal.",
  alreadyDecided: ALREADY_DECIDED,
  overviewCounts: "Items not in the overview: {uncovered} of {items}",
  noProvider: "Nothing changed. Save a provider, then try again.",
  reasonLabel: "Reason",
  summaryLabel: "Summary",
  sideNamed: "disagrees with {other}",
} as const;

export function mergeEffect(kind: MergeKind): string {
  return WORDS[kind].effect;
}

export const LOST_HIGHLIGHT_EFFECT = WORDS["highlight-lost"].effect;

const [EFFECT_BEFORE = "", EFFECT_AFTER = ""] = WORDS["overview-gap"].effect.split("{topic}");

export const OVERVIEW_GAP_EFFECT = { before: EFFECT_BEFORE, after: EFFECT_AFTER } as const;

const [DISAGREE_BEFORE = "", DISAGREE_AFTER = ""] = WORDS["items-disagree"].effect.split("{topic}");

export const ITEMS_DISAGREE_EFFECT = { before: DISAGREE_BEFORE, after: DISAGREE_AFTER } as const;

export function sideNamedWords(other: string): string {
  return filled(PROPOSAL_WORDS.sideNamed, { other });
}

export function applyFailedNote(failedRuns: number): string {
  return plural(failedRuns, PROPOSAL_WORDS.applyFailedOnce, PROPOSAL_WORDS.applyFailedMany);
}

const TEXT_CUT = 40;

function textCut(text: string): string {
  const letters = Array.from(collapsed(text));

  if (letters.length <= TEXT_CUT) return letters.join("");

  const cut = letters.slice(0, TEXT_CUT).join("");
  const wordEnd = letters[TEXT_CUT] === " " ? cut.length : cut.lastIndexOf(" ");

  return `${cut.slice(0, wordEnd > 0 ? wordEnd : cut.length).trimEnd()}…`;
}

function slotsOf(proposal: Readonly<Proposal>) {
  switch (proposal.kind) {
    case "tag-merge":
    case "topic-merge":
      return { from: proposal.from.name, into: proposal.into.name };
    case "highlight-lost":
      return {
        quote: textCut(proposal.highlight.quote),
        title: proposal.highlight.item.title ?? HIGHLIGHTS_PAGE.untitled,
      };
    case "overview-gap":
      return { topic: proposal.topic.name };
    case "items-disagree":
      return {
        first: proposal.first.title,
        firstSummary: textCut(proposal.first.summary),
        second: proposal.second.title,
        secondSummary: textCut(proposal.second.summary),
      };
    default:
      return proposal satisfies never;
  }
}

function wordedBy(wording: Wording) {
  return (proposal: Readonly<Proposal>): string =>
    filled(WORDS[proposal.kind][wording], slotsOf(proposal));
}

export function buttonWords(proposal: Readonly<Proposal>) {
  const { accept, reject } = WORDS[proposal.kind];

  return { accept, reject };
}

export function helpText(proposal: Readonly<Proposal>, overviewFollows: boolean): string {
  const { help } = WORDS[proposal.kind];

  return proposal.kind === "topic-merge" && overviewFollows
    ? `${help} ${PROPOSAL_WORDS.topicOverviewEffect}`
    : help;
}

export const rejectLabel = wordedBy("rejectNamed");

export const rejectRetryLabel = wordedBy("rejectRetryNamed");

export const rejectedAnnouncement = wordedBy("rejected");

export const acceptLabel = wordedBy("acceptNamed");

export const acceptRetryLabel = wordedBy("acceptRetryNamed");

export const acceptedAnnouncement = wordedBy("accepted");

export function overviewCounts({
  uncovered,
  items,
}: Readonly<{ uncovered: number; items: number }>) {
  return filled(PROPOSAL_WORDS.overviewCounts, {
    uncovered: String(uncovered),
    items: String(items),
  });
}
