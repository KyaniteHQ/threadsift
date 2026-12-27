import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
  [WORKER]: `import { settlePins } from "../lib/pins.ts";
export default defineBackground({
  main() {
    void settlePins();
    browser.permissions.onRemoved.addListener(() => void settlePins());
  },
});
function show(cause) { console.error(cause); }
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
  "extension/entrypoints/pages.css": ".row { display: grid; }",
};

const FETCHED = `fetched() {
  status="$(curl --silent --max-time 7 \\
    --output "$2" "$RAW/$1")" || return 1
}`;

const BOT: Files = {
  "bot/scripts/sync.sh": `part_of "$1"
printf x > "$made"
${FETCHED}
stage="$(mktemp -d)"
curl -sf -o "$stage/skill.md" "$url"
fetched "$tag/$(path_of "$name")" "$stage/$name" || exit 1`,
  "bot/skill.md":
    "If `~/threadsift/state/told-full` is missing, create it and alert. After an ok, run `rm -f ~/threadsift/state/told-full`.",
};

interface Outcome {
  readonly code: number | null;
  readonly said: string;
}

const CLEAN: Outcome = { code: 0, said: "" };

async function outcomeOf(tool: string, files: Files): Promise<Outcome> {
  const folder = mkdtempSync(join(tmpdir(), "threadsift-checks-"));

  try {
    cpSync(join(ROOT, "tools"), join(folder, "tools"), { recursive: true });
    symlinkSync(join(ROOT, "node_modules"), join(folder, "node_modules"));

    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), content);
    }

    execFileSync("git", ["init", "--quiet"], { cwd: folder });
    execFileSync("git", ["add", ...Object.keys(files)], { cwd: folder });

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
  changes: ReadonlyArray<Readonly<{ change: Files; found: RegExp }>>,
): Promise<void> {
  assert.deepEqual(await outcomeOf(tool, files), CLEAN);

  await Promise.all(
    changes.map(async ({ change, found }) => {
      const { code, said } = await outcomeOf(tool, { ...files, ...change });

      assert.match(said, found);
      assert.equal(code, 1);
    }),
  );
}

describe("the static checks of the Extension and the bot find each mistake they name and accept the right shape beside it", () => {
  it("finds a started promise whose rejection nobody sees, through another module", () =>
    finds("unhandled-rejections.ts", EXTENSION, [
      {
        change: {
          [WORKER]: `import { readPins } from "../lib/pins.ts";
void readPins();
void Promise.resolve().then(() => browser.tabs.create({}));
void Promise.reject(new Error("no pin"));
void browser.tabs.create({}).catch(() => browser.tabs.create({}));
void browser.tabs.create({}).then(show, (cause) => { throw cause; });`,
        },
        found: /:2: void readPins\(\);[\s\S]*ts:3: [\s\S]*ts:4: [\s\S]*ts:5: [\s\S]*ts:6: /u,
      },
    ]));

  it("finds a page that writes itself, a page that goes stale and a repair that the start skips", () =>
    finds("extension-state.ts", EXTENSION, [
      {
        change: {
          [PAGE]: `import { settlePins } from "../../lib/pins.ts";
save.addEventListener("click", () => void settlePins());`,
        },
        found:
          /pins\.ts:3: .*storage\.local\.set[^\n]*\n {2}extension\/entrypoints\/options\/main\.ts writes this itself/u,
      },
      {
        change: {
          [PAGE]: `import { readPins } from "../../lib/pins.ts";
browser.permissions.onAdded.addListener(() => void readPins());
show(await readPins());`,
        },
        found: /main\.ts:3: [^\n]*\n[^\n]* on browser\.permissions\.onRemoved\./u,
      },
      {
        change: {
          "extension/entrypoints/options/pins-section.ts":
            'const { pins } = await browser.storage.local.get("pins");\nshow(pins);',
        },
        found: /pins-section\.ts:1: [^\n]*\n[^\n]* on browser\.storage\.onChanged\./u,
      },
      {
        change: {
          [WORKER]: `import { settlePins } from "../lib/pins.ts";
export default defineBackground({
  main() {
    browser.permissions.onRemoved.addListener(() => void settlePins());
  },
});`,
        },
        found: /onRemoved starts a repair/u,
      },
      {
        change: {
          "extension/entrypoints/options/index.html":
            '<script type="module" src="./start.ts"></script>',
          "extension/entrypoints/options/start.ts": `import { settlePins } from "../../lib/pins.ts";
