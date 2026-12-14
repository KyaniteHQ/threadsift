import { createWriteStream } from "node:fs";
import { Duplex } from "node:stream";
import { run } from "node:test";
import { junit, spec } from "node:test/reporters";

import { z } from "zod";

import report from "./shard-reporter.ts";

const [summaryFile, junitFile, ...files] = z
  .tuple([z.string(), z.string()], z.string())
  .parse(process.argv.slice(2));
const events = run({ files, isolation: "none" });
events.on("test:summary", ({ success }) => {
  if (!success) process.exitCode = 1;
});
events.pipe(new spec()).pipe(process.stdout);
events.pipe(Duplex.from(report)).pipe(createWriteStream(summaryFile));
if (junitFile !== "") events.pipe(Duplex.from(junit)).pipe(createWriteStream(junitFile));
