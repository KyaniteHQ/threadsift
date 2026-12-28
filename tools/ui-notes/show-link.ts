import { spawn } from "node:child_process";

import { z } from "zod";

import type { Resources } from "../sample-instance/resources.ts";
import type { Stoppable } from "./stop-deadline.ts";

const RUN_MS = 30_000;

const STOP_GRACE_MS = 3000;

const SHOW_LIFETIME_MS = 12 * 60 * 60 * 1000;

const StatusSchema = z.object({ Self: z.object({ DNSName: z.string().min(1) }) });

export interface ShownLink extends Stoppable {
  readonly link: string;
}

function run(command: string, args: ReadonlyArray<string>, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const endGroup = (): void => {
      if (child.exitCode === null && child.signalCode === null && child.pid !== undefined) {
        const group = -child.pid;
        const forced = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) process.kill(group, "SIGKILL");
        }, STOP_GRACE_MS);

        child.once("close", () => {
          clearTimeout(forced);
        });
        process.kill(group, "SIGTERM");
      }
    };

    child.once("error", (error) => {
      signal.removeEventListener("abort", endGroup);
      reject(error);
    });
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });

    if (signal.aborted) endGroup();
    else signal.addEventListener("abort", endGroup, { once: true });

    child.once("close", (code) => {
      signal.removeEventListener("abort", endGroup);

      if (code === 0) resolve(stdout);
      else reject(new Error(`${command} ${args.join(" ")} failed: ${stderr.trim()}`));
    });
  });
}

export async function tailnetHost(): Promise<string> {
  const status = await run("tailscale", ["status", "--json"], AbortSignal.timeout(RUN_MS));

  return StatusSchema.parse(JSON.parse(status)).Self.DNSName.replace(/\.$/u, "");
}

async function stopLink(link: string, port: string, shownAt: number): Promise<void> {
  if (Date.now() - shownAt >= SHOW_LIFETIME_MS) return;

  const listed = await run("show", ["--list"], AbortSignal.timeout(RUN_MS));

  if (listed.split("\n").includes(link)) {
    await run("show", ["--stop", port], AbortSignal.timeout(RUN_MS));
  }
}

export async function showPort(port: number, held: Resources): Promise<ShownLink> {
  const publishing = new AbortController();
  const printed = await held.own(
    run("show", [String(port)], AbortSignal.any([publishing.signal, AbortSignal.timeout(RUN_MS)])),
    "link being published",
    async (pending) => {
      publishing.abort();
      await pending.catch((error: unknown) => {
        console.warn(`The link was not published: ${String(error)}`);
      });
    },
  );
  const link = printed.trim().split("\n").at(-1) ?? "";
  const url = URL.parse(link);

  if (url?.protocol !== "https:") throw new Error("show printed no https link.");

  const shownAt = Date.now();

  return held.own({ link, stop: () => stopLink(link, url.port, shownAt) }, "link", (shown) =>
    shown.stop(),
  );
}
