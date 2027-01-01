import type { Source } from "../../../core/contract/item-contract.ts";
import type { SearchPartKind } from "../../../core/contract/search-contract.ts";
import { searchText } from "../../../core/contract/search-terms.ts";
import { MarkdownBlocks } from "./search-blocks.ts";
import { partChunks } from "./search-chunks.ts";
import { HiddenPlaces } from "./search-hidden.ts";

const PIECES_MAX = 4096;

const STEP_UNITS = 100_000;

const HIDING = /\[|`{3}|~{3}/u;

class ShownText {
  private readonly flat: Array<string> = [];
  private readonly done: Array<string> = [];
  private readonly bodies: ReadonlyArray<string>;
  private pieces: Array<string> = [];
  private start = 0;
  private at = 0;

  constructor(bodies: ReadonlyArray<string>) {
    this.bodies = bodies;
  }

  hide(from: number, to: number, left: string): void {
    this.endedBefore(from);

    for (let end = this.end(); to > end; end = this.end()) {
      this.kept(from, left);
      this.at = end;
      this.ended();
    }

    this.kept(from, left);
    this.at = to;
  }

  texts(): ReadonlyArray<string> {
    while (this.done.length < this.bodies.length) this.ended();

    return this.done;
  }

  private end(): number {
    return this.start + (this.bodies[this.done.length]?.length ?? 0);
  }

  private endedBefore(from: number): void {
    while (this.end() <= from) this.ended();
  }

  private kept(to: number, left: string): void {
    const body = this.bodies[this.done.length] ?? "";

    if (to > this.at) this.pieces.push(body.slice(this.at - this.start, to - this.start));
    this.pieces.push(left);

    if (this.pieces.length >= PIECES_MAX) {
      this.flat.push(this.pieces.join(""));
      this.pieces = [];
    }
  }

  private ended(): void {
    const body = this.bodies[this.done.length] ?? "";
    const rest = body.slice(this.at - this.start);

    this.done.push([...this.flat, ...this.pieces, rest].join(""));
    this.start += body.length;
    this.at = this.start;
    this.flat.length = 0;
    this.pieces = [];
  }
}

function* blocksOf(text: string, wanted: boolean) {
  let next = STEP_UNITS;

  for (const block of wanted ? new MarkdownBlocks(text).all() : []) {
    const rests = block.from >= next;

    if (rests) next = block.from + STEP_UNITS;
    yield { ...block, rests };
  }
}

export function* shownSteps(
  source: Source | undefined,
  text: string | null,
  bodies: ReadonlyArray<string>,
): Generator<void, ReadonlyArray<string>> {
  if (source === "reddit" || text === null || !HIDING.test(text)) return bodies;
  if (text !== bodies.join("")) return bodies;

  const shown = new ShownText(bodies);
  const hidden = new HiddenPlaces();

  for (const { kind, from, to, rests } of blocksOf(text, text.includes("]:"))) {
    const block = text.slice(from, to);

    if (rests) yield;
    if (kind === "paragraph" && block.includes("[")) hidden.learn(block);
  }

  for (const { kind, from, to, rests } of blocksOf(text, true)) {
    const block = text.slice(from, to);
    const hide = (start: number, end: number, left: string) => {
      if (end > start) shown.hide(from + start, from + end, left);
    };

    if (rests) yield;
    if (kind === "language") hide(0, to - from, "");
    else if (block.includes("[")) {
      if (kind === "line") hidden.hideFrom(block, 0, hide);
      else hidden.hideIn(block, hide);
    }
  }

  return shown.texts();
}

export function shownBodies(
  source: Source | undefined,
  text: string,
  bodies: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const steps = shownSteps(source, text, bodies);
  let step = steps.next();

  while (step.done !== true) step = steps.next();

  return step.value;
}

export interface PartRow {
  readonly body: string;
  readonly folded: string;
}

export function partRows(
  kind: SearchPartKind,
  text: string,
  source?: Source,
): ReadonlyArray<PartRow> {
  const bodies = partChunks(kind, text);
  const shown = kind === "post-text" ? shownBodies(source, text, bodies) : bodies;

  return bodies.map((body, at) => ({ body, folded: searchText(shown[at] ?? body) }));
}
