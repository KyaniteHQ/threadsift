import { eslintCompatPlugin } from "@oxlint/plugins";

import { blockedSaysWhyRule } from "./rules/blocked-says-why.ts";
import { codeInPreRule } from "./rules/code-in-pre.ts";
import { countedTextRule } from "./rules/counted-text.ts";
import { focusAfterAwaitRule } from "./rules/focus-after-await.ts";
import { focusPlaceRule } from "./rules/focus-place.ts";
import { idReferenceRule } from "./rules/id-reference.ts";
import { interfaceTextRule } from "./rules/interface-text.ts";
import { keyHandlerRule } from "./rules/key-handler.ts";
import { layerImportsRule } from "./rules/layer-imports.ts";
import { listMarkupRule } from "./rules/list-markup.ts";
import { liveRegionRule } from "./rules/live-region.ts";
import { nativeRefusalRule } from "./rules/native-refusal.ts";
import { noAwaitBeforeRethrowRule } from "./rules/no-await-before-rethrow.ts";
import { noCommentsRule } from "./rules/no-comments.ts";
import { noGluedTextRule } from "./rules/no-glued-text.ts";
import { noHoverTitleRule } from "./rules/no-hover-title.ts";
import { noItemInsertRule } from "./rules/no-item-insert.ts";
import { noRestrictedImportTypesRule } from "./rules/no-restricted-import-types.ts";
import { noServerValueImportRule } from "./rules/no-server-value-import.ts";
import { noTextComparisonRule } from "./rules/no-text-comparison.ts";
import { stateOwnerRule } from "./rules/state-owner.ts";
import { staticImportSourceRule } from "./rules/static-import-source.ts";

export default eslintCompatPlugin({
  meta: { name: "threadsift" },
  rules: {
    "blocked-says-why": blockedSaysWhyRule,
    "code-in-pre": codeInPreRule,
    "counted-text": countedTextRule,
    "focus-after-await": focusAfterAwaitRule,
    "focus-place": focusPlaceRule,
    "id-reference": idReferenceRule,
    "interface-text": interfaceTextRule,
    "key-handler": keyHandlerRule,
    "layer-imports": layerImportsRule,
    "list-markup": listMarkupRule,
    "live-region": liveRegionRule,
    "native-refusal": nativeRefusalRule,
    "no-await-before-rethrow": noAwaitBeforeRethrowRule,
    "no-comments": noCommentsRule,
    "no-glued-text": noGluedTextRule,
    "no-hover-title": noHoverTitleRule,
    "no-item-insert": noItemInsertRule,
    "no-restricted-import-types": noRestrictedImportTypesRule,
    "no-server-value-import": noServerValueImportRule,
    "no-text-comparison": noTextComparisonRule,
    "state-owner": stateOwnerRule,
    "static-import-source": staticImportSourceRule,
  },
});
