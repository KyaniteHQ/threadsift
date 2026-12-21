import { eslintCompatPlugin } from "@oxlint/plugins";

import { ANTI_SLOP_RULES } from "./rules/from-anti-slop.ts";
import { layerImportsRule } from "./rules/layer-imports.ts";
import { noAwaitBeforeRethrowRule } from "./rules/no-await-before-rethrow.ts";
import { noCommentsRule } from "./rules/no-comments.ts";
import { noItemInsertRule } from "./rules/no-item-insert.ts";
import { noRestrictedImportTypesRule } from "./rules/no-restricted-import-types.ts";
import { noServerValueImportRule } from "./rules/no-server-value-import.ts";
import { stateOwnerRule } from "./rules/state-owner.ts";
import { staticImportSourceRule } from "./rules/static-import-source.ts";

export default eslintCompatPlugin({
  meta: { name: "threadsift" },
  rules: {
    ...ANTI_SLOP_RULES,
    "layer-imports": layerImportsRule,
    "no-await-before-rethrow": noAwaitBeforeRethrowRule,
    "no-comments": noCommentsRule,
    "no-item-insert": noItemInsertRule,
    "no-restricted-import-types": noRestrictedImportTypesRule,
    "no-server-value-import": noServerValueImportRule,
    "state-owner": stateOwnerRule,
    "static-import-source": staticImportSourceRule,
  },
});
