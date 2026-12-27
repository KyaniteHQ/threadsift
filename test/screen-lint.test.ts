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
    "<div aria-hidden><ol>{rows}</ol></div>",
    "<ul role={shownAs}>{rows}</ul>",
  ],
  invalid: [
    { code: '<menu className="tools"><li /></menu>', errors: [{ messageId: "role" }] },
    { code: "<ul {...held}>{rows}</ul>", errors: [{ messageId: "role" }] },
    { code: "<ol role={undefined}>{rows}</ol>", errors: [{ messageId: "role" }] },
    { code: '<div aria-hidden="false"><ul>{rows}</ul></div>', errors: [{ messageId: "role" }] },
    {
      code: 'const Tag = numbered ? "ol" : "ul"; <Tag className="steps">{rows}</Tag>;',
      errors: [{ messageId: "role" }],
    },
    { code: 'createElement("ul", { className: "tags" }, rows);', errors: [{ messageId: "role" }] },
  ],
});

tester.run("whole-pixel-scroll", wholePixelScrollRule, {
  valid: [
    "pane.scrollTop -= Math.floor(top - box.top);",
    "pane.scrollLeft += pane.clientWidth; pane.scrollTop += -1;",
    "pane.scrollTop = kept; total += box.top;",
    "const gap = Math.round(top - box.top); pane.scrollTop += gap;",
    "pane.scrollTo({ top: row.offsetTop - pane.clientHeight, behavior });",
    "pane.scrollBy({ top: down ? pane.clientHeight : -pane.clientHeight });",
  ],
  invalid: [
    {
      code: "strip.scrollLeft -= strip.getBoundingClientRect().left - chip.left;",
      errors: [{ messageId: "whole" }],
    },
    { code: "pane.scrollTop += gap;", errors: [{ messageId: "whole" }] },
    { code: "pane.scrollTop += shape.round(gap);", errors: [{ messageId: "whole" }] },
    { code: "pane.scrollTop = pane.scrollTop + rect.top;", errors: [{ messageId: "whole" }] },
    {
      code: "const gap = row.getBoundingClientRect().left; strip.scrollBy({ left: gap });",
      errors: [{ messageId: "whole" }],
    },
    { code: "pane.scrollTo(0, pane.scrollTop + rect.top);", errors: [{ messageId: "whole" }] },
    { code: "pane.scrollBy(0, pane.clientHeight / 3);", errors: [{ messageId: "whole" }] },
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
    saves("const seen = read();\nseen.push(id);\nseen.splice(0, seen.length - 20);\nsave(seen);"),
    saves(
      "const seen = read();\nseen.delete(id);\nseen.set(id, at);\nfor (const old of seen.keys()) if (seen.size > 9) seen.delete(old);",
    ),
  ],
  invalid: [
    { code: saves("save([id, ...seen]);"), errors: [{ messageId: "bound" }] },
    {
      code: saves("const next = found ? seen : { ...seen, [id]: true };\nsave(next);"),
      errors: [{ messageId: "bound" }],
    },
    { code: saves("save([...seen, id].slice(0));"), errors: [{ messageId: "bound" }] },
    {
      code: saves(
        "const show = () => { const next = rows; return next.slice(-3); };\nconst add = () => { const next = seen.concat(id); save(next); };",
      ),
      errors: [{ messageId: "bound" }],
    },
    { code: saves("seen.push(id);\nsave(seen);"), errors: [{ messageId: "bound" }] },
    {
      code: saves("const seen = read();\nseen.delete(id);\nseen.set(id, at);"),
      errors: [{ messageId: "bound" }],
    },
    {
      code: "const next = { ...seen };\nnext[id] = at;\nwriteEntry(SEEN, JSON.stringify(next));",
      errors: [{ messageId: "bound" }],
    },
  ],
});
