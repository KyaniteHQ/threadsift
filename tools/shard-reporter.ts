import { relative } from "node:path";
import type { TestEvent } from "node:test/reporters";
import { inspect } from "node:util";

const TOTAL = /^(?:tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) [\d.]+$/u;

export default async function* report(events: AsyncIterable<TestEvent>) {
  const failures: Array<string> = [];
  const seconds: Record<string, number> = {};
  const proven = new Set<string>();
  let ranATest = false;

  for await (const event of events) {
    if (event.type === "test:fail" && event.data.todo === undefined) {
      const { name, file, line, details } = event.data;
      failures.push(
        `${file ?? ""}:${String(line)} ${name}\n${inspect(details.error.cause ?? details.error)}`,
      );
    }
    if (event.type === "test:diagnostic" && !TOTAL.test(event.data.message)) {
      failures.push(event.data.message);
    }
    if (event.type === "test:pass") {
      const { name, file, details, skip, todo } = event.data;
      const emptyFile = file !== undefined && name === relative(process.cwd(), file);
      ranATest ||= details.type !== "suite" && (skip ?? todo) === undefined && !emptyFile;
    }
    if (
      (event.type === "test:pass" || event.type === "test:fail") &&
      event.data.nesting === 0 &&
      event.data.file !== undefined
    ) {
      const file = relative(process.cwd(), event.data.file);
      seconds[file] = (seconds[file] ?? 0) + event.data.details.duration_ms / 1000;
      if (ranATest) proven.add(file);
      ranATest = false;
    }
    if (event.type === "test:summary" && event.data.file === undefined) {
      yield JSON.stringify({
        ...event.data,
        failures: failures.join("\n"),
        seconds,
        proven: [...proven],
      });
    }
  }
}
