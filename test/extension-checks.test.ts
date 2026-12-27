import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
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

const LIBRARY = `export async function readPins() { return browser.permissions.contains({ origins: [] }); }
export async function settlePins() {
  try { await browser.storage.local.set(change); } catch (cause) { logFailure("pins", cause); }
}`;

const EXTENSION: Files = {
  [LIB]: LIBRARY,
  [PAGE]: `import { readPins } from "../../lib/pins.ts";
async function follow() { try { show(await readPins()); } catch (cause) { logFailure("read", cause); } }
browser.permissions.onAdded.addListener(() => void follow());
browser.permissions.onRemoved.addListener(() => void follow());
void follow();`,
  [WORKER]: `import { settlePins } from "../lib/pins.ts";
export default defineBackground({
  main() {
    void settlePins();
    browser.permissions.onRemoved.addListener(() => void settlePins());
  },
});`,
  "extension/wxt.config.ts": `export default { manifest: () => ({ permissions: ["storage"] }) };`,
  "extension/store-listing.md": `# Store texts

## Chrome Web Store, Privacy practices

#### \`storage\`

\`\`\`text
Keeps the address.
\`\`\`

## Firefox Add-ons

#### \`storage\`

\`\`\`text
storage: Keeps the address.
\`\`\`
`,
  "extension/entrypoints/options/index.html":
    '<!doctype html><html><body><main id="root"></main></body></html>',
  "extension/entrypoints/pages.css": ".row { display: grid; }",
};

const BOT: Files = {
  "bot/scripts/sync.sh": `part_of "$1"
printf x > "$made"
stage="$(mktemp -d)"
curl -sf -o "$stage/skill.md" "$url"`,
  "bot/skill.md":
    "If `~/threadsift/state/told-full` is missing, create it and alert. After an ok, run `rm -f ~/threadsift/state/told-full`.",
};

async function complaints(tool: string, files: Files): Promise<string> {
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

    return await text(child.stderr);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

async function finds(
  tool: string,
  files: Files,
  changes: ReadonlyArray<Readonly<{ change: Files; found: RegExp }>>,
): Promise<void> {
  assert.equal(await complaints(tool, files), "");

  await Promise.all(
    changes.map(async ({ change, found }) => {
      assert.match(await complaints(tool, { ...files, ...change }), found);
    }),
  );
}

describe("the static checks of the Extension and the bot find each mistake they name and accept the right shape beside it", () => {
  it("finds a started promise whose rejection nobody sees, through another module", () =>
    finds("unhandled-rejections.ts", EXTENSION, [
      {
        change: { [WORKER]: 'import { readPins } from "../lib/pins.ts";\nvoid readPins();' },
        found: /background\.ts:2: void readPins\(\);/u,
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
          [WORKER]: `import { settlePins } from "../lib/pins.ts";
export default defineBackground({
  main() {
    browser.permissions.onRemoved.addListener(() => void settlePins());
  },
});`,
        },
        found: /onRemoved starts a repair/u,
      },
    ]));

  it("finds copied page text, a class that shows a hidden part, and a permission without its reason", () =>
    finds("check-extension.ts", EXTENSION, [
      {
        change: { "extension/entrypoints/popup/index.html": "<h1>Pins</h1>" },
        found: /holds the text "Pins"/u,
      },
      {
        change: { [LIB]: 'element("div", { class: "row", hidden: "" });' },
        found: /\.row sets display: grid/u,
      },
      {
        change: {
          "extension/wxt.config.ts":
            'export default { manifest: () => ({ permissions: ["storage", "alarms"] }) };',
        },
        found: /Add the heading #### `alarms`/u,
      },
      {
        change: { "extension/wxt.config.ts": "export default { manifest: () => ({}) };" },
        found: /gives a reason for `storage`, which the chrome manifest does not ask for/u,
      },
    ]));

  it("finds words that a replacement left twice in a row, but not in code", () =>
    finds("check-repeated-words.ts", { "guide.md": "Run `git git` once. Once is enough.\n" }, [
      {
        change: { "guide.md": "Open the page.\nPress Save in the in the popup.\n" },
        found: /guide\.md:2: "in the in the"/u,
      },
      {
        change: { "extension/lib/text.ts": 'export const TEXT = { a: "Your your token token" };' },
        found: /text\.ts:1: "token token"/u,
      },
    ]));

  it("finds a shared temporary name, a download over the install and an alert that never comes back", () =>
    finds("check-bot-shell.ts", BOT, [
      {
        change: { "bot/scripts/sync.sh": 'printf x > "$HERE/tmp/state.json"' },
        found: /two runs at once write/u,
      },
      {
        change: { "bot/skill.md": 'curl -sf -o "$HOME/threadsift/skill.md" "$url"' },
        found: /curl writes/u,
      },
      {
        change: { "bot/skill.md": "First create `~/threadsift/state/told-old`." },
        found: /nothing removes/u,
      },
    ]));
});
