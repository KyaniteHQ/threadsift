import type { Item } from "../../src/core/contract/item-wire.ts";
import { Deletion } from "./deletion.ts";
import type { DeletePress, DeletionCalls, DeletionStep, Refusal } from "./deletion.ts";
import { pressedOf } from "./pressed-item.ts";
import type { PressedItem } from "./pressed-item.ts";

type Hiding = "waiting" | "sending" | "gone";

export type Hidden = Readonly<ReadonlyMap<number, Hiding>>;

export type DeletionNotice =
  | "waiting"
  | "sending"
  | "checking"
  | "deleted"
  | "changed"
  | "processing"
  | "failed"
  | "asleep"
  | "unknown";

export interface DeletionOutcome {
  readonly signIn: () => string | null;
  readonly hides: () => void;
  readonly gone: (id: number) => void;
  readonly kept: (item: Item | null) => void;
  readonly refused: (refusal: Refusal) => void;
  readonly tell: (item: PressedItem, notice: DeletionNotice) => void;
  readonly silence: (id: number) => void;
}

export interface Deletions {
  readonly press: (item: PressedItem) => boolean;
  readonly keep: (id: number) => void;
  readonly missing: (id: number) => void;
  readonly pageHides: () => void;
  readonly leave: () => void;
  readonly hidden: () => Hidden;
  readonly subscribe: (changed: () => void) => () => void;
}

class TabDeletions implements Deletions {
  private readonly calls: DeletionCalls;
  private readonly outcome: DeletionOutcome;
  private readonly running = new Map<number, Deletion>();
  private readonly gone = new Set<number>();
  private readonly told = new Set<number>();
  private readonly listeners = new Set<() => void>();
  private view: Hidden = new Map();

  constructor(calls: DeletionCalls, outcome: DeletionOutcome) {
    this.calls = calls;
    this.outcome = outcome;
  }

  readonly hidden: Deletions["hidden"] = () => this.view;

  readonly subscribe: Deletions["subscribe"] = (changed) => {
    this.listeners.add(changed);

    return () => {
      this.listeners.delete(changed);
    };
  };

  readonly press: Deletions["press"] = (item) => {
    if (this.view.has(item.id)) return false;

    const signIn = this.outcome.signIn();

    if (signIn === null || this.calls.instanceNow() === null) {
      this.outcome.refused("no-route");

      return false;
    }

    const press = { item, signIn };

    this.running.set(
      item.id,
      new Deletion(press, this.calls, (step) => {
        this.moved(press, step);
      }),
    );
    this.publish();
    this.tell(item, "waiting");
    this.outcome.hides();

    return true;
  };

  readonly keep: Deletions["keep"] = (id) => {
    if (this.stopWaiting(id)) this.outcome.kept(null);
  };

  readonly missing: Deletions["missing"] = (id) => {
    if (!this.running.has(id)) this.silence(id);

    this.gone.add(id);
    this.publish();
  };

  readonly pageHides: Deletions["pageHides"] = () => {
    for (const id of this.running.keys()) this.stopWaiting(id);
  };

  readonly leave: Deletions["leave"] = () => {
    for (const deletion of this.running.values()) deletion.stop();
    for (const id of this.told) this.silence(id);

    this.running.clear();
    this.publish();
  };

  private stopWaiting(id: number): boolean {
    const deletion = this.running.get(id);

    if (deletion?.waits() !== true) return false;

    deletion.stop();
    this.end(id);
    this.silence(id);

    return true;
  }

  private moved({ item, signIn }: DeletePress, step: DeletionStep): void {
    switch (step.kind) {
      case "sending":
        this.publish();
        this.tell(item, "sending");
        break;
      case "checking":
        this.tell(item, "checking");
        this.report(step.refusal, signIn);
        break;
      case "gone":
        this.gone.add(item.id);
        this.end(item.id);
        this.outcome.gone(item.id);
        if (step.doubted) this.tell(item, "deleted");
        else this.silence(item.id);
        break;
      case "changed":
        this.keeps(pressedOf(step.item), item.processing ? "processing" : "changed", step.item);
        break;
      case "too-late":
        this.keeps(pressedOf(step.item), "failed", step.item);
        break;
      case "asleep":
        this.keeps(item, "asleep", null);
        break;
      case "failed":
      case "unknown":
        this.keeps(item, step.kind, null);
        if (step.kind === "failed" && step.refusal === "no-route") this.silence(item.id);
        this.report(step.refusal, signIn);
        break;
      default:
        step satisfies never;
    }
  }

  private keeps(item: PressedItem, notice: DeletionNotice, copy: Item | null): void {
    this.end(item.id);
    this.outcome.kept(copy);
    this.tell(item, notice);
  }

  private report(refusal: Refusal | null, signIn: string): void {
    if (refusal === null) return;

    if (refusal !== "signed-out" || signIn === this.outcome.signIn()) this.outcome.refused(refusal);
  }

  private end(id: number): void {
    this.running.delete(id);
    this.publish();
  }

  private tell(item: PressedItem, notice: DeletionNotice): void {
    this.told.add(item.id);
    this.outcome.tell(item, notice);
  }

  private silence(id: number): void {
    if (this.told.delete(id)) this.outcome.silence(id);
  }

  private publish(): void {
    const next = new Map<number, Hiding>();

    for (const [id, deletion] of this.running) {
      next.set(id, deletion.waits() ? "waiting" : "sending");
    }
    for (const id of this.gone) next.set(id, "gone");

    this.view = next;
    for (const changed of this.listeners) changed();
  }
}

export function createDeletions(calls: DeletionCalls, outcome: DeletionOutcome): Deletions {
  return new TabDeletions(calls, outcome);
}
