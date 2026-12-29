import { eslintCompatPlugin } from "@oxlint/plugins";

import { boundEncryptionRule } from "./bound-encryption.ts";
import { listedFileDeletesRule } from "./listed-file-deletes.ts";
import { noItemInsertRule } from "./no-item-insert.ts";
import { stateOwnerRule } from "./state-owner.ts";

export default eslintCompatPlugin({
  meta: { name: "threadsift" },
  rules: {
    "bound-encryption": boundEncryptionRule,
    "listed-file-deletes": listedFileDeletesRule,
    "no-item-insert": noItemInsertRule,
    "state-owner": stateOwnerRule,
  },
});
