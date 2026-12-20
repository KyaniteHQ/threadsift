import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { failedStart } from "../tools/upgrade-rehearsal-runtime.ts";

const START_DEADLINE_MS = 30_000;
const LISTENS_AFTER_MS = 20_000;
const PATIENCE_MS = 45_000;
const SELF_EXIT_MS = 90_000;

const RECORDS_ITS_PID = 'writeFileSync(`${process.env["DATA_DIR"]}/pid`, String(process.pid));';

const SILENT_RUNTIME = `import { writeFileSync } from "node:fs";
import { createServer } from "node:net";
${RECORDS_ITS_PID}
setTimeout(() => { process.exit(0); }, ${String(SELF_EXIT_MS)});
setTimeout(() => {
  createServer((socket) => { console.log("accepted a connection"); socket.resume(); })
    .listen(Number(process.env["PORT"]), "127.0.0.1");
}, ${String(LISTENS_AFTER_MS)});
`;

const ANSWERING_RUNTIME = `import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
${RECORDS_ITS_PID}
createServer((_request, response) => {
  response.setHeader("content-type", "application/json");
  response.end('{"state":"signed-out"}');
}).listen(Number(process.env["PORT"]), "127.0.0.1");
`;

const stopped = (dataDir: string): boolean => {
  const pid = Number(readFileSync(join(dataDir, "pid"), "utf8"));

  try {
    process.kill(pid, 0);

    return false;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "ESRCH";
  }
};

describe("the start of the rehearsal's runtime ends at its start deadline and stops the runtime", () => {
  const folders: Array<string> = [];

  const archiveOf = (source: string) => {
    const archive = mkdtempSync(join(tmpdir(), "rehearsal-runtime-"));
    const dataDir = join(archive, "data");

    folders.push(archive);
    mkdirSync(join(archive, "src", "targets", "node"), { recursive: true });
    mkdirSync(dataDir);
    writeFileSync(join(archive, "src", "targets", "node", "index.ts"), source);

    return { archive, dataDir };
  };

  after(() => {
    for (const folder of folders) rmSync(folder, { recursive: true, force: true });
  });

  it("starts a runtime that answers the session and stops it", async () => {
    const { archive, dataDir } = archiveOf(ANSWERING_RUNTIME);

    assert.equal(await failedStart(archive, dataDir), null);
    assert.ok(stopped(dataDir));
  });

  it("gives up at the start deadline on a runtime that accepts a connection late and never answers", async () => {
    const { archive, dataDir } = archiveOf(SILENT_RUNTIME);
    const started = Date.now();
    const outcome = await Promise.race([
      failedStart(archive, dataDir),
      sleep(PATIENCE_MS, "still waiting", { ref: false }),
    ]);
    const elapsed = Date.now() - started;

    assert.match(String(outcome), /^the runtime did not answer in time: .*accepted a connection/su);
    assert.ok(elapsed >= START_DEADLINE_MS - 500, `ended after ${String(elapsed)} ms`);
    assert.ok(stopped(dataDir));
  });
});
