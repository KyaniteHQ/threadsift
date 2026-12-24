import { filled } from "./filled.ts";

export const TOPIC_PAGE = {
  overviewHeading: "Overview",
  overviewPending: "Writing overview…",
  overviewFailed: "Couldn’t write the overview.",
  overviewRestoring:
    "Couldn’t write the overview during a restore. Press Write overview again after it finishes, or cancel it under Backup in Settings.",
  overviewNone: "No overview yet",
  writeOverview: "Write overview",
  noProvider: "Save a provider to write an overview. This topic’s items still show on this page.",
  loading: "Loading topic…",
  itemsHeading: "Items",
  emptyHeading: "No items in this topic",
  emptyLine: "An item appears here when its digest puts it in this topic.",
  loadMoreFailed: "Couldn’t load more items.",
  openPage: "Open topic page",
  disagreementsHeading: "Known disagreements",
  disagreementsEntryLabel: "Items in this disagreement",
} as const;

const CITATION_LABEL = "Open item: {title}";
const TOPIC_LINK = "{name}, topic page";

export function citationLabel(title: string): string {
  return filled(CITATION_LABEL, { title });
}

export function topicLinkLabel(name: string): string {
  return filled(TOPIC_LINK, { name });
}
