import type { Item } from "../../src/core/contract/item-wire.ts";
import type { ReadMarkRequest } from "../../src/core/contract/reading-progress.ts";
import type { ItemWrites, Origin, WriteAnswer } from "./item-writes.ts";
import type { PressedItem } from "./pressed-item.ts";

export type MarkAnswer =
  | WriteAnswer
  | { readonly kind: "refused" }
  | { readonly kind: "library-changed" }
  | { readonly kind: "no-item" }
  | { readonly kind: "no-route" };

export type MarkTrouble = "not-marked" | "unanswered" | "no-route";

export interface MarkOutcome {
  readonly answered: (item: Item, origin: Origin) => void;
  readonly missing: () => void;
  readonly replaced: () => void;
  readonly confirm: (id: number) => void;
  readonly tell: (trouble: MarkTrouble, title: string) => void;
  readonly silence: () => void;
}

type Pressed = Pick<PressedItem, "id" | "revision" | "title">;

export type Wishes = ReadonlyMap<number, boolean>;

export interface Marks {
  readonly press: (item: Pressed, read: boolean) => void;
  readonly wishes: () => Wishes;
  readonly raised: (id: number) => number | null;
  readonly leave: () => void;
  readonly subscribe: (changed: () => void) => () => void;
}

type Put = (id: number, request: Readonly<ReadMarkRequest>) => Promise<MarkAnswer>;

interface Waiting {
  readonly read: boolean;
  readonly title: string;
}

class MarkLanes implements Marks {
  private lanes = new Map<number, Waiting | null>();
  private readonly revisions = new Map<number, number>();
  private readonly listeners = new Set<() => void>();
  private readonly put: Put;
  private readonly writes: ItemWrites;
  private readonly outcome: MarkOutcome;
  private wished: Wishes = new Map();

  constructor(put: Put, writes: ItemWrites, outcome: MarkOutcome) {
    this.put = put;
    this.writes = writes;
    this.outcome = outcome;
  }

  readonly press: Marks["press"] = (item, read) => {
    const { id, title } = item;

    this.wish(id, read);

    if (this.lanes.has(id)) this.lanes.set(id, { read, title });
    else void this.send(item, read);
  };

  readonly wishes: Marks["wishes"] = () => this.wished;

  readonly raised: Marks["raised"] = (id) => this.revisions.get(id) ?? null;

  readonly leave: Marks["leave"] = () => {
    this.lanes = new Map();
    this.publish(new Map());
    this.outcome.silence();
  };

  readonly subscribe: Marks["subscribe"] = (changed) => {
    this.listeners.add(changed);

    return () => {
      this.listeners.delete(changed);
    };
  };

  private wish(id: number, read: boolean | null): void {
    const next = new Map(this.wished);

    if (read === null) next.delete(id);
    else next.set(id, read);

    this.publish(next);
  }

  private publish(wished: Readonly<Wishes>): void {
    this.wished = wished;
    for (const changed of this.listeners) changed();
  }

  private async send(item: Pressed, read: boolean): Promise<void> {
    const { id, revision } = item;
    const { lanes } = this;

    lanes.set(id, null);

    const write = this.writes.leave(id);
    const answer = await this.put(id, { read, itemRevision: revision }).catch(() => null);
    const stored = answer?.kind === "stored" ? answer.item.revision : null;
    const held = answer?.kind === "stored" || answer?.kind === "changed" ? answer.item : null;
    const origin = this.writes.settle(write, held === null ? "lost" : "answered");

    if (lanes !== this.lanes) return;

    if (stored !== null) this.revisions.set(id, stored);
    if (held !== null) this.outcome.answered(held, origin);

    const waiting = lanes.get(id) ?? null;

    if (stored !== null && waiting !== null) {
      await this.send({ id, revision: stored, title: waiting.title }, waiting.read);

      return;
    }

    lanes.delete(id);
    this.wish(id, null);
    this.tell({ id, title: waiting?.title ?? item.title }, answer);
  }

  private tell({ id, title }: Omit<Pressed, "revision">, answer: MarkAnswer | null): void {
    const { tell, confirm, missing, replaced } = this.outcome;

    if (answer === null) {
      tell("unanswered", title);
      confirm(id);

      return;
    }

    if (answer.kind === "stored") return;

    if (answer.kind === "library-changed") {
      replaced();

      return;
    }

    tell(answer.kind === "no-route" ? "no-route" : "not-marked", title);
    if (answer.kind === "no-item" || answer.kind === "no-route") missing();
  }
}

export function createMarks(put: Put, writes: ItemWrites, outcome: MarkOutcome): Marks {
  return new MarkLanes(put, writes, outcome);
}
