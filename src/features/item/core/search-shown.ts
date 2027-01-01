import type { Source } from "../../../core/contract/item-contract.ts";
import type { SearchPartKind } from "../../../core/contract/search-contract.ts";
import { searchText } from "../../../core/contract/search-terms.ts";
import { MarkdownBlocks } from "./search-blocks.ts";
import type { Block } from "./search-blocks.ts";
import { isFollowedDirectly, partChunks } from "./search-chunks.ts";
import { HiddenPlaces } from "./search-hidden.ts";

const PIECES_MAX = 4096;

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

function runsOf(bodies: ReadonlyArray<string>): ReadonlyArray<ReadonlyArray<string>> {
  const runs: Array<Array<string>> = [];

  for (const [at, body] of bodies.entries()) {
    if (at > 0 && isFollowedDirectly(bodies[at - 1] ?? "")) runs.at(-1)?.push(body);
    else runs.push([body]);
  }

  return runs;
}

type Visit = (run: number, block: Block, text: string, whole: boolean) => void;

function eachBlock(runs: ReadonlyArray<string>, visit: Visit): void {
  const blocks = new MarkdownBlocks();

  for (const [at, text] of runs.entries()) {
    const last = at === runs.length - 1;

    for (const block of blocks.of(text, at > 0)) {
      visit(at, block, text.slice(block.from, block.to), last || block.to < text.length);
    }
  }
}

export function shownBodies(
  source: Source | undefined,
  bodies: ReadonlyArray<string>,
): ReadonlyArray<string> {
  if (source === "reddit") return bodies;

  const runs = runsOf(bodies);
  const texts = runs.map((run) => run.join(""));
  const shown = runs.map((run) => new ShownText(run));
  const hidden = new HiddenPlaces();

  eachBlock(texts, (_, { kind }, text, whole) => {
    if (kind === "paragraph") hidden.learn(text, whole);
  });
  eachBlock(texts, (run, { kind, from, to }, text, whole) => {
    const hide = (start: number, end: number, left: string) => {
      if (end > start) shown[run]?.hide(from + start, from + end, left);
    };

    if (kind === "language") hide(0, to - from, "");
    else if (kind === "line") hidden.hideFrom(text, 0, whole, hide);
    else hidden.hideIn(text, whole, hide);
  });

  return shown.flatMap((run) => run.texts());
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
  const shown = kind === "post-text" ? shownBodies(source, bodies) : bodies;

  return bodies.map((body, at) => ({ body, folded: searchText(shown[at] ?? body) }));
}
