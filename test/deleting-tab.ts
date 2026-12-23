import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";

import type { GuardedDeleteRequest } from "../src/core/contract/guarded-delete-contract.ts";
import { DELETE_ANSWER_MS } from "../web/src/deletion.ts";
import type { DeleteAnswer } from "../web/src/deletion.ts";
import { createDeletions } from "../web/src/deletions.ts";
import type { DeletionNotice, Deletions } from "../web/src/deletions.ts";
import { pressedOf } from "../web/src/pressed-item.ts";
import { DeletingInstance } from "./deleting-instance.ts";

interface Press {
  readonly id: number;
  readonly library: number;
  readonly at: number;
  request: GuardedDeleteRequest | null;
  sends: number;
  deleted: boolean;
  end: "undone" | "refused" | "gone" | "unknown" | "left" | null;
}

interface Travelling {
  readonly arrive: () => void;
  readonly answer: () => void;
  readonly lose: () => void;
}

interface Timer {
  readonly due: number;
  readonly run: () => void;
}

const UNDO_MS = 8000;

const LATEST_MS = UNDO_MS + 10_000;

const REFUSALS = new Set<DeletionNotice>(["changed", "processing", "failed"]);

export class DeletingTab {
  readonly instance = new DeletingInstance();
  readonly said: Array<string> = [];
  readonly presses: Array<Press> = [];
  readonly travelling: Array<Travelling> = [];
  signIn: string | null = this.instance.cookie;
  private readonly ahead: number;
  private behind = 0;
  private timers: ReadonlyArray<Timer> = [];
  private deletions: Deletions;

  constructor(ahead = 0) {
    this.ahead = ahead;
    this.deletions = this.opened();
  }

  private after(ms: number, run: () => void): () => void {
    const timer = { due: this.instance.now + ms, run };

    this.timers = [...this.timers, timer];

    return () => {
      this.timers = this.timers.filter((other) => other !== timer);
    };
  }

  private opened(): Deletions {
    const { library } = this.instance;

    return createDeletions(
      {
        send: (id, request) => this.sent(library, id, request),
        instanceNow: () => this.instance.now - this.behind + this.ahead,
        now: () => this.instance.now,
        after: (ms, run) => this.after(ms, run),
      },
      {
        signIn: () => this.signIn,
        hides: () => {},
        gone: (id) => {
          const press = this.open(id) ?? assert.fail("an Item is gone without a press");

          press.end = "gone";
          assert.ok(!this.instance.holds(press.library, id), "a stored Item was said to be gone");
        },
        kept: () => {},
        refused: (refusal) => {
          this.said.push(refusal);
        },
        tell: ({ id }, notice) => {
          this.said.push(`${notice} ${String(id)}`);
          this.told(this.open(id), notice);
        },
        silence: (id) => {
          this.said.push(`silent ${String(id)}`);
        },
      },
    );
  }

  private open(id: number): Press | undefined {
    return this.presses.findLast((press) => press.id === id && press.end === null);
  }

  private told(press: Press | undefined, notice: DeletionNotice): void {
    if (press === undefined) return;

    if (REFUSALS.has(notice)) {
      assert.ok(!press.deleted, "the tab said that its delete did not happen, but it did");
      press.end = "refused";
    } else if (notice === "asleep") {
      press.end = "undone";
    } else if (notice === "unknown") {
      press.end = "unknown";
    }
  }

  private sent(
    library: number,
    id: number,
    request: Readonly<GuardedDeleteRequest>,
  ): Promise<DeleteAnswer> {
    const press = this.open(id) ?? assert.fail("a delete was sent without an open press");
    const waited = this.instance.now - press.at;

    if (press.request === null) {
      assert.ok(waited >= UNDO_MS && waited <= LATEST_MS, `sent after ${String(waited)} ms`);
    } else {
      assert.deepEqual(request, press.request, "a delete was sent again with other values");
    }

    press.request = request;
    press.sends += 1;
    assert.ok(press.sends <= 3, "a fourth request");

    return this.carried(press, { library, id, cookie: this.instance.cookie, request });
  }

  private carried(press: Press, sent: Parameters<DeletingInstance["answer"]>[0]) {
    const { promise, resolve, reject } = Promise.withResolvers<DeleteAnswer>();
    let answer: DeleteAnswer | null = null;
    const lose = () => {
      reject(new Error("no answer"));
    };

    this.travelling.push({
      arrive: () => {
        answer ??= this.instance.answer(sent, () => {
          assert.notEqual(press.end, "undone", "an undone delete deleted its Item");
          assert.notEqual(press.end, "refused", "a delete happened after it was said not to");
          press.deleted = true;
        });
      },
      answer: () => {
        if (answer === null) return;

        this.behind = 0;
        resolve(answer);
      },
      lose,
    });
    this.after(DELETE_ANSWER_MS, lose);

    return promise;
  }

  hidden(id: number) {
    return this.deletions.hidden().get(id);
  }

  press(id: number): boolean {
    const hides = this.hidden(id) !== undefined;
    const { library, now } = this.instance;

    if (!hides) {
      this.presses.push({
        id,
        library,
        at: now,
        request: null,
        sends: 0,
        deleted: false,
        end: null,
      });
    }

    const taken = this.deletions.press(pressedOf(this.instance.item(id)));

    assert.ok(!(taken && hides), "a hidden Item was deleted again");

    return taken;
  }

  private undone(which: (press: Readonly<Press>) => boolean): void {
    for (const press of this.presses) {
      if (press.end === null && press.sends === 0 && which(press)) press.end = "undone";
    }
  }

  keep(id: number): void {
    this.undone((press) => press.id === id);
    this.deletions.keep(id);
  }

  pageHides(): void {
    this.undone(() => true);
    this.deletions.pageHides();
  }

  missing(id: number): void {
    this.deletions.missing(id);
  }

  opensAgain(): void {
    this.undone(() => true);
    for (const press of this.presses) press.end ??= "left";
    this.deletions.leave();
    this.signIn = this.instance.cookie;
    this.deletions = this.opened();
  }

  served(at: number): void {
    const travelling = this.travelling.at(at);

    travelling?.arrive();
    travelling?.answer();
  }

  private async fired(until: number): Promise<void> {
    const next = this.timers.toSorted((a, b) => a.due - b.due)[0];

    if (next === undefined || next.due > until) return;

    this.instance.now = Math.max(this.instance.now, next.due);
    this.timers = this.timers.filter((timer) => timer !== next);
    next.run();
    await setImmediate();
    await this.fired(until);
  }

  async pass(ms: number): Promise<void> {
    const until = this.instance.now + ms;

    await setImmediate();
    await this.fired(until);
    this.instance.now = until;
  }

  stalls(ms: number): void {
    this.instance.now += ms;
  }

  async sleep(ms: number): Promise<void> {
    this.stalls(ms);
    this.behind += ms;
    await this.pass(0);
  }

  check(): void {
    for (const { id } of this.presses) {
      const open = this.open(id);
      const hiding = this.hidden(id);

      if (open === undefined) {
        assert.ok(hiding === undefined || hiding === "gone", "hidden after the end of its delete");
      } else {
        assert.equal(hiding, open.sends === 0 ? "waiting" : "sending");
      }
    }
  }
}
