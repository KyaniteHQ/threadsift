import type {
  GuardedDeleteRequest,
  RaisedRevision,
} from "../../../src/core/contract/guarded-delete-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { clamp } from "../base/clamp.ts";
import type { PressedItem } from "./pressed-item.ts";

export const UNDO_MS = 8000;

export const LATE_MS = 10_000;

const LIFE_MS = 30_000;

export const DELETE_ANSWER_MS = 10_000;

const SETTLE_MS = 2000;

export type Refusal = "signed-out" | "signed-in-again" | "library-changed" | "no-route" | "refused";

export type DeleteAnswer =
  | { readonly kind: "gone"; readonly raised: ReadonlyArray<RaisedRevision> }
  | { readonly kind: "changed" | "too-late"; readonly item: Item }
  | { readonly kind: Refusal };

export type DeletionStep =
  | { readonly kind: "sending" }
  | { readonly kind: "checking" | "failed" | "unknown"; readonly refusal: Refusal | null }
  | { readonly kind: "asleep" }
  | { readonly kind: "gone"; readonly doubted: boolean }
  | Extract<DeleteAnswer, { readonly kind: "changed" | "too-late" }>;

export interface DeletionCalls {
  readonly send: (id: number, request: Readonly<GuardedDeleteRequest>) => Promise<DeleteAnswer>;
  readonly instanceNow: () => number | null;
  readonly now: () => number;
  readonly after: (ms: number, run: () => void) => () => void;
}

export interface DeletePress {
  readonly item: PressedItem;
  readonly signIn: string;
}

const NO_ANSWER = { kind: "no-answer" } as const;

export class Deletion {
  private readonly press: DeletePress;
  private readonly calls: DeletionCalls;
  private readonly moved: (step: DeletionStep) => void;
  private readonly pressedAt: number;
  private cancel: () => void;
  private request: GuardedDeleteRequest | null = null;
  private turn: "first" | "second" | "last" = "first";
  private doubted = false;
  private stopped = false;

  constructor(press: DeletePress, calls: DeletionCalls, moved: (step: DeletionStep) => void) {
    this.press = press;
    this.calls = calls;
    this.moved = moved;
    this.pressedAt = calls.now();
    this.cancel = calls.after(UNDO_MS, this.begin);
  }

  waits(): boolean {
    return this.request === null;
  }

  sendNow(): void {
    this.cancel();
    this.begin();
  }

  stop(): void {
    this.stopped = true;
    this.cancel();
  }

  private instanceNow(): number {
    return this.calls.instanceNow() ?? this.calls.now();
  }

  private readonly begin = (): void => {
    if (this.calls.now() - this.pressedAt > UNDO_MS + LATE_MS) {
      this.end({ kind: "asleep" });

      return;
    }

    const { item, signIn } = this.press;
    const request = {
      itemRevision: item.revision,
      signIn,
      notAfter: Math.round(this.instanceNow() + LIFE_MS),
    };

    this.request = request;
    this.moved({ kind: "sending" });
    void this.send(request);
  };

  private async send(request: Readonly<GuardedDeleteRequest>): Promise<void> {
    const sentAt = this.calls.now();
    const answer = await this.calls.send(this.press.item.id, request).catch(() => NO_ANSWER);

    if (this.stopped) return;

    switch (answer.kind) {
      case "gone":
        this.end({ kind: "gone", doubted: this.doubted });
        break;
      case "changed":
      case "too-late":
        this.end(answer);
        break;
      case "no-answer":
        this.unsettled(request, sentAt, null);
        break;
      case "signed-out":
      case "signed-in-again":
      case "library-changed":
      case "no-route":
      case "refused":
        this.unsettled(request, sentAt, answer.kind);
        break;
      default:
        answer satisfies never;
    }
  }

  private unsettled(
    request: Readonly<GuardedDeleteRequest>,
    sentAt: number,
    refusal: Refusal | null,
  ): void {
    this.doubted ||= refusal === null;

    if (this.turn === "last") {
      this.end({ kind: "unknown", refusal });

      return;
    }

    if (!this.doubted) {
      this.end({ kind: "failed", refusal });

      return;
    }

    this.moved({ kind: "checking", refusal });

    if (this.turn === "second") {
      this.askLast(request);

      return;
    }

    this.turn = "second";
    this.cancel = this.calls.after(
      clamp(sentAt + DELETE_ANSWER_MS - this.calls.now(), 0, DELETE_ANSWER_MS),
      () => {
        if (this.instanceNow() <= request.notAfter) void this.send(request);
        else this.askLast(request);
      },
    );
  }

  private askLast(request: Readonly<GuardedDeleteRequest>): void {
    this.cancel = this.calls.after(
      clamp(request.notAfter + SETTLE_MS - this.instanceNow(), 0, LIFE_MS + SETTLE_MS),
      () => {
        this.turn = "last";
        void this.send(request);
      },
    );
  }

  private end(step: DeletionStep): void {
    this.stopped = true;
    this.moved(step);
  }
}
