import { execFile } from "node:child_process";

const SHOW_MS = 30_000;

export interface ShownLink {
  readonly link: string;
  readonly stop: () => Promise<void>;
}

function show(...args: ReadonlyArray<string>): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("show", args, { encoding: "utf8", timeout: SHOW_MS }, (error, stdout, stderr) => {
      if (error === null) resolve(stdout);
      else reject(new Error(`show ${args.join(" ")} failed: ${stderr.trim()}`, { cause: error }));
    });
  });
}

export async function showPort(port: number): Promise<ShownLink> {
  const link = (await show(String(port))).trim().split("\n").at(-1) ?? "";
  const url = URL.parse(link);

  if (url?.protocol !== "https:") throw new Error("show printed no https link.");

  return {
    link,
    stop: async () => {
      await show("--stop", url.port);
    },
  };
}
