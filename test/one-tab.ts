import assert from "node:assert/strict";

import type { ReadingProgress } from "../src/core/contract/reading-progress.ts";
import { createCopies } from "../web/src/copies.ts";
import { createItemWrites } from "../web/src/item-writes.ts";
import { createMarks } from "../web/src/marks.ts";
import { createProgressSender } from "../web/src/progress-sender.ts";
import { createReadingRecord, sendersOf } from "../web/src/reading-record.ts";
import { NO_OPENING, heldList, itemOf, ready } from "./list-fixtures.ts";
import { ID, StoredItem, libraryName } from "./tab-library.ts";
import type { Moment, Press } from "./tab-library.ts";

export interface Plan {
  readonly presses: number;
  readonly moves: ReadonlyArray<ReadingProgress>;
  readonly foreign: number;
  readonly texts: number;
  readonly restores: number;
  readonly loses: boolean;
}

export interface Travelling {
  readonly kind: string;
  readonly arrive: () => void;
  readonly answer: () => void;
  readonly lose: () => void;
  state: "sent" | "arrived";
  open: boolean;
}

export class OneTab {
  readonly instance = new StoredItem();
  private readonly held = heldList(ready([itemOf(ID, 1)], null));
  travelling: Array<Travelling> = [];
  readonly left: {
    presses: number;
    moves: number;
    foreign: number;
    texts: number;
    restores: number;
  };
  readonly plan: Plan;
  private readonly movedAt = new Map<number | null, Moment>();
  press: Press | null = null;
  told = false;
  due = false;
  lost = false;
  marksSent = 0;
  private readonly writes = createItemWrites();

  private readonly copies = createCopies(
    this.held,
    {
      writes: this.writes,
      refresh: () => {},
      restated: () => {},
      reload: () => {
        this.copies.take(this.instance.item(), "read");
      },
    },
    () => this.sent("status", () => this.instance.item()).catch(() => "failed" as const),
  );

  readonly marks = createMarks(
    (_, request) => {
      const press = this.press ?? assert.fail("a mark left without a press");

      this.marksSent += 1;

      return this.sent("mark", () => this.instance.mark(request, press));
    },
    this.writes,
    {
      answered: this.copies.take,
      missing: () => {
        assert.fail("the Item is never gone here");
      },
      replaced: () => {
        this.told = true;
      },
      confirm: (id) => {
        void this.copies.confirm(id);
      },
      tell: () => {
        this.told = true;
      },
      silence: () => {},
    },
  );

  private readonly progress = createProgressSender(
    (_, record) => {
      const moved = this.movedAt.get(record.percent) ?? assert.fail("a record without a movement");

      return this.sent("percent", () => this.instance.measure(record, moved));
    },
    this.writes,
    {
      answered: this.copies.take,
      lost: () => {},
      confirm: this.copies.confirm,
    },
  );

  private readonly record = createReadingRecord(
    () => {
      const { revision } = this.row();

      return {
        database: libraryName(0),
        revision: this.instance.at(revision).text,
        itemRevision: revision,
      };
    },
    sendersOf(ID, () => this.progress),
    NO_OPENING,
  );

  constructor(plan: Plan) {
    this.plan = plan;
    this.left = { ...plan, moves: plan.moves.length };
  }

  row() {
    return this.held.latest.current.known[0] ?? assert.fail("the tab lost its row");
  }

  private sent<Answer>(kind: string, serve: () => Answer | null): Promise<Answer> {
    const { promise, resolve, reject } = Promise.withResolvers<Answer>();
    let answer: Answer | null = null;

    this.travelling.push({
      kind,
      state: "sent",
      open: true,
      arrive: () => {
        answer = serve();
      },
      answer: () => {
        if (answer === null) reject(new Error("refused"));
        else resolve(answer);
      },
      lose: () => {
        this.lost = true;
        reject(new Error("no answer"));
      },
    });

    return promise;
  }

  pressed(read: boolean): void {
    this.left.presses -= 1;
    this.told = false;
    this.press = {
      read,
      made: this.instance.at(this.row().revision),
      number: (this.press?.number ?? -1) + 1,
    };
    this.marks.press({ id: ID, revision: this.row().revision, title: "Item 7" }, read);
  }

  moved(): void {
    const percent = this.plan.moves.at(-this.left.moves) ?? null;

    this.left.moves -= 1;
    this.due = true;
    this.movedAt.set(percent, this.instance.now);
    this.record.moved(percent);
  }

  saved(how: "keep" | "flush"): void {
    this.due = false;
    this.record[how]();
  }
}
