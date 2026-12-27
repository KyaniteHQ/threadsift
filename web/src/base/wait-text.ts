import type { Item } from "../../../src/core/contract/item-wire.ts";
import { filled } from "./filled.ts";
import { daysBetween } from "./saved-label.ts";
import { WAITING } from "./text.ts";

type Wait = NonNullable<Item["wait"]>;

const TIME = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

function whenOf(retryAt: number, now: number): string {
  const time = TIME.format(retryAt);

  return daysBetween(retryAt, now) === 0 ? `at ${time}` : `on ${DAY.format(retryAt)} at ${time}`;
}

export function waitText({ reason, retryAt }: Readonly<Wait>, now: number): string {
  const texts = WAITING[reason];

  return retryAt <= now ? texts.due : filled(texts.until, { when: whenOf(retryAt, now) });
}
