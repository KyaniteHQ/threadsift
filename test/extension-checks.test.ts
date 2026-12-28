import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  copyFileSync,
  cpSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { text } from "node:stream/consumers";

import { describe, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");

type Files = Readonly<Record<string, string>>;

const PAGE = "extension/entrypoints/options/main.ts";
const LIB = "extension/lib/pins.ts";
const WORKER = "extension/entrypoints/background.ts";
const TAB = "extension/entrypoints/title.ts";

const LIBRARY = `export async function readPins() { return browser.permissions.contains({ origins: [] }); }
export async function settlePins() {
  try { await browser.storage.local.set(change); } catch (cause) { logFailure("pins", cause); }
}`;

function listing(reason = "```text\nKeeps the address.\n```\n"): string {
  return `# Store texts

## Chrome Web Store, Privacy practices

#### \`storage\`

${reason}
## Firefox Add-ons

#### \`storage\`

\`\`\`text
storage: Keeps the address.
\`\`\`
`;
}

const EXTENSION: Files = {
  [LIB]: LIBRARY,
  [PAGE]: `import { readPins } from "../../lib/pins.ts";
async function follow() { try { show(await readPins()); } catch (cause) { logFailure("read", cause); } }
browser.permissions.onAdded.addListener(() => void follow());
browser.permissions.onRemoved.addListener(() => void follow());
function open() { void follow(); }
open();`,
  [WORKER]: `function show(cause) { console.error(cause); }
void Promise.resolve().then(() => browser.tabs.create({})).catch((cause) => show(cause));
void browser.tabs.create({}).then(() => {}, (cause) => { show(cause); });`,
  [TAB]: `import { watched } from "../lib/title.ts";
export default defineContentScript({ main() { new MutationObserver(watched).observe(document, { childList: true }); } });`,
  "extension/lib/title.ts": "export function watched() { document.title = TEXT.title; }",
  "extension/lib/text.ts": 'export const TEXT = { title: "Pins of the page" };',
  "extension/wxt.config.ts": `export default { manifest: () => ({ permissions: ["storage"] }) };`,
  "extension/store-listing.md": listing(),
  "extension/entrypoints/options/index.html":
    '<main id="root"></main><script type="module" src="./main.ts"></script>',
};

const FETCHED = `fetched() {
  status="$(curl --silent --max-time 7 \\
    --output "$2" "$RAW/$1")" || return 1
}`;

const SYNC = "bot/scripts/sync.sh";

const BOT: Files = {
  [SYNC]: `${FETCHED}
stage="$(mktemp -d)"
curl -sf -o "$stage/skill.md" "$url"
fetched "$tag/$(path_of "$name")" "$stage/$name" || exit 1`,
  "bot/skill.md": "Run `curl -sf https://pins.test/ids | sort` and read the list.",
};

interface Outcome {
  readonly code: number | null;
  readonly said: string;
}

const CLEAN: Outcome = { code: 0, said: "" };

async function outcomeOf(tool: string, files: Files): Promise<Outcome> {
  const folder = mkdtempSync(join(tmpdir(), "threadsift-checks-"));

  try {
    mkdirSync(join(folder, "tools"));
    symlinkSync(join(ROOT, "node_modules"), join(folder, "node_modules"));

    for (const path of globSync("tools/*.ts", { cwd: ROOT })) {
      copyFileSync(join(ROOT, path), join(folder, path));
    }

    for (const path of ["src/core/kernel", "src/core/contract"]) {
      cpSync(join(ROOT, path), join(folder, path), { recursive: true });
    }

    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), content);
    }

    const child = spawn(process.execPath, [join(folder, "tools", tool)], {
      stdio: ["ignore", "ignore", "pipe"],
    });

    const closed = once(child, "close");
    const said = await text(child.stderr);
    await closed;

    return { code: child.exitCode, said };
  } finally {
    rmSync(folder, { recursive: true });
  }
}

async function finds(
  tool: string,
  files: Files,
  mistakes: Files,
  found: ReadonlyArray<RegExp>,
): Promise<void> {
  const [clean, { code, said }] = await Promise.all([
    outcomeOf(tool, files),
    outcomeOf(tool, { ...files, ...mistakes }),
  ]);

  assert.deepEqual(clean, CLEAN);
  for (const each of found) assert.match(said, each);
  assert.equal(code, 1);
}

