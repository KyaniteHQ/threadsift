import { execFile } from "node:child_process";

import { z } from "zod";

import type { Stoppable } from "./stop-deadline.ts";

const RUN_MS = 30_000;

const StatusSchema = z.object({ Self: z.object({ DNSName: z.string().min(1) }) });

export interface ShownLink extends Stoppable {
  readonly link: string;
}

function run(command: string, args: ReadonlyArray<string>): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { encoding: "utf8", timeout: RUN_MS }, (error, stdout, stderr) => {
      if (error === null) resolve(stdout);
      else {
        reject(
          new Error(`${command} ${args.join(" ")} failed: ${stderr.trim()}`, { cause: error }),
        );
      }
    });
  });
}

export async function tailnetHost(): Promise<string> {
  const status = await run("tailscale", ["status", "--json"]);

  return StatusSchema.parse(JSON.parse(status)).Self.DNSName.replace(/\.$/u, "");
}

export async function showPort(port: number): Promise<ShownLink> {
  const link = (await run("show", [String(port)])).trim().split("\n").at(-1) ?? "";
  const url = URL.parse(link);

  if (url?.protocol !== "https:") throw new Error("show printed no https link.");

  return {
    link,
    stop: async () => {
      await run("show", ["--stop", url.port]);
    },
  };
}
