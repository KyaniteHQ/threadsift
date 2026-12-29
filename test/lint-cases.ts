import { join } from "node:path";

import type { Rule } from "@oxlint/plugins";
import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { REPOSITORY_ROOT } from "../tools/oxlint/threadsift/shared/bindings.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

export { RuleTester };

export const filename = join(REPOSITORY_ROOT, "src/targets/node/example.ts");

export const tester = new RuleTester({
  languageOptions: { sourceType: "module", parserOptions: { lang: "ts" } },
});

export const tsxTester = new RuleTester({
  languageOptions: { sourceType: "module", parserOptions: { lang: "tsx" } },
});

interface Cases {
  readonly valid: ReadonlyArray<string>;
  readonly invalid: Readonly<Record<string, ReadonlyArray<string>>>;
}

export function checkRule(name: string, rule: Rule, { valid, invalid }: Cases): void {
  tester.run(name, rule, {
    valid: valid.map((code) => ({ code, filename })),
    invalid: Object.entries(invalid).flatMap(([messageId, codes]) =>
      codes.map((code) => ({ code, filename, errors: [{ messageId }] })),
    ),
  });
}
