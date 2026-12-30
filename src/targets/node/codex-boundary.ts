import { realpath } from "node:fs/promises";

import { findBinary } from "./cli-process.ts";
import type { Installation } from "./codex-process.ts";

const GLOBAL_PACKAGES = "/lib/node_modules/";

const RUNS = "execute,read-file,read-dir";
const ALL = "";

const SYSTEM_RULES = [
  [RUNS, "/usr"],
  ["read-file,read-dir", "/etc/ssl"],
  ["read-file", "/etc/resolv.conf"],
  ["read-file", "/etc/hosts"],
  ["read-file", "/etc/nsswitch.conf"],
  ["read-file,write-file", "/dev/null"],
] as const;

export interface Boundary {
  readonly setpriv: string;
  readonly programs: string;
}

export async function boundaryOf(path: string, codex: string): Promise<Boundary | null> {
  const [setpriv, program] = await Promise.all([findBinary(path, "setpriv"), realpath(codex)]);
  const end = program.indexOf(GLOBAL_PACKAGES);

  return setpriv === null || end <= 0
    ? null
    : { setpriv, programs: program.slice(0, end + GLOBAL_PACKAGES.length) };
}

export function boundedArguments(
  { programs }: Readonly<Boundary>,
  { binary, home }: Readonly<Installation>,
  runFolder: string,
  args: ReadonlyArray<string>,
): Array<string> {
  const rules = [...SYSTEM_RULES, [RUNS, programs], [ALL, runFolder], [ALL, home]] as const;

  return [
    "--no-new-privs",
    "--landlock-access",
    "fs",
    ...rules.flatMap(([access, path]) => ["--landlock-rule", `path-beneath:${access}:${path}`]),
    "--",
    binary,
    ...args,
  ];
}