describe("the static checks of the Extension and the bot find each mistake they name and accept the right shape beside it", () => {
  it("finds a started promise whose rejection nobody sees, through another module", () =>
    finds(
      "unhandled-rejections.ts",
      EXTENSION,
      {
        [WORKER]: `import { readPins } from "../lib/pins.ts";
void readPins();
void Promise.resolve().then(() => browser.tabs.create({}));
void Promise.reject(new Error("no pin"));
void browser.tabs.create({}).catch(() => browser.tabs.create({}));
void browser.tabs.create({}).then(show, (cause) => { throw cause; });`,
      },
      [2, 3, 4, 5, 6].map((line) => new RegExp(String.raw`background\.ts:${String(line)}: `, "u")),
    ));

  it("finds a page that writes itself and a page that goes stale, from the script its HTML names", () =>
    finds(
      "extension-state.ts",
      EXTENSION,
      {
        "extension/entrypoints/options/index.html":
          '<script type="module" src="./start.ts"></script>',
        "extension/entrypoints/options/start.ts": `import { readPins, settlePins } from "../../lib/pins.ts";
save.addEventListener("click", () => void settlePins());
show(await readPins());`,
        "extension/entrypoints/options/pins-section.ts":
          'const { pins } = await browser.storage.local.get("pins");\nshow(pins);',
        [PAGE]: "browser.permissions.onAdded.addListener(() => void readPins());",
      },
      [
        /pins\.ts:3: .*storage\.local\.set[^\n]*\n {2}extension\/entrypoints\/options\/start\.ts writes this itself/u,
        /start\.ts:3: [^\n]*\n[^\n]* on browser\.permissions\.onRemoved\./u,
        /pins-section\.ts:1: [^\n]*\n[^\n]* on browser\.storage\.onChanged\./u,
      ],
    ));

  it("finds an object of functions that code in a tab hands to the page, through another module", () =>
    finds(
      "extension-tab-code.ts",
      EXTENSION,
      {
        "extension/lib/title.ts":
          "const sink = { write(part) { show(part); } };\nexport function watched() { void body.pipeTo(new WritableStream(sink)); }",
        [LIB]: `${LIBRARY}
function seen() { button.addEventListener("click", { handleEvent() { mark(); } }); }
void browser.scripting.executeScript({ target, func: seen }).catch(fail);`,
      },
      [/lib\/title\.ts:2: this runs in a tab/u, /pins\.ts:5: this runs in a tab/u],
    ));

  it("finds a stylesheet that shows what a page hid", async () => {
    const shared = "design/system/components.css";
    const pages = "extension/entrypoints/pages.css";

    const look = "extension/lib/page-look.ts";
    const sheets = {
      "design/system/system.css": '@import "./components.css" layer(components);',
      "index.html": '<script type="module" src="/web/src/main.tsx"></script>',
      "extension/entrypoints/options/index.html": '<script type="module" src="./main.ts"></script>',
      "extension/entrypoints/options/main.ts": 'import { draw } from "../../lib/page-look.ts";',
      [look]: `import "../../design/system/system.css";
import "../entrypoints/pages.css";
export function draw() {}`,
      "web/src/main.tsx": 'import "./app.css";',
      [shared]: "[hidden] { display: none !important; }\n.btn { display: inline-flex; }",
      "web/src/app.css":
        '@import "../../design/system/system.css";\n@media (width < 40rem) { .columns { display: grid; } }',
      [pages]:
        ".form { display: grid; }\n.hint:not(.done, [hidden]):hover { display: block !important; }",
    };

    await Promise.all([
      finds(
        "check-hidden.ts",
        sheets,
        {
          [shared]: "@media print { [hidden] { display: none !important; } }",
          "web/src/app.css": "[hidden] { display: none !important; }",
        },
        [/pages\.css: "\.form" sets display, so it shows/u],
      ),
      finds("check-hidden.ts", sheets, { [pages]: "#form { display: flex !important; }" }, [
        /pages\.css: "#form" sets an important display/u,
      ]),
      finds(
        "check-hidden.ts",
        sheets,
        {
          [pages]:
            ".form:not([hidden]) > main, .row:is(:not([hidden]), .x) { display: flex !important; }",
        },
        [/"\.form:not\(\[hidden\]\) > main" sets/u, /"\.row\.x" sets/u],
      ),
      finds(
        "check-hidden.ts",
        sheets,
        { [look]: 'import "../entrypoints/pages.css"; export function draw() {}' },
        [/pages\.css: "\.form" sets display, so it shows/u],
      ),
      finds("check-hidden.ts", sheets, { "index.html": "<main></main>" }, [
        /index\.html starts no module/u,
      ]),
    ]);
  });

  it("finds a request in a tab that nothing outside can call off, however it is written", () =>
    finds(
      "extension-tab-code.ts",
      {
        ...EXTENSION,
        [TAB]: `import { watched } from "../lib/title.ts";
export default defineContentScript({ main(ctx) {
  new MutationObserver(watched).observe(document, { childList: true });
  void fetch("/pins", { signal: AbortSignal.any([AbortSignal.timeout(5000), ctx.signal]) });
  const cancelled = new AbortController();
  window.addEventListener("pins-cancel", cancelled.abort.bind(cancelled), { signal: cancelled.signal });
  const both = [AbortSignal.timeout(5000), cancelled.signal];
  void fetch("/pins", { signal: AbortSignal.any(both) });
  void fetch("/pins", { signal: AbortSignal.timeout(5000), ...{ signal: cancelled.signal } });
} });`,
      },
      {
        [LIB]: `${LIBRARY}
async function read(address, deadline) {
  const signal = AbortSignal.timeout(deadline);
  const options = { signal };
  const get = window.fetch.bind(window);
  await fetch(address);
  await fetch(address, { signal: AbortSignal.any([AbortSignal.timeout(deadline)]) });
  await get(address, { ...options });
  await fetch(new Request(address, options));
  new XMLHttpRequest().open("GET", address);
}
async function replaced(address, deadline) {
  const cancelled = new AbortController();
  const joined = { signal: cancelled.signal };
  window.addEventListener("pins-cancel", () => cancelled.abort());
  await fetch(address, { ...joined, signal: AbortSignal.timeout(deadline) });
  await fetch(new Request(address, joined), { signal: null });
  const unheard = new AbortController();
  try {
    await fetch(address, { signal: AbortSignal.any([AbortSignal.timeout(deadline), unheard.signal]) });
  } finally { unheard.abort(); }
}
void browser.scripting.executeScript({ target, func: read }).catch(fail);
void browser.scripting.executeScript({ target, func: replaced }).catch(fail);`,
      },
      [9, 10, 11, 12, 13, 19, 20, 23].map(
        (line) =>
          new RegExp(String.raw`pins\.ts:${String(line)}: this runs in a tab and starts`, "u"),
      ),
    ));

  it("stops when the pages or the content scripts it reads have moved", async () => {
    const moved = await Promise.all([
      outcomeOf("extension-state.ts", {
        ...EXTENSION,
        "extension/entrypoints/options/index.html": "<main></main>",
      }),
      outcomeOf("extension-tab-code.ts", { ...EXTENSION, [TAB]: "export default 1;" }),
    ]);

    assert.match(moved[0].said, /options\/index\.html starts no module/u);
    assert.match(moved[1].said, /no content script of the Extension was found/u);
    assert.deepEqual(
      moved.map(({ code }) => code),
      [1, 1],
    );
  });

  it("finds copied product text, a permission without its reason and a Firefox that installs without consent", () =>
    finds(
      "check-extension.ts",
      EXTENSION,
      {
        "extension/entrypoints/popup/index.html":
          '<meta name="description" content="Keeps pins" /><h1>Pins</h1><button aria-label="Pin it"></button>',
        [LIB]: 'say(status, "Pins of the page");',
        "extension/wxt.config.ts": `export default { manifest: () => ({
  permissions: ["storage", "alarms", "tabs"],
  description: "Keeps your pins",
  browser_specific_settings: { gecko: { strict_min_version: "139.0" }, gecko_android: { strict_min_version: "142.0" } },
}) };`,
        "extension/store-listing.md": listing(`\`\`\`text
\`\`\`

#### Optional host permissions

\`\`\`text
Reads the pins.
\`\`\`

#### Required host permission \`https://pins.example/*\`

\`\`\`text
Reads the pins.
\`\`\`

#### \`alarms\`

\`\`\`text
  \t
\`\`\`

#### \`tabs\`

\`\`\`text
Finds the pins.
`),
      },
      [
        /holds the text "Pins"/u,
        /holds the text "Pin it"/u,
        /holds the text "Keeps pins"/u,
        /pins\.ts:1: this holds the text "Pins of the page"/u,
        /wxt\.config\.ts:3: this holds the text "Keeps your pins"/u,
        /: gecko of the Firefox manifest accepts versions before 140/u,
        /heading #### `storage`[\s\S]* #### `alarms`[\s\S]* #### `tabs`[\s\S]*reason for Optional host permissions, which[\s\S]*reason for Required host permission `https:/u,
      ],
    ));

  it("finds a marker that silences the bot and that nothing removes", () =>
    finds(
      "check-bot-shell.ts",
      {
        ...BOT,
        "bot/scripts/marks.sh": `: > "$HERE/state/told-$kind-$tag"
[[ -e "$HERE/state/told-$kind-$tag" ]] || say
rm -f -- "$HERE"/state/told-*
told() {
  local kind="$1" tag="$2"
  [[ -e "$HERE/state/heard-$kind-$tag" ]] || say
}
told refused "$tag"
told older "$tag"
rm -f -- "$HERE"/state/heard-refused-* "$HERE"/state/heard-older-*
seen="$HERE/state/seen"
[[ -f "$seen" ]] || say
rm -f -- "$seen"`,
        "bot/marks.md":
          "If `~/threadsift/state/alerted-x` is missing, create it and wake the owner once. When it works, run `rm -f ~/threadsift/state/alerted-x` so a later loss alerts again.",
      },
      {
        "bot/scripts/marks.sh": `flag="$HERE/state/quiet"
[[ -f "$flag" ]] && exit 0
noted() { [[ -e "$1" ]]; }
noted "$HERE/state/helped" || say
kept "$HERE/state/moved" yes
if test -s "$HERE/state/moved"; then mv -- "$HERE/tmp/one" "$HERE/state/moved"; fi
warned() {
  local kind="$1" tag="$2"
  [[ -e "$HERE/state/warned-$kind-$tag" ]] || say
}
warned refused "$tag"
warned older "$tag"
rm -f -- "$HERE"/state/warned-older-*
for side in left right; do
  [[ -e "$HERE/state/seen-$side-$tag" ]] || say
done
rm -f -- "$HERE"/state/seen-left-*`,
        "bot/marks.md": "When `state/alerted-$kind` exists, stay quiet.",
      },
      [
        /marks\.sh:2: state\/quiet decides/u,
        /marks\.sh:4: state\/helped decides/u,
        /marks\.sh:6: state\/moved decides/u,
        /marks\.md:1: state\/alerted-\* decides/u,
        /marks\.sh:9: state\/warned-refused-\* decides/u,
        /marks\.sh:15: state\/seen-right-\* decides/u,
      ],
    ));

  it("finds a download that lands, unpacks or runs before its check", () =>
    finds(
      "check-bot-shell.ts",
      BOT,
      {
        [SYNC]: `${FETCHED}
stage="$(mktemp -d)"
fetched "$tag/one.md" "$stage/one.md"
fetched "$tag/$(path_of "$name")" "$HERE/$name"`,
        "bot/scripts/one.sh": 'curl -sf "$url" | tar -xz -C "$HERE"',
        "bot/scripts/two.sh": 'curl -sf -o "$1" "$url"',
        "bot/skill.md": "Run `curl -sf -o ~/threadsift/skill.md https://pins.test/skill` first.",
      },
      [
        /sync\.sh:2: curl writes \$2/u,
        /one\.sh:1: this unpacks or runs a download/u,
        /two\.sh:1: curl writes \$1/u,
        /skill\.md:1: curl writes ~\/threadsift\/skill\.md/u,
      ],
    ));
});
