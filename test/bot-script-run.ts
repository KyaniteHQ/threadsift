import { execFile } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

const SCRIPT = join(import.meta.dirname, "..", "bot", "scripts", "threadsift.sh");

const ExitSchema = z.object({ code: z.number() });

export interface Ran {
  readonly word: string;
  readonly reasons: string;
  readonly code: number;
}

export const until = async (reached: () => boolean, what: string, tries = 250): Promise<void> => {
  if (reached()) return;
  if (tries === 0) throw new Error(`${what} did not happen`);
  await delay(20);
  await until(reached, what, tries - 1);
};

const BLOCKED = /^\d+:\s+->\s.*\s[0-9a-f]+:[0-9a-f]+:(\d+)\s/u;

const blockedOn = (file: string): number => {
  const inode = String(statSync(file).ino);

  return readFileSync("/proc/locks", "utf8")
    .split("\n")
    .filter((line) => BLOCKED.exec(line)?.[1] === inode).length;
};

export interface Launched {
  readonly pid: () => number;
  readonly signal: (name: NodeJS.Signals) => void;
  readonly ended: () => boolean;
  readonly ran: Promise<Ran>;
}

export class ScriptFolder {
  readonly credentials = new Set<string>();
  readonly path = mkdtempSync(join(tmpdir(), "threadsift-script-"));

  constructor() {
    copyFileSync(SCRIPT, join(this.path, "threadsift.sh"));
  }

  taskFolder(id: number | string): string {
    return join(this.path, "tasks", String(id));
  }

  fileOf(id: number, name: string): string | null {
    try {
      return readFileSync(join(this.taskFolder(id), name), "utf8");
    } catch {
      return null;
    }
  }

  tmpFile(prefix: string, text: string, extension = "json"): string {
    mkdirSync(join(this.path, "tmp"), { recursive: true });

    const file = join(
      this.path,
      "tmp",
      `${prefix}-${randomBytes(16).toString("hex")}.${extension}`,
    );

    writeFileSync(file, text);

    return file;
  }

  event(body: string): string {
    return this.tmpFile("event", body);
  }

  tree(): ReadonlyArray<string> {
    return readdirSync(this.path, { recursive: true }).map(String).toSorted();
  }

  run(
    args: ReadonlyArray<string>,
    env: Readonly<Record<string, string>>,
    input = "",
  ): Promise<Ran> {
    return this.executed("bash", [join(this.path, "threadsift.sh"), ...args], env, input);
  }

  runWithClosedStdin(
    args: ReadonlyArray<string>,
    env: Readonly<Record<string, string>>,
  ): Promise<Ran> {
    return this.executed(
      "sh",
      ["-c", 'exec "$@" <&-', "closed-stdin", "bash", join(this.path, "threadsift.sh"), ...args],
      env,
      "",
    );
  }

  async heredoc(
    name: string,
    text: string | Uint8Array,
    verb = "write",
  ): Promise<{ readonly delimiter: string; readonly ran: Ran }> {
    const { word: delimiter } = await this.run(["mark"], {});
    const hex = delimiter.slice("TS_".length);

    const command = Buffer.concat([
      Buffer.from(`exec "$1" ${verb} "$2" <<'${delimiter}'\n`),
      Buffer.from(text),
      Buffer.from(`\n${delimiter}\n`),
    ]);

    return { delimiter, ran: await this.script(command, name.replace("<hex>", hex)) };
  }

  async holding(
    lock: string,
    watched: string,
  ): Promise<{ readonly holder: Promise<Ran>; readonly release: () => void }> {
    const held = join(this.path, "held");
    const released = join(this.path, "released");

    rmSync(held, { force: true });
    rmSync(released, { force: true });
    mkdirSync(dirname(lock), { recursive: true });

    const holder = this.executed(
      "flock",
      [
        lock,
        "bash",
        "-c",
        'set -e; : > "$1"; until [ -e "$2" ] || [ "$SECONDS" -ge 30 ]; do sleep 0.05; done; if [ -e "$3" ]; then echo present; else echo absent; fi',
        "holding",
        held,
        released,
        watched,
      ],
      {},
      "",
    );

    await until(() => existsSync(held), `the lock ${lock} was taken`);

    return {
      holder,
      release: () => {
        writeFileSync(released, "");
      },
    };
  }

  blockedOn(lock: string, waiters: number): Promise<void> {
    return until(() => blockedOn(lock) >= waiters, `${String(waiters)} runs waited for ${lock}`);
  }

  launched(args: ReadonlyArray<string>, env: Readonly<Record<string, string>>): Launched {
    return this.spawned("bash", [join(this.path, "threadsift.sh"), ...args], env, "");
  }

  script(command: string | Uint8Array, ...args: ReadonlyArray<string>): Promise<Ran> {
    return this.executed("bash", ["-s", join(this.path, "threadsift.sh"), ...args], {}, command);
  }

  made(prefix: string, text: string | Uint8Array, extension = "json"): Promise<string> {
    return this.madeInParts(prefix, [text], extension);
  }

  async madeInParts(
    prefix: string,
    parts: ReadonlyArray<string | Uint8Array>,
    extension = "json",
  ): Promise<string> {
    const [first = "", ...rest] = parts;
    const { delimiter, ran } = await this.heredoc(`${prefix}-<hex>.${extension}`, first);
    const name = `${prefix}-${delimiter.slice("TS_".length)}.${extension}`;

    if (ran.word !== "ok") {
      throw new Error(`write printed [${ran.word}] code ${String(ran.code)} ${ran.reasons}`);
    }

    await rest.reduce(
      (chain, part) => chain.then(() => this.appended(name, part)),
      Promise.resolve(),
    );

    return join(this.path, "tmp", name);
  }

  private async appended(name: string, part: string | Uint8Array): Promise<void> {
    const { ran } = await this.heredoc(name, part, "append");

    if (ran.word !== "ok") {
      throw new Error(`append printed ${ran.word}`);
    }
  }

  private executed(
    program: string,
    args: ReadonlyArray<string>,
    env: Readonly<Record<string, string>>,
    input: string | Uint8Array,
  ): Promise<Ran> {
    return this.spawned(program, args, env, input).ran;
  }

  private spawned(
    program: string,
    args: ReadonlyArray<string>,
    env: Readonly<Record<string, string>>,
    input: string | Uint8Array,
  ): Launched {
    const options = {
      env: { PATH: process.env["PATH"] ?? "", ...env },
      cwd: this.path,
    };

    const agent = env["THREADSIFT_AGENT_TOKEN"];
    if (agent !== undefined && agent !== "") this.credentials.add(agent);

    let child: ChildProcess | undefined;
    let ended = false;

    const ran = new Promise<Ran>((resolve, reject) => {
      child = execFile(program, [...args], options, (error, stdout, stderr) => {
        ended = true;
        if (
          [...this.credentials].some((token) => stdout.includes(token) || stderr.includes(token))
        ) {
          reject(new Error("a bot credential appeared in script output"));
          return;
        }
        resolve({
          word: stdout.trim(),
          reasons: stderr,
          code: error === null ? 0 : (ExitSchema.safeParse(error).data?.code ?? 1),
        });
      });

      child.stdin?.on("error", () => {});
      child.stdin?.end(input);
    });

    return {
      pid: () => {
        if (child?.pid === undefined) throw new Error("the script has no process id");
        return child.pid;
      },
      signal: (name) => {
        child?.kill(name);
      },
      ended: () => ended,
      ran,
    };
  }

  remove(): void {
    rmSync(this.path, { recursive: true });
  }
}
