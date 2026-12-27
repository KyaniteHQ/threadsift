import { eslintCompatPlugin } from "@oxlint/plugins";

import { canonicalNumberRule } from "./rules/canonical-number.ts";
import { layerImportsRule } from "./rules/layer-imports.ts";
import { listedFileDeletesRule } from "./rules/listed-file-deletes.ts";
import { noAwaitBeforeRethrowRule } from "./rules/no-await-before-rethrow.ts";
import { noCommentsRule } from "./rules/no-comments.ts";
import { noHandCaseFoldRule } from "./rules/no-hand-case-fold.ts";
import { noItemInsertRule } from "./rules/no-item-insert.ts";
import { noRestrictedImportTypesRule } from "./rules/no-restricted-import-types.ts";
import { noServerValueImportRule } from "./rules/no-server-value-import.ts";
import { racedTimerRule } from "./rules/raced-timer.ts";
import { regexLettersRule } from "./rules/regex-letters.ts";
import { stateOwnerRule } from "./rules/state-owner.ts";
import { statedGenerationRule } from "./rules/stated-generation.ts";
import { staticImportSourceRule } from "./rules/static-import-source.ts";
import { typedJsonExtractRule } from "./rules/typed-json-extract.ts";

export default eslintCompatPlugin({
  meta: { name: "threadsift" },
  rules: {
    "canonical-number": canonicalNumberRule,
    "layer-imports": layerImportsRule,
    "listed-file-deletes": listedFileDeletesRule,
    "no-await-before-rethrow": noAwaitBeforeRethrowRule,
    "no-comments": noCommentsRule,
    "no-hand-case-fold": noHandCaseFoldRule,
    "no-item-insert": noItemInsertRule,
    "no-restricted-import-types": noRestrictedImportTypesRule,
    "no-server-value-import": noServerValueImportRule,
    "raced-timer": racedTimerRule,
    "regex-letters": regexLettersRule,
    "state-owner": stateOwnerRule,
    "stated-generation": statedGenerationRule,
    "static-import-source": staticImportSourceRule,
    "typed-json-extract": typedJsonExtractRule,
  },
});
