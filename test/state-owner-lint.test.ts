import { join } from "node:path";

import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { stateOwnerRule } from "../tools/oxlint/threadsift/rules/state-owner.ts";
import { REPOSITORY_ROOT } from "../tools/oxlint/threadsift/shared/bindings.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

const inX = join(REPOSITORY_ROOT, "src/features/x/core/x-redigest.ts");
const inThread = join(REPOSITORY_ROOT, "src/features/thread/core/thread-removal.ts");

const throughSchema = `import { threads } from "../../../core/kernel/schema.ts";
db.delete(threads);`;
const throughTables = `import { threads } from "../../../core/kernel/thread-tables.ts";
db.delete(threads);`;

new RuleTester({ languageOptions: { sourceType: "module" } }).run("state-owner", stateOwnerRule, {
  valid: [
    { code: throughSchema, filename: inThread },
    { code: throughTables, filename: inThread },
  ],
  invalid: [
    { code: throughSchema, filename: inX, errors: [{ messageId: "owner" }] },
    { code: throughTables, filename: inX, errors: [{ messageId: "owner" }] },
  ],
});
