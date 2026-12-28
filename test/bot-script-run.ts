import { execFile, spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

const SCRIPT = join(import.meta.dirname, "..", "bot", "scripts", "threadsift.sh");

const ExitSchema = z.object({ code: z.number() });

interface Ran {
  readonly output: string;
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

interface Launched {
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

  async lockedElsewhere(lock: string): Promise<() => void> {
    using cleanup = new DisposableStack();
    const holder = spawn("flock", [lock, "sh", "-c", "echo held; read -r line"]);

    cleanup.defer(() => {
      holder.kill();
    });
    await once(holder.stdout, "data");
    cleanup.move();

    return () => {
      holder.stdin.end();
    };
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

    for (const name of ["THREADSIFT_AGENT_TOKEN", "THREADSIFT_URL"]) {
      const value = env[name];
      if (value !== undefined && value !== "") this.credentials.add(value);
    }

    let child: ChildProcess | undefined;
    let ended = false;

    const ran = new Promise<Ran>((resolve, reject) => {
      child = execFile(program, [...args], options, (error, stdout, stderr) => {
        ended = true;
        if (
          [...this.credentials].some((token) => stdout.includes(token) || stderr.includes(token))
        ) {
          reject(new Error("a value the bot keeps secret appeared in script output"));
          return;
        }
        resolve({
          output: stdout,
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
