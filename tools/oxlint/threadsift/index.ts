import { eslintCompatPlugin } from "@oxlint/plugins";

import { layerImportsRule } from "./rules/layer-imports.ts";
import { noAwaitBeforeRethrowRule } from "./rules/no-await-before-rethrow.ts";
import { noCommentsRule } from "./rules/no-comments.ts";
import { noItemInsertRule } from "./rules/no-item-insert.ts";
import { noRestrictedImportTypesRule } from "./rules/no-restricted-import-types.ts";
import { noRuntimeTypeofRule } from "./rules/no-runtime-typeof.ts";
import { noServerValueImportRule } from "./rules/no-server-value-import.ts";
import { noForbiddenTermInSymbolNamesRule } from "./rules/no-shape-in-symbol-names.ts";
import { noUnknownParametersRule } from "./rules/no-unknown-parameters.ts";
import { staticImportSourceRule } from "./rules/static-import-source.ts";

export default eslintCompatPlugin({
  meta: { name: "threadsift" },
  rules: {
    "layer-imports": layerImportsRule,
    "no-await-before-rethrow": noAwaitBeforeRethrowRule,
    "no-comments": noCommentsRule,
    "no-item-insert": noItemInsertRule,
    "no-restricted-import-types": noRestrictedImportTypesRule,
    "no-runtime-typeof": noRuntimeTypeofRule,
    "no-server-value-import": noServerValueImportRule,
    "no-shape-in-symbol-names": noForbiddenTermInSymbolNamesRule,
    "static-import-source": staticImportSourceRule,
    "no-unknown-parameters": noUnknownParametersRule,
  },
});
