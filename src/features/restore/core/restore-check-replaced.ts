import { z } from "zod";

import { hex } from "../../../core/contract/encoding.ts";
import { TASK_ROLE } from "../../../core/contract/export-contract.ts";
import { OPEN_WORK_FIELD } from "../../../core/contract/open-work.ts";
import {
  KEPT_PASS_IDS,
  RESTORE_TASK_COLLISIONS,
  START_REPLACED_CHECK,
} from "../../../core/contract/restore-check-contract.ts";
import type { ReplacedCheckState } from "../../../core/contract/restore-check-contract.ts";
import type { Replaced } from "../../export/core/export-format.ts";
import { isAbsent } from "./restore-cells.ts";
import type { Row } from "./restore-lines.ts";
import { RestoreRefused } from "./restore-refusal.ts";
import { rowIdOf } from "./restore-replaced.ts";
import type { IndexEntry, ReplacedLookup, TaskTriple } from "./restore-replaced.ts";

export interface Stream {
  readonly table: string;
  readonly folder: number | null;
}

interface Pass {
  readonly from: number;
  readonly bases: ReadonlyArray<number>;
  readonly size: number;
}

const DigestLine = z.object({ item_id: z.number().int(), task_id: z.number().int() });

const ItemLine = z.object({ id: z.number().int() });

function refused(message: string): RestoreRefused {
  return new RestoreRefused("format", message);
}

function keptPasses(tasks: Replaced["tasks"]): ReadonlyArray<Pass> {
  const passes: Array<Pass> = [];
  let from = 0;
  let bases: Array<number> = [];
  let size = 0;

  tasks.forEach(({ kept }, at) => {
    if (size + kept > KEPT_PASS_IDS) {
      passes.push({ from, bases, size });
      from = at;
      bases = [];
      size = 0;
    }

    bases.push(size);
    size += kept;
  });

  return size > 0 ? [...passes, { from, bases, size }] : passes;
}

function references({ tOld, tNew }: Readonly<IndexEntry>) {
  if (tOld > 0 && tOld === tNew) return [[tOld, TASK_ROLE.kept]] as const;

  return [
    ...(tOld > 0 ? [[tOld, TASK_ROLE.superseded] as const] : []),
    ...(tNew > 0 ? [[tNew, TASK_ROLE.winning] as const] : []),
  ];
}

async function lineHash(bytes: Uint8Array): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes.slice())));
}

function bitsOf(pass: Pass | undefined, held: string): Uint8Array {
  const size = Math.ceil((pass?.size ?? 0) / 8);

  return held.length === size * 2 ? Uint8Array.fromHex(held) : new Uint8Array(size);
}

function added(counts: Readonly<Record<string, number>>, key: string, by: number) {
  return { ...counts, [key]: (counts[key] ?? 0) + by };
}

export interface ReplacedCheck {
  readonly state: ReplacedCheckState;
  readonly rescan: ReplacedCheckState["rescan"] | null;
  readonly line: (stream: Readonly<Stream>, row: Readonly<Row>, bytes: Uint8Array) => Promise<void>;
  readonly counted: (stream: Readonly<Stream>, lines: number) => void;
  readonly rescanned: (row: Readonly<Row>) => Promise<void>;
  readonly rescannedTo: (rescan: ReplacedCheckState["rescan"]) => void;
  readonly passEnded: () => void;
}

export function replacedCheck(lookup: ReplacedLookup, held?: ReplacedCheckState): ReplacedCheck {
  return new Check(lookup, held);
}

class Check implements ReplacedCheck {
  readonly #lookup: ReplacedLookup;
  readonly #passes: ReadonlyArray<Pass>;
  #state: ReplacedCheckState;
  #bits: Uint8Array;

  constructor(lookup: ReplacedLookup, held: ReplacedCheckState = START_REPLACED_CHECK) {
    this.#lookup = lookup;
    this.#passes = keptPasses(lookup.replaced.tasks);
    this.#state = held;
    this.#bits = bitsOf(this.#passes[held.pass], held.bits);
  }

  get state(): ReplacedCheckState {
    return { ...this.#state, bits: this.#bits.toHex() };
  }

  line({ table, folder }: Readonly<Stream>, row: Readonly<Row>, bytes: Uint8Array): Promise<void> {
    if (folder === null && table === "digests") return this.#ordinaryDigest(row);
    if (folder === null && table === "ai_tasks") return this.#ordinaryTask(row, bytes);
    if (folder === 0 && table === "items") return this.#winningItem(row);
    if (folder === null || folder === 0) return Promise.resolve();
    if (table === "digests") return this.#winningDigest(folder, row);

    return table === "ai_tasks" ? this.#winningTask(folder, row, bytes) : Promise.resolve();
  }

  get rescan(): ReplacedCheckState["rescan"] | null {
    return this.#state.pass > 0 && this.#state.pass < this.#passes.length
      ? this.#state.rescan
      : null;
  }

  async rescanned(row: Readonly<Row>): Promise<void> {
    const triple = await this.#lookup.taskRole(rowIdOf(row));

    if (triple !== null) this.#kept(triple);
  }

  rescannedTo(rescan: ReplacedCheckState["rescan"]): void {
    this.#state = { ...this.#state, rescan };
  }

  passEnded(): void {
    const pass = this.#passes[this.#state.pass];
    const set = this.#bits.reduce((count, byte) => count + setBits(byte), 0);

    if (pass !== undefined && set !== pass.size) {
      throw refused("An AI task kept for a replaced Item is missing from the records");
    }

    const next = this.#state.pass + 1;

    this.#state = { ...this.#state, pass: next, rescan: { file: 0, offset: 0 } };
    this.#bits = bitsOf(this.#passes[next], "");
  }

  counted({ table, folder }: Readonly<Stream>, lines: number): void {
    if (folder !== null) this.#count("rows", `${String(folder)}/${table}`, lines);
  }

  #count(counts: "rows" | "owed" | "found" | "last", key: string, by = 1): void {
    this.#state = { ...this.#state, [counts]: added(this.#state[counts], key, by) };
  }

