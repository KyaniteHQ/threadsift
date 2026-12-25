import { join } from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { layerImportsRule } from "../tools/oxlint/threadsift/rules/layer-imports.ts";
import { REPOSITORY_ROOT } from "../tools/oxlint/threadsift/shared/bindings.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

const inLog = join(REPOSITORY_ROOT, "web/src/log/LogPage.tsx");
const inBase = join(REPOSITORY_ROOT, "web/src/base/pages.ts");
const loose = join(REPOSITORY_ROOT, "web/src/LogPage.tsx");

new RuleTester({ languageOptions: { sourceType: "module" } }).run(
  "layer-imports",
  layerImportsRule,
  {
    valid: [
      { code: 'import { Page } from "../frame/PageFrame.tsx";', filename: inLog },
      { code: 'import { LogRow } from "./LogRow.tsx";', filename: inLog },
    ],
    invalid: [
      {
        code: 'const load = () => import("../log/LogPage.tsx");',
        filename: inBase,
        errors: [{ messageId: "webHigher" }],
      },
      {
        code: 'import { useRoot } from "../app/use-root.ts";',
        filename: inLog,
        errors: [{ messageId: "webHigher" }],
      },
      {
        code: 'import { Reader } from "../reader/Reader.tsx";',
        filename: inLog,
        errors: [{ messageId: "webSibling" }],
      },
      {
        code: "const load = (name) => import(`../app/${name}.ts`);",
        filename: inLog,
        errors: [{ messageId: "computedWeb" }],
      },
      { code: "const loose = 1;", filename: loose, errors: [{ messageId: "webUnplaced" }] },
    ],
  },
);
