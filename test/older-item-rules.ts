import { array, boolean, constantFrom, nat, record } from "fast-check";

import { DAY_MS } from "../src/core/contract/time-units.ts";

export interface Held {
  readonly id: number;
  readonly savedAt: number;
  text: boolean;
  percent: number | null;
  marked: boolean;
  on: number | null;
}

export interface Drawn {
  readonly age: number;
  readonly minute: number;
  readonly text: boolean;
  readonly percent: number | null;
  readonly marked: boolean;
  readonly on: number | null;
}

const drawn = record({
  age: nat(2),
  minute: nat(3),
  text: constantFrom(true, true, true, true, false),
  percent: constantFrom(null, null, 40, 100),
  marked: constantFrom(false, false, false, true),
  on: constantFrom(null, null, null, 0, -1, -3, 1, 2),
});

const EVENTS = [
  "read",
  "read twice at once",
  "swap",
  "swap twice at once",
  "swap all around",
  "swap an Item that is not shown",
  "swap on another day",
  "swap in another library",
  "midnight before the swap is written",
  "midnight and a first read before the swap is written",
  "another library before the swap is written",
  "next day",
  "mark",
  "mark as unread",
  "delete",
  "withdraw",
  "regain",
  "add",
] as const;

export type Event = (typeof EVENTS)[number];

export const stored = array(drawn, { minLength: 1, maxLength: 7 });

export const steps = array(
  record({
    event: constantFrom<Event>(...EVENTS, "swap", "swap", "swap"),
    at: nat(100),
    ahead: boolean(),
    added: drawn,
  }),
  { minLength: 1, maxLength: 40, size: "max" },
);

const byAge = (a: Held, b: Held) => a.savedAt - b.savedAt || a.id - b.id;

export class OlderItems {
  held: ReadonlyArray<Held> = [];
  empty: number | null = null;
  day: number;

  constructor(day: number) {
    this.day = day;
  }

  dayBeside(ahead: boolean): number {
    return this.day + (ahead ? DAY_MS : -DAY_MS);
  }

  columnsOf({ age, minute, text, percent, marked, on }: Drawn) {
    return {
      savedAt: this.day - DAY_MS * (1 + age) + minute,
      postText: text ? "Text." : null,
      readingProgress: percent,
      readToEnd: marked,
      resurfacedOn: on === null ? null : this.day + on * DAY_MS,
    };
  }

  shown(): Held | null {
    if (this.empty === this.day) return null;

    return this.held.findLast(({ on, text }) => on === this.day && text) ?? null;
  }

  eligible(but: Held | null = null): ReadonlyArray<Held> {
    return this.held
      .filter(
        (item) =>
          item !== but &&
          item.savedAt < this.day &&
          item.text &&
          !item.marked &&
          item.percent !== 100 &&
          (item.on === null || item.on <= this.day),
      )
      .toSorted(byAge);
  }

  private notShownYesterday(among: ReadonlyArray<Held>): Held | undefined {
    const never = among.find(({ on }) => on === null);

    if (never !== undefined) return never;

    const [longestAgo] = among
      .filter(({ on }) => on !== null && on < this.day - DAY_MS)
      .toSorted((a, b) => (a.on ?? 0) - (b.on ?? 0) || byAge(a, b));

    return longestAgo;
  }

  read(): number | null {
    if (this.empty === this.day) return null;

    const now = this.shown();

    if (now !== null) return now.id;

    const pick = this.notShownYesterday(this.eligible());

    if (pick === undefined) {
      this.empty = this.day;

      return null;
    }

    pick.on = this.day;

    return pick.id;
  }

  swap(replaced: number): number | "older-changed" {
    const now = this.shown();

    if (now?.id !== replaced) return "older-changed";

    for (const item of this.held) {
      if (item !== now && item.on === this.day) item.on = this.day - DAY_MS;
    }

    const others = this.eligible(now);
    const round = others.filter(({ on }) => on === this.day - DAY_MS);
    const next =
      this.notShownYesterday(others) ?? round.find((item) => byAge(item, now) > 0) ?? round[0];

    if (next === undefined) return now.id;

    next.on = this.day;
    now.on = this.day - DAY_MS;

    return next.id;
  }

  days() {
    return Object.fromEntries(
      this.held.map(({ id, on }) => [id, on === null ? null : (on - this.day) / DAY_MS]),
    );
  }
}
