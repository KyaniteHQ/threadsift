import type { Dispatch, SetStateAction } from "react";

import type {
  Overview,
  TopicItem,
  TopicPage,
} from "../../../src/core/contract/topic-overview-contract.ts";
import type { More } from "../base/list-paging.ts";
import type { Ticket } from "../base/use-ticket.ts";
import type { TopicRead } from "./topic-api.ts";

export interface TopicReady {
  readonly status: "ready";
  readonly topic: TopicPage["topic"];
  readonly overview: Overview;
  readonly disagreements: TopicPage["disagreements"];
  readonly items: ReadonlyArray<TopicItem>;
  readonly next: string | null;
  readonly more: More;
}

export type TopicState =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | { readonly status: "missing" }
  | TopicReady;

export type SetTopicState = Dispatch<SetStateAction<TopicState>>;

export interface HeldTopic {
  readonly state: TopicState;
  readonly setState: SetTopicState;
  readonly ticket: Ticket;
}

export const topicItemIds = ({ id }: Readonly<TopicItem>) => [id];

export function foundPage(read: TopicRead | null): TopicPage | null {
  return read?.outcome === "found" ? read.page : null;
}
