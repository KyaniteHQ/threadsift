import type { Pane } from "./pane-widths.ts";

export interface DragHost {
  readonly app: () => HTMLElement | null;
  readonly drawn: (pane: Pane) => number;
  readonly saved: (pane: Pane) => number | null;
  readonly show: (pane: Pane, wanted: number) => void;
  readonly settle: (pane: Pane, start: Readonly<Start>, commit: boolean) => void;
}

export interface Start {
  readonly width: number;
  readonly saved: number | null;
}

type Drag =
  | { readonly kind: "idle" }
  | {
      readonly kind: "dragging";
      readonly pane: Pane;
      readonly handle: HTMLElement;
      readonly pointerId: number;
      readonly startX: number;
      readonly start: Start;
    };

const IDLE: Drag = { kind: "idle" };

export const POINTER_EVENTS = [
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "lostpointercapture",
] as const;

export class PaneDrag {
  readonly #host: DragHost;
  #drag: Drag = IDLE;
  #wanted: number | null = null;
  #frame = 0;

  readonly #onEscape = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || this.#drag.kind !== "dragging") return;

    event.preventDefault();
    event.stopPropagation();
    this.end(false);
  };

  readonly #onBlur = (): void => {
    this.end(true);
  };

  constructor(host: DragHost) {
    this.#host = host;
  }

  get active(): Pane | null {
    return this.#drag.kind === "dragging" ? this.#drag.pane : null;
  }

  pointer(handle: HTMLElement, pane: Pane, event: PointerEvent): void {
    switch (event.type) {
      case "pointerdown":
        this.#start(handle, pane, event);
        break;
      case "pointermove":
        this.#move(event);
        break;
      default:
        if (this.#drag.kind === "dragging" && event.pointerId === this.#drag.pointerId) {
          this.end(true);
        }
    }
  }

  end(commit: boolean): void {
    const drag = this.#drag;

    if (drag.kind !== "dragging") return;

    if (commit) this.#flush();

    this.#drag = IDLE;
    this.#wanted = null;
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;

    if (drag.handle.hasPointerCapture(drag.pointerId)) {
      drag.handle.releasePointerCapture(drag.pointerId);
    }

    delete drag.handle.dataset["active"];
    window.removeEventListener("keydown", this.#onEscape, true);
    window.removeEventListener("blur", this.#onBlur);
    delete this.#host.app()?.dataset["resizing"];
    this.#host.settle(drag.pane, drag.start, commit);
  }

  #start(handle: HTMLElement, pane: Pane, event: PointerEvent): void {
    const app = this.#host.app();

    if (event.button !== 0 || this.#drag.kind !== "idle" || app === null) return;

    handle.setPointerCapture(event.pointerId);
    this.#drag = {
      kind: "dragging",
      pane,
      handle,
      pointerId: event.pointerId,
      startX: event.clientX,
      start: { width: this.#host.drawn(pane), saved: this.#host.saved(pane) },
    };
    handle.dataset["active"] = "";
    app.dataset["resizing"] = pane;
    window.addEventListener("keydown", this.#onEscape, true);
    window.addEventListener("blur", this.#onBlur);
  }

  #move(event: PointerEvent): void {
    const drag = this.#drag;

    if (drag.kind !== "dragging" || event.pointerId !== drag.pointerId) return;

    this.#wanted = drag.start.width + event.clientX - drag.startX;

    if (this.#frame === 0) {
      this.#frame = requestAnimationFrame(() => {
        this.#frame = 0;
        this.#flush();
      });
    }
  }

  #flush(): void {
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;

    if (this.#drag.kind === "dragging" && this.#wanted !== null) {
      this.#host.show(this.#drag.pane, this.#wanted);
    }

    this.#wanted = null;
  }
}
