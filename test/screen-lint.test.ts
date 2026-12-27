import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";

import { boundedStorageRule } from "../tools/oxlint/threadsift/rules/bounded-storage.ts";
import { listRoleRule } from "../tools/oxlint/threadsift/rules/list-role.ts";
import { wholePixelScrollRule } from "../tools/oxlint/threadsift/rules/whole-pixel-scroll.ts";

RuleTester.describe = (_name, run) => {
  run();
};
RuleTester.it = (name, run) => {
  it(name, run);
};

const tester = new RuleTester({
  languageOptions: { sourceType: "module", parserOptions: { lang: "tsx" } },
});

tester.run("list-role", listRoleRule, {
  valid: [
    '<ol role="list" className="steps"><li /></ol>',
    '<div aria-hidden="true"><ul>{rows}</ul></div>',
    "<List><li /></List>",
  ],
  invalid: [
    { code: '<menu className="tools"><li /></menu>', errors: [{ messageId: "role" }] },
    { code: "<ul {...held}>{rows}</ul>", errors: [{ messageId: "role" }] },
  ],
});

tester.run("whole-pixel-scroll", wholePixelScrollRule, {
  valid: [
    "pane.scrollTop -= Math.floor(top - box.top);",
    "pane.scrollLeft += pane.clientWidth; pane.scrollTop += -1;",
    "pane.scrollTop = kept; total += box.top;",
  ],
  invalid: [
    {
      code: "strip.scrollLeft -= strip.getBoundingClientRect().left - chip.left;",
      errors: [{ messageId: "whole" }],
    },
    { code: "pane.scrollTop += gap;", errors: [{ messageId: "whole" }] },
  ],
});

const saves = (value: string) =>
  `${value}\nexport const save = (all) => localStorage.setItem("seen", JSON.stringify(all));`;

tester.run("bounded-storage", boundedStorageRule, {
  valid: [
    "export const add = (seen, id) => [...seen, id];",
    saves("const next = [...seen, id];\nsave(next.slice(-20));"),
    saves("save({ ...look, theme });"),
    saves("save([...seen, id].slice(-20));"),
  ],
  invalid: [
    { code: saves("save([id, ...seen]);"), errors: [{ messageId: "bound" }] },
    {
      code: saves("const next = found ? seen : { ...seen, [id]: true };\nsave(next);"),
      errors: [{ messageId: "bound" }],
    },
  ],
});
