import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const UNICODE_VERSION = "18.0.0";
const DOWNLOAD_MS = 60_000;
const SOURCE_URL = `https://www.unicode.org/Public/${UNICODE_VERSION}/ucd/CaseFolding.txt`;
const SOURCE_SHA256 = "a004797658a457bec4dc11683e39f69249ea3b595b752dbea6721c4c9f587b0d";
const COPYRIGHT_YEAR = 2026;

const output = resolve(import.meta.dirname, "../../src/core/contract/case-folding-table.ts");

interface Mapping {
  readonly from: number;
  readonly to: ReadonlyArray<number>;
}

type Run = readonly [first: number, last: number, step: number, delta: number];

function hexList(field: string): Array<number> {
  return field.split(" ").map((hex) => Number.parseInt(hex, 16));
}

interface Mappings {
  readonly common: ReadonlyArray<Mapping>;
  readonly full: ReadonlyArray<Mapping>;
}

function mappingsOf(text: string): Mappings {
  const common: Array<Mapping> = [];
  const full: Array<Mapping> = [];

  for (const line of text.split("\n")) {
    const [from = "", status = "", to = ""] = line.split("#")[0]?.split(";") ?? [];
    const mapping = { from: Number.parseInt(from.trim(), 16), to: hexList(to.trim()) };

    if (status.trim() === "C") common.push(mapping);

    if (status.trim() === "F") full.push(mapping);
  }

  return { common, full };
}

function singleDelta({ from, to }: Readonly<Mapping>): number {
  const [target] = to;

  if (to.length !== 1 || target === undefined) {
    throw new Error(`U+${from.toString(16)} has a common folding of ${to.length} code points`);
  }

  return target - from;
}

interface Growing {
  readonly first: number;
  last: number;
  step: number;
  readonly delta: number;
}

function continues(run: Readonly<Growing>, from: number, delta: number): boolean {
  const gap = from - run.last;

  return run.delta === delta && gap > 0 && gap <= 2 && (run.first === run.last || gap === run.step);
}

function runsOf(common: ReadonlyArray<Mapping>): Array<Run> {
  const runs: Array<Growing> = [];

  for (const mapping of common) {
    const delta = singleDelta(mapping);
    const run = runs.at(-1);

    if (run !== undefined && continues(run, mapping.from, delta)) {
      run.step = mapping.from - run.last;
      run.last = mapping.from;
    } else {
      runs.push({ first: mapping.from, last: mapping.from, step: 1, delta });
    }
  }

  return runs.map(({ first, last, step, delta }) => [first, last, step, delta]);
}

const grouped = (value: number): string =>
  Math.abs(value) < 10_000 ? String(value) : String(value).replaceAll(/\B(?=(?:\d{3})+$)/gu, "_");

function rows(lines: ReadonlyArray<string>): string {
  return lines.map((line) => `  [${line}],\n`).join("");
}

function moduleText(runs: ReadonlyArray<Run>, full: ReadonlyArray<Mapping>): string {
  const runRows = rows(runs.map((run) => run.map((value) => grouped(value)).join(", ")));
  const expansionRows = rows(
    full.map(
      ({ from, to }) => `${grouped(from)}, [${to.map((value) => grouped(value)).join(", ")}]`,
    ),
  );

  return `/*
 * SPDX-License-Identifier: Unicode-3.0
 * Copyright © ${COPYRIGHT_YEAR} Unicode®, Inc.
 */
export const CASE_FOLDING_RUNS: ReadonlyArray<readonly [number, number, number, number]> = [
${runRows}];

export const CASE_FOLDING_EXPANSIONS: ReadonlyArray<readonly [number, ReadonlyArray<number>]> = [
${expansionRows}];
`;
}

const response = await fetch(SOURCE_URL, { signal: AbortSignal.timeout(DOWNLOAD_MS) });

if (!response.ok) {
  throw new Error(`${SOURCE_URL} answered ${response.status}`);
}

const text = await response.text();
const digest = createHash("sha256").update(text).digest("hex");

if (digest !== SOURCE_SHA256) {
  throw new Error(`${SOURCE_URL} has SHA-256 ${digest}, not the pinned ${SOURCE_SHA256}`);
}

const { common, full } = mappingsOf(text);

writeFileSync(output, moduleText(runsOf(common), full));
