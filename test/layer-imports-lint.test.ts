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
const inData = join(REPOSITORY_ROOT, "web/src/data/session-state.ts");
const inStore = join(REPOSITORY_ROOT, "web/src/store/library.ts");
const inJobs = join(REPOSITORY_ROOT, "src/core/jobs/job-close.ts");
const inWiki = join(REPOSITORY_ROOT, "src/features/wiki/core/pins.ts");
const inExtension = join(REPOSITORY_ROOT, "extension/lib/settings.ts");
const looseInCore = join(REPOSITORY_ROOT, "src/core/other/pins.ts");
const loose = join(REPOSITORY_ROOT, "web/src/LogPage.tsx");

new RuleTester({ languageOptions: { sourceType: "module" } }).run(
  "layer-imports",
  layerImportsRule,
  {
    valid: [
      { code: 'import { ITEM } from "../../src/core/contract/item.ts";', filename: inExtension },
      { code: 'import { Page } from "../frame/PageFrame.tsx";', filename: inLog },
      { code: 'import { LogRow } from "./LogRow.tsx";', filename: inLog },
      { code: 'import { finish } from "./job-finish.ts";', filename: inJobs },
      { code: 'import { drawnRows } from "../store/list-state.ts";', filename: inLog },
      { code: 'import { createCopies } from "./copies.ts";', filename: inStore },
      {
        code: 'import { closeIntakeJobs } from "../../../core/jobs/job-close.ts";',
        filename: inWiki,
      },
    ],
    invalid: [
      {
        code: 'import { calls } from "../../web/src/base/calls.ts";',
        filename: inExtension,
        errors: [{ messageId: "webInExtension" }],
      },
      {
        code: "const load = (name) => import(`../../web/src/base/${name}.ts`);",
        filename: inExtension,
        errors: [{ messageId: "computedWeb" }],
      },
      {
        code: 'import { finish } from "../../../core/jobs/job-finish.ts";',
        filename: inWiki,
        errors: [{ messageId: "door" }],
      },
      {
        code: 'import { STALE } from "../vault-queue/vault-stale.ts";',
        filename: inJobs,
        errors: [{ messageId: "higher" }],
      },
      { code: "const loose = 1;", filename: looseInCore, errors: [{ messageId: "unplaced" }] },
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
        code: 'import { createCopies } from "../store/copies.ts";',
        filename: inLog,
        errors: [{ messageId: "webDoor" }],
      },
      {
        code: 'import { useLibraryStore } from "../store/library-store.ts";',
        filename: inData,
        errors: [{ messageId: "webHigher" }],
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