  #ascending(key: string, id: number): void {
    if (id <= (this.#state.last[key] ?? 0)) {
      throw refused(`The lines of ${key} of the replaced Items are not in ascending order`);
    }
  }

  #after(key: string, id: number): void {
    this.#state = { ...this.#state, last: { ...this.#state.last, [key]: id } };
  }

  async #ordinaryDigest(row: Readonly<Row>): Promise<void> {
    const { item_id: id, task_id: task } = DigestLine.parse(row);

    this.#ascending("digests", id);

    const entry = await this.#lookup.entryOf(id);

    if (entry === null && (await this.#lookup.taskRole(task)) !== null) {
      throw refused("The Digest of an Item that was not replaced names a task of a replaced Item");
    }

    if (entry !== null && (entry.tOld === 0 || entry.tOld !== task)) {
      throw refused("A replaced Item's Digest names another task than the index");
    }

    if (entry !== null) this.#count("found", "digests");
    this.#after("digests", id);
  }

  async #ordinaryTask(row: Readonly<Row>, bytes: Uint8Array): Promise<void> {
    const id = rowIdOf(row);
    const triple = await this.#lookup.taskRole(id);

    if (triple?.role === TASK_ROLE.winning) {
      const hash = await lineHash(bytes);

      if (this.#state.collisions.length >= RESTORE_TASK_COLLISIONS) {
        throw refused("The zip carries too many copies of the AI tasks of replaced Items");
      }

      this.#state = { ...this.#state, collisions: [...this.#state.collisions, [id, hash]] };
    }

    if (this.#state.pass === 0 && triple !== null) this.#kept(triple);
  }

  async #winningItem(row: Readonly<Row>): Promise<void> {
    const { id } = ItemLine.parse(row);

    this.#ascending("items", id);

    const entry = await this.#lookup.entryOf(id);

    if (entry === null) throw refused("A replacement Item is missing from the index");

    const referenced = references(entry);
    const triples = await Promise.all(referenced.map(([task]) => this.#lookup.taskRole(task)));

    if (
      !referenced.every(([, role], at) => triples[at]?.itemId === id && triples[at]?.role === role)
    ) {
      throw refused("The task list does not hold the tasks of a replaced Item");
    }

    this.#count("found", "items");
    if (entry.tOld > 0) this.#count("owed", "digests");
    if (entry.tNew > 0) this.#count("owed", `digests/${String(entry.attempt)}`);
    if (entry.tNew > 0 && entry.tNew !== entry.tOld) this.#count("owed", "ai_tasks");
    this.#state = {
      ...this.#state,
      references: this.#state.references + referenced.length,
      open: this.#state.open + (isAbsent(row[OPEN_WORK_FIELD]) ? 0 : 1),
    };
    this.#after("items", id);
  }

  async #winningDigest(folder: number, row: Readonly<Row>): Promise<void> {
    const { item_id: id, task_id: task } = DigestLine.parse(row);
    const key = `digests/${String(folder)}`;

    this.#ascending(key, id);

    const entry = await this.#lookup.entryOf(id);

    if (entry?.attempt === folder && (entry.tNew === 0 || entry.tNew !== task)) {
      throw refused("A winning Digest names another task than the index");
    }

    if (entry?.attempt === folder) this.#count("found", key);
    this.#after(key, id);
  }

  async #winningTask(folder: number, row: Readonly<Row>, bytes: Uint8Array): Promise<void> {
    const id = rowIdOf(row);
    const triple = await this.#lookup.taskRole(id);

    if (triple?.role !== TASK_ROLE.winning) return;

    const entry = await this.#lookup.entryOf(triple.itemId);
    const key = `ai_tasks/${String(folder)}`;

    if (entry?.attempt !== folder) return;

    this.#ascending(key, triple.itemId);

    const copy = this.#state.collisions.find(([task]) => task === id);

    if (copy !== undefined && copy[1] !== (await lineHash(bytes))) {
      throw refused("An AI task of a replaced Item differs from its copy among the records");
    }

    this.#count("found", "ai_tasks");
    this.#after(key, triple.itemId);
  }

  #kept(triple: Readonly<TaskTriple>): void {
    const pass = this.#passes[this.#state.pass];
    const base = pass?.bases[triple.page - pass.from];

    if (triple.role !== TASK_ROLE.kept || base === undefined) return;

    const bit = base + triple.rank;
    const at = Math.floor(bit / 8);
    const mask = 1 << (bit % 8);

    if (((this.#bits[at] ?? 0) & mask) !== 0) {
      throw refused("An AI task kept for a replaced Item is carried twice");
    }

    this.#bits[at] = (this.#bits[at] ?? 0) | mask;
  }
}

function setBits(byte: number): number {
  return byte === 0 ? 0 : (byte & 1) + setBits(byte >> 1);
}