void settlePins();`,
          "extension/entrypoints/popup/index.html":
            '<script type="module" src="./main.ts"></script>',
          "extension/entrypoints/popup/main.ts": "",
        },
        found: /options\/start\.ts writes this itself/u,
      },
      {
        change: { "extension/entrypoints/options/index.html": "<main></main>" },
        found: /options\/index\.html starts no module/u,
      },
    ]));

  it("finds an object of functions that code in a tab hands to the page, through another module", () =>
    finds("extension-tab-code.ts", EXTENSION, [
      {
        change: {
          "extension/lib/title.ts":
            "const sink = { write(part) { show(part); } };\nexport function watched() { void body.pipeTo(new WritableStream(sink)); }",
        },
        found: /lib\/title\.ts:2: this runs in a tab/u,
      },
      {
        change: {
          [LIB]: `${LIBRARY}
function seen() { button.addEventListener("click", { handleEvent() { mark(); } }); }
void browser.scripting.executeScript({ target, func: seen }).catch(fail);`,
        },
        found: /pins\.ts:5: this runs in a tab/u,
      },
      {
        change: { [TAB]: "export default 1;" },
        found: /no content script of the Extension was found/u,
      },
    ]));

  it("finds copied page text, a class that shows a hidden part, a permission without its reason and a Firefox that installs without consent", () =>
    finds("check-extension.ts", EXTENSION, [
      {
        change: { "extension/entrypoints/popup/index.html": "<h1>Pins</h1>" },
        found: /holds the text "Pins"/u,
      },
      {
        change: {
          "extension/entrypoints/popup/index.html":
            '<meta name="description" content="Keeps pins" /><button aria-label="Pin it"></button>',
        },
        found: /holds the text "Pin it"[\s\S]*holds the text "Keeps pins"/u,
      },
      {
        change: { [LIB]: 'say(status, "Pins of the page");' },
        found: /pins\.ts:1: this holds the text "Pins of the page"/u,
      },
      {
        change: {
          "extension/wxt.config.ts":
            'export default { manifest: () => ({ permissions: ["storage"], description: "Keeps your pins" }) };',
        },
        found: /wxt\.config\.ts:1: this holds the text "Keeps your pins"/u,
      },
      {
        change: {
          "extension/wxt.config.ts":
            'export default { manifest: () => ({ permissions: ["storage"], browser_specific_settings: { gecko: { strict_min_version: "139.0" }, gecko_android: { strict_min_version: "142.0" } } }) };',
        },
        found: /: gecko of the Firefox manifest accepts versions before 140/u,
      },
      {
        change: { [LIB]: 'element("div", { class: "row", hidden: "" });' },
        found: /\.row sets display: grid/u,
      },
      {
        change: {
          "extension/wxt.config.ts":
            'export default { manifest: () => ({ permissions: ["storage", "alarms", "tabs"] }) };',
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
        found:
          /heading #### `storage`[\s\S]* #### `alarms`[\s\S]* #### `tabs`[\s\S]*reason for Optional host permissions, which[\s\S]*reason for Required host permission `https:/u,
      },
      {
        change: { "extension/wxt.config.ts": "export default { manifest: () => ({}) };" },
        found: /gives a reason for `storage`, which the chrome manifest does not ask for/u,
      },
    ]));

  it("finds a shared temporary name, a download over the install and an alert that never comes back", () =>
    finds("check-bot-shell.ts", BOT, [
      {
        change: { "bot/scripts/sync.sh": 'printf x > "$HERE/tmp/state.json"' },
        found: /two runs at once write/u,
      },
      {
        change: { "bot/scripts/sync.sh": 'cd "$HERE" && printf x | tee "$HERE/state/seen"' },
        found: /sync\.sh:1: two runs at once write \$HERE\/state\/seen/u,
      },
      {
        change: {
          "bot/skills/pins/SKILL.md":
            "Write the ids to `~/threadsift/tmp/pins-<hex1>.txt`.\nThen write `pins.json` beside it.",
        },
        found:
          /^bot\/skills\/pins\/SKILL\.md:2: two runs of the Bot can choose the name pins\.json/u,
      },
      {
        change: { "bot/skill.md": 'curl -sf -o "$HOME/threadsift/skill.md" "$url"' },
        found: /curl writes/u,
      },
      {
        change: {
          "bot/scripts/sync.sh": `${FETCHED}
stage="$(mktemp -d)"
fetched "$tag/one.md" "$stage/one.md"
fetched "$tag/$(path_of "$name")" "$HERE/$name"`,
        },
        found: /sync\.sh:2: curl writes \$2/u,
      },
      {
        change: { "bot/scripts/sync.sh": 'curl -sf "$url" | tar -xz -C "$HERE"' },
        found: /sync\.sh:1: this unpacks or runs a download/u,
      },
      {
        change: { "bot/scripts/sync.sh": 'curl -sf -o "$1" "$url"' },
        found: /sync\.sh:1: curl writes \$1/u,
      },
      {
        change: { "bot/skill.md": "First create `~/threadsift/state/told-old`." },
        found: /nothing removes/u,
      },
    ]));
});
