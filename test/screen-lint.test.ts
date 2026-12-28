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
    'const LIST = "m-0 list-disc ps-s5"; <ul className={LIST}>{rows}</ul>;',
    'const NAME = "list"; createElement("ol", { "role": NAME }, rows);',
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
    {
      code: "const role = undefined; <ul role={role}>{rows}</ul>;",
      errors: [{ messageId: "role" }],
    },
    {
      code: 'const NONE = null; createElement("ol", { role: NONE }, rows);',
      errors: [{ messageId: "role" }],
    },
    { code: '<ul className="list-disc list-none">{rows}</ul>;', errors: [{ messageId: "role" }] },
  ],
});

tester.run("whole-pixel-scroll", wholePixelScrollRule, {
  valid: [
    "pane.scrollTop -= Math.floor(top - box.top);",
    "pane.scrollLeft += pane.clientWidth; pane.scrollTop += -1;",
    "pane.scrollTop = kept; total += box.top;",
    "const gap = Math.round(top - box.top); pane.scrollTop += gap;",
    "pane.scrollTop = down ? pane.scrollTop + row.offsetHeight : 0;",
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
    { code: 'pane.scrollBy({ "top": rect.top });', errors: [{ messageId: "whole" }] },
    {
      code: "pane.scrollTop = down ? pane.scrollTop + rect.top : 0;",
      errors: [{ messageId: "whole" }],
    },
    {
      code: "strip.scrollLeft = (far && strip.scrollLeft - chip.left) || 0;",
      errors: [{ messageId: "whole" }],
    },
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
      "const seen = read();\nseen.delete(id);\nseen.set(id, at);\nfor (const old of seen.keys()) if (seen.size > 9) seen.delete(old);\nsave([...seen]);",
    ),
    saves("const show = () => { const lines = []; lines.push(row); return lines; };\nsave(theme);"),
    saves("const next = [...seen, id];\nsave(next.length > 20 ? next.slice(1) : next);"),
    saves("let next = [...seen, id];\nif (next.length > 20) next = next.slice(-20);\nsave(next);"),
    saves("const cap = (all) => all.slice(-9);\nsave(cap([...seen, id]));"),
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
      code: saves("const next = [...seen, id];\nsave(next);\nrender(next.slice(-3));"),
      errors: [{ messageId: "bound" }],
    },
    {
      code: saves("const next = [...seen, id];\nnext.slice(-20);\nsave(next);"),
      errors: [{ messageId: "bound" }],
    },
    {
      code: saves("seen.push(id);\nsave(seen);\nseen.splice(0, seen.length - 20);"),
      errors: [{ messageId: "bound" }],
    },
    {
      code: "const [seen, setSeen] = useState([]);\nconst add = (id) => setSeen((all) => all.concat(id));\nuseEffect(() => { sessionStorage.seen = JSON.stringify(seen); }, [seen]);",
      errors: [{ messageId: "bound" }],
    },
    {
      code: saves("const add = (all, id) => [...all, id];\nsave(add(read(), id));"),
      errors: [{ messageId: "bound" }],
    },
    {
      code: "class Opened { #ids = []; add(id) { this.#ids.push(id); localStorage.setItem(KEY, JSON.stringify(this.#ids)); } }",
      errors: [{ messageId: "bound" }],
    },
    {
      code: saves("const seen = read();\nseen.delete(id);\nseen.set(id, at);\nsave([...seen]);"),
      errors: [{ messageId: "bound" }],
    },
    {
      code: "const next = { ...seen };\nnext[id] = at;\nwriteEntry(SEEN, JSON.stringify(next));",
      errors: [{ messageId: "bound" }],
    },
  ],
});
