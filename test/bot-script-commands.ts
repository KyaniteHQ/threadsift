import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { ScriptFolder } from "./bot-script-run.ts";

export interface Names {
  readonly hex: string;
  readonly task: number;
}

export const FIRST: Names = { hex: "0123456789abcdef0123456789abcdef", task: 7 };
export const LATER: Names = { hex: "fedcba9876543210fedcba9876543210", task: 9 };

type Example = (folder: ScriptFolder, names: Names, url: string) => ReadonlyArray<string>;

export function openedTask(folder: ScriptFolder, { task }: Names, kind = "digest"): string {
  mkdirSync(folder.taskFolder(task), { recursive: true });
  writeFileSync(join(folder.taskFolder(task), "token"), "tst_example");
  writeFileSync(join(folder.taskFolder(task), "task.json"), JSON.stringify({ kind }));

  return String(task);
}

function kept(folder: ScriptFolder, name: string, text: string): string {
  mkdirSync(join(folder.path, "tmp"), { recursive: true });
  writeFileSync(join(folder.path, "tmp", name), text);

  return name;
}

function startedBookmarks(folder: ScriptFolder, { hex }: Names, url: string): string {
  const run = {
    previous: [],
    revision: null,
    origin: createHash("sha256").update(url).digest("hex"),
    pages: [["1999999999999999001"]],
    mode: "page",
    stopped: false,
  };

  kept(folder, `.bookmarks-${hex}`, JSON.stringify(run));

  return hex;
}

export const EXAMPLES: Readonly<Record<string, Example>> = {
  append: (folder, { hex }) => ["append", kept(folder, `part-${hex}.txt`, "first")],
  "bookmarks-cursor": (_, { hex }) => ["bookmarks-cursor", hex],
  "bookmarks-finish": (folder, names, url) => [
    "bookmarks-finish",
    startedBookmarks(folder, names, url),
  ],
  "bookmarks-send": (folder, names, url) => [
    "bookmarks-send",
    folder.tmpFile("ids", '{"ids":["1999999999999999002"]}'),
    "page",
    startedBookmarks(folder, names, url),
  ],
  check: () => ["check"],
  forget: (_, { hex }) => ["forget", hex],
  mark: () => ["mark"],
  notice: () => ["notice"],
  "same-address": (folder) => [
    "same-address",
    folder.tmpFile("address", "https://first.test", "txt"),
  ],
  save: (folder) => ["save", folder.tmpFile("link", "https://first.test/a", "txt")],
  search: (folder) => ["search", folder.tmpFile("query", "sqlite", "txt")],
  "skill-saved": () => ["skill-saved", "bot-v15"],
  "skill-staged": () => ["skill-staged"],
  "task-answer": (folder, names) => [
    "task-answer",
    openedTask(folder, names),
    folder.tmpFile("answer", "{}"),
  ],
  "task-error": (folder, names) => ["task-error", openedTask(folder, names), "no-answer"],
  "task-intake": (folder, names) => [
    "task-answer",
    openedTask(folder, names, "x_intake"),
    folder.tmpFile("answer", "{}"),
  ],
  "task-open": (folder, { task }) => [
    "task-open",
    folder.event(
      JSON.stringify({ taskId: task + 1, kind: "digest", callbackToken: "tst_example" }),
    ),
  ],
  topics: (_, { hex }) => ["topics", hex],
  update: (folder) => {
    writeFileSync(join(folder.path, "VERSION"), "bot-v15\n");

    return ["update"];
  },
  write: (_, { hex }) => ["write", `whole-${hex}.txt`],
};

const CHOICE = /^(?<before>route_of\(\) \{\n)?(?<indent> *)case "\$(?<of>command|1)" in\n/gmu;

function labelsIn(script: string, ofRoutes: boolean): ReadonlyArray<string> {
  return [...script.matchAll(CHOICE)].flatMap(({ 0: opening, index, groups }) => {
    const { before, indent = "", of } = groups ?? {};

    if (ofRoutes ? before === undefined : of !== "command") return [];

    const [block = ""] = script.slice(index + opening.length).split(`\n${indent}esac`);
    const labels = [...block.matchAll(/^(?<at> *)(?<names>[a-z-]+(?:\|[a-z-]+)*)\)/gmu)].flatMap(
      ({ groups: label }) =>
        label?.["at"] === `${indent}  ` ? (label["names"] ?? "").split("|") : [],
    );

    assert.notDeepEqual(labels, [], `no command found in ${opening}`);

    return labels;
  });
}

const ROUTE =
  /^ +(?<name>[a-z-]+)\) method=(?<method>[A-Z]+); template="(?<template>[^"\n]*)"; credential=(?<credential>agent|task) ;;$/gmu;

export interface Route {
  readonly name: string;
  readonly method: string;
  readonly template: string;
  readonly credential: string;
}

export function routesIn(script: string): ReadonlyArray<Route> {
  const routes = Array.from(script.matchAll(ROUTE), ({ groups }) => ({
    name: groups?.["name"] ?? "",
    method: groups?.["method"] ?? "",
    template: groups?.["template"] ?? "",
    credential: groups?.["credential"] ?? "",
  }));

  assert.deepEqual(
    routes.map(({ name }) => name).toSorted(),
    [...routedIn(script)].toSorted(),
    "write each route of route_of on one line: its method, template and credential",
  );

  return routes;
}

export const taskCommandsIn = (script: string) =>
  routesIn(script).flatMap(({ name, credential }) => (credential === "task" ? [name] : []));

export function filesUnder(folder: ScriptFolder, name: string): ReadonlyArray<string> {
  const path = join(folder.path, name);

  return existsSync(path)
    ? readdirSync(path)
        .toSorted()
        .map((entry) => {
          const file = join(path, entry);

          const { ino, mtimeMs } = statSync(file);

          return `${entry} ${String(ino)} ${String(mtimeMs)} ${readFileSync(file, "utf8")}`;
        })
    : [];
}

export const taskFiles = (folder: ScriptFolder, id: number) =>
  filesUnder(folder, join("tasks", String(id)));

export const routedIn = (script: string) => new Set(labelsIn(script, true));

export function commandsIn(script: string): ReadonlyArray<string> {
  const compared = Array.from(
    script.matchAll(/"\$command" [!=]= (?<name>[a-z-]+)/gu),
    ({ groups }) => {
      const name = groups?.["name"];

      assert.ok(name !== undefined);

      return name;
    },
  );

  return [...new Set([...compared, ...labelsIn(script, false), ...routedIn(script)])].toSorted();
}

export const scriptOf = (folder: ScriptFolder) =>
  readFileSync(join(folder.path, "threadsift.sh"), "utf8");

export function argumentsOf(
  folder: ScriptFolder,
  command: string,
  url: string,
  names = FIRST,
): ReadonlyArray<string> {
  const example = EXAMPLES[command];

  assert.ok(example, `give the command ${command} of threadsift.sh an example in this file`);

  return example(folder, names, url);
}
