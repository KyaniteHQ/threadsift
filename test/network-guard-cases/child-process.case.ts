import { execFile } from "node:child_process";

import { expect, it } from "vitest";

import { listening } from "../loopback-server.ts";

const READ =
  "fetch(process.argv[1]).then((answer) => answer.text()).then((text) => process.stdout.write(text))";

const PROGRAMS = [
  { program: "curl", args: ["--silent", "--show-error", "--max-time", "5"] },
  { program: process.execPath, args: ["--eval", READ] },
];

function said(program: string, args: ReadonlyArray<string>): Promise<string> {
  return new Promise((resolve) => {
    execFile(program, args, (_error, stdout, stderr) => {
      resolve(stdout + stderr);
    });
  });
}

it("lets a child process reach a server of this machine only", async () => {
  const server = await listening(() => new Response("here"));

  try {
    for (const { program, args } of PROGRAMS) {
      expect(await said(program, [...args, server.url])).toBe("here");
      expect(await said(program, [...args, "http://198.51.100.7/"])).toMatch(
        /a-test-asked-another-machine|ECONNREFUSED/u,
      );
    }
  } finally {
    await server.stop();
  }
});
