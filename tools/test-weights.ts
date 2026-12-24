import { globSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { z } from "zod";

const WEIGHTS_FILE = new URL("./test-weights.json", import.meta.url);
const COMMENT = /<!--[\s\S]*?-->/gu;
const TAG =
  /<(?<closing>\/?)(?<name>testsuite|testcase|failure)\b(?<attributes>(?:\s+[\w:]+="[^"]*")*)\s*(?<empty>\/?)>/gu;
const Seconds = z.coerce.number().nonnegative();
const TagSchema = z.object({
  closing: z.string(),
  name: z.enum(["testsuite", "testcase", "failure"]),
  attributes: z.string(),
  empty: z.string(),
});

const [folder] = z.tuple([z.string().min(1)]).parse(process.argv.slice(2));
const reports = globSync("**/*.xml", { cwd: folder });
if (reports.length === 0) throw new Error(`No JUnit report under ${folder}`);

const seconds = new Map<string, number>();

function attribute(attributes: string, name: string): string | undefined {
  return new RegExp(` ${name}="(?<value>[^"]*)"`, "u").exec(attributes)?.groups?.["value"];
}

function weigh(report: string, xml: string): void {
  let depth = 0;
  let unplaced: number | undefined;
  for (const { groups } of xml.replaceAll(COMMENT, "").matchAll(TAG)) {
    const { closing, name, attributes, empty } = TagSchema.parse(groups);
    if (name === "failure") {
      throw new Error(`${report} holds a failure, so its timings are not used`);
    }
    if (closing !== "") {
      if (name === "testsuite") depth -= 1;
      continue;
    }
    if (depth === 0) unplaced = Seconds.parse(attribute(attributes, "time"));
    if (name === "testsuite") {
      if (empty === "") depth += 1;
      continue;
    }
    const path = attribute(attributes, "file") ?? "";
    const start = path.lastIndexOf("/test/");
    if (unplaced === undefined || start === -1) continue;
    const file = path.slice(start + 1);
    seconds.set(file, (seconds.get(file) ?? 0) + unplaced);
    unplaced = undefined;
  }
}

const texts = await Promise.all(
  reports.map(async (report) => ({ report, xml: await readFile(join(folder, report), "utf8") })),
);
for (const { report, xml } of texts) weigh(report, xml);
if (seconds.size === 0) throw new Error(`The reports under ${folder} name no test file`);

const weights = [...seconds]
  .toSorted(([left], [right]) => left.localeCompare(right, "en"))
  .map(([file, spent]) => [file, Math.max(1, Math.round(spent * 10)) / 10]);
await writeFile(WEIGHTS_FILE, `${JSON.stringify(Object.fromEntries(weights), null, 2)}\n`);
process.stdout.write(
  `weighed ${String(seconds.size)} test files from ${String(reports.length)} reports\n`,
);
