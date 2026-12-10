import { noRuntimeTypeofRule } from "./no-runtime-typeof.ts";
import { noForbiddenTermInSymbolNamesRule } from "./no-shape-in-symbol-names.ts";
import { noUnknownParametersRule } from "./no-unknown-parameters.ts";

export const ANTI_SLOP_RULES = {
  "no-runtime-typeof": noRuntimeTypeofRule,
  "no-shape-in-symbol-names": noForbiddenTermInSymbolNamesRule,
  "no-unknown-parameters": noUnknownParametersRule,
};
