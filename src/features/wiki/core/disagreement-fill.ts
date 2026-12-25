import { fitsAiInput } from "../../../core/contract/ai-contract.ts";
import type { DigestId } from "../../../core/contract/digest-schema.ts";
import type { SentTopic } from "./disagreement-task.ts";
import { pairKey } from "./pair-key.ts";

type DecidedPair = readonly [number, number];

export interface ReadTopic {
  readonly id: number;
  readonly name: string;
  readonly members: string;
  readonly items: ReadonlyArray<
    Readonly<{ id: number; digest: DigestId; title: string; summary: string }>
  >;
}

interface HeldTopic {
  readonly topic: Readonly<SentTopic>;
  readonly topicJson: string;
  readonly pairsJson: ReadonlyArray<string>;
}

export type DisagreementFill = ReadonlyArray<Readonly<HeldTopic>>;

const MIN_ITEMS = 2;

const SMALLEST_ITEM = { id: 0, title: "", summary: "" };

const SMALLEST_TOPIC = JSON.stringify({ id: 0, name: "", items: [SMALLEST_ITEM, SMALLEST_ITEM] });

export const EMPTY_FILL: DisagreementFill = [];

function decidedOf(
  topic: Readonly<ReadTopic>,
  decided: Readonly<ReadonlySet<string>>,
): Array<DecidedPair> {
  return topic.items.flatMap((first, index) =>
    topic.items
      .slice(index + 1)
      .filter((second) => decided.has(pairKey(first.id, second.id)))
      .map((second): DecidedPair => [Math.min(first.id, second.id), Math.max(first.id, second.id)]),
  );
}

function wireTopic({ id, name, items }: Readonly<ReadTopic>) {
  return {
    id,
    name,
    items: items.map((item) => ({ id: item.id, title: item.title, summary: item.summary })),
  };
}

function sentTopic({ id, members, items }: Readonly<ReadTopic>): SentTopic {
  return { id, members, items: items.map((item) => ({ id: item.id, digest: item.digest })) };
}

function heldTopic(read: Readonly<ReadTopic>, decided: Readonly<ReadonlySet<string>>): HeldTopic {
  return {
    topic: sentTopic(read),
    topicJson: JSON.stringify(wireTopic(read)),
    pairsJson: decidedOf(read, decided).map((pair) => JSON.stringify(pair)),
  };
}

export function disagreementInput(fill: DisagreementFill): string {
  const topics = fill.map(({ topicJson }) => topicJson).join(",");
  const pairs = fill.flatMap(({ pairsJson }) => pairsJson).join(",");

  return `{"topics":[${topics}],"decided":[${pairs}]}`;
}

export function sentOf(fill: DisagreementFill): ReadonlyArray<Readonly<SentTopic>> {
  return fill.map(({ topic }) => topic);
}

function withFirstFitting(
  fill: DisagreementFill,
  topic: Readonly<ReadTopic>,
  decided: Readonly<ReadonlySet<string>>,
): DisagreementFill {
  const grownBy = (count: number): DisagreementFill => [
    ...fill,
    heldTopic({ ...topic, items: topic.items.slice(0, count) }, decided),
  ];

  const smallest = grownBy(MIN_ITEMS);

  if (!fitsAiInput(disagreementInput(smallest))) return fill;

  for (let count = topic.items.length; count > MIN_ITEMS; count -= 1) {
    const grown = grownBy(count);

    if (fitsAiInput(disagreementInput(grown))) return grown;
  }

  return smallest;
}

export function extendFill(
  fill: DisagreementFill,
  topics: ReadonlyArray<Readonly<ReadTopic>>,
  decided: Readonly<ReadonlySet<string>>,
): DisagreementFill {
  let held = fill;

  for (const topic of topics) held = withFirstFitting(held, topic, decided);

  return held;
}

export function hasNoRoomForAnother(fill: DisagreementFill): boolean {
  return !fitsAiInput(disagreementInput(fill) + SMALLEST_TOPIC);
}
