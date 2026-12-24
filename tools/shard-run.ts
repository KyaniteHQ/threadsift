import { createWriteStream } from "node:fs";
import { Duplex } from "node:stream";
import { run } from "node:test";
import { junit } from "node:test/reporters";

import { z } from "zod";

import report from "./shard-reporter.ts";

const TEST_LIMIT_MS = 120_000;
const QUIET_LIMIT_MS = TEST_LIMIT_MS + 5000;

const [summaryFile, junitFile, ...files] = z
  .tuple([z.string(), z.string()], z.string())
  .parse(process.argv.slice(2));
const events = run({ files, isolation: "none", timeout: TEST_LIMIT_MS });
let quiet: NodeJS.Timeout | undefined;
const sawATest = () => {
  clearTimeout(quiet);
  quiet = setTimeout(() => {
    process.stderr.write("A test left the shard running after its last test ended.\n");
    process.exit(1);
  }, QUIET_LIMIT_MS).unref();
};
events.on("test:dequeue", sawATest);
events.on("test:complete", ({ name, file, line, details }) => {
  sawATest();
  const { error } = details;

  if (error !== undefined && "failureType" in error && error.failureType === "testTimeoutFailure") {
    process.stderr.write(
      `${file ?? ""}:${String(line)} ${name}: did not end within ${String(TEST_LIMIT_MS / 1000)} s\n`,
    );
  }
});
events.on("test:summary", ({ success }) => {
  if (!success) process.exitCode = 1;
});
events.pipe(Duplex.from(report)).pipe(createWriteStream(summaryFile));
if (junitFile !== "") events.pipe(Duplex.from(junit)).pipe(createWriteStream(junitFile));
