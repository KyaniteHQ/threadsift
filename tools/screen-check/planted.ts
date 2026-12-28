import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";

import type { Browser } from "@playwright/test";

import { withCleanup } from "../../src/core/kernel/failure-log.ts";
import { onFreePort } from "../sample-instance/loopback.ts";
import { walkScreens } from "./walk-screens.ts";
import type { Finding, Landmarks } from "./walk-visit.ts";

const FACE = join(
  import.meta.dirname,
  "..",
  "..",
  "design",
  "system",
  "fonts",
  "GeistMarkdown.woff2",
);
const STORAGE_KEY = "planted-look";
const FIRST_LOADS = 2;
const FIRST: Landmarks = [{ role: "heading", name: "Planted" }];

interface Planted {
  readonly body: string;
  readonly later?: string;
  readonly face?: string;
  readonly shows?: Landmarks;
  readonly faults: ReadonlyArray<string>;
}

const PLANTED: Readonly<Record<string, Planted>> = {
  "all-sound": {
    body: `
      <label>Sound field <input></label>
      <button onclick="this.nextElementSibling.showModal()">Open sound dialog</button>
      <dialog><label>Dialog field <input></label> <button onclick="fetch('/api/fine')">Read</button></dialog>
      <button aria-label="Sound icon"><svg width="20" height="20"><path d="M0 0h20v20H0z" fill="currentColor"/></svg></button>
      <label class="tile"><input type="radio" name="sound" checked><span>First</span></label>
      <label class="tile"><input type="radio" name="sound"><span>Second</span></label>`,
    faults: [],
  },
  "missing-page": {
    body: `<div aria-hidden="true">Nothing here</div>`,
    shows: [{ role: "textbox", name: "Links" }],
    faults: ['wrong-screen: /missing-page shows no textbox "Links"'],
  },
  "busy-page": {
    body: `<script>document.querySelector("main").ariaBusy = "true"</script>`,
    faults: ["wrong-screen: /busy-page is still busy"],
  },
  "dropped-read": {
    body: `<script>fetch("/api/dropped").catch(() => null)</script>`,
    faults: ["failed-read: /api/dropped got no answer"],
  },
  "read-after-press": {
    body: `<button onclick="fetch('/api/broken')">Read more</button>`,
    faults: ["failed-read: /api/broken answered 500"],
  },
  "missing-font": {
    body: "",
    face: "/missing.woff2",
    faults: [
      "failed-font: /missing.woff2 answered 404",
      "failed-font: Face did not load",
      "foreign-font: ",
    ],
  },
  "broken-font": {
    body: "",
    face: "/broken.woff2?v=2",
    faults: ["failed-font: Face did not load", "foreign-font: "],
  },
  "outside-request": {
    body: `<script>fetch("https://outside.example/api/x").catch(() => null)</script>`,
    faults: ["outside-request: the page asks https://outside.example"],
  },
  "dead-control": {
    body: `<div><button style="pointer-events: none">Dead press</button></div>`,
    faults: ['covered: div > button "Dead press" lies under'],
  },
  "deaf-field": {
    body: `<label>Deaf field <input onbeforeinput="event.preventDefault()"></label>`,
    faults: ['lost-typing: label > input "Deaf field" does not take what is typed'],
  },
  "revealed-field": {
    body: `
      <button onclick="this.nextElementSibling.hidden = false">Use a code</button>
      <form hidden><label>Code <input oninput="this.closest('form').firstElementChild.style.marginInlineStart = '9px'"></label></form>`,
    faults: ["typing-moves: "],
  },
  "revealed-press": {
    body: `
      <button onclick="this.nextElementSibling.showModal()">Open planted dialog</button>
      <dialog><button onclick="this.nextElementSibling.style.marginInlineStart = '40px'">Push</button><button>Pushed</button></dialog>`,
    faults: [
      'press-moves: dialog > button "Pushed" moved 40,0 after a press on dialog > button "Push"',
    ],
  },
  "fleeting-control": {
    body: `<button>Fleeting press</button>`,
    later: "",
    faults: ['lost-control: main > button "Fleeting press" was there on the first load'],
  },
  "colour-only-choice": {
    body: `
      <label class="tile fill-only"><input type="radio" name="faint"><span>Third</span></label>
      <label class="tile fill-only"><input type="radio" name="faint" checked><span>Fourth</span></label>`,
    faults: ["state-lost: checked of "],
  },
  "dark-icon": {
    body: `<button aria-label="Dark icon" style="background: #000"><svg width="20" height="20"><path d="M0 0h20v20H0z" fill="#000"/></svg></button>`,
    faults: ['faint-mark: main > button "Dark icon"'],
  },
};
const pageOf = (body: string, face: string) => `<!doctype html>
<html lang="en">
  <title>Planted</title>
  <link rel="icon" href="data:,">
  <style>
    @font-face { font-family: Face; src: url("${face}"); }
    * { font: 16px/24px Face; }
    .app { min-height: 100vh; color-scheme: light; background: #fff; color: #000; }
    html:has([data-theme="dark"]) { background: #000; }
    .app[data-theme="dark"] { color-scheme: dark; background: #000; color: #fff; }
    button { padding: 12px; border: 1px solid; background: transparent; color: inherit; }
    dialog { inset: 0 auto auto 0; background: inherit; color: inherit; }
    body, h1 { margin: 0; }
    .tile { position: relative; display: inline-block; padding: 12px; }
    .tile input { position: absolute; inset: 0; margin: 0; opacity: 0; }
    .tile:has(:checked) { text-decoration: underline; }
    .tile.fill-only:has(:checked) { text-decoration: none; background: #ccc; color: #000; }
  </style>
  <body>
    <div class="app" data-style="plain" data-theme="light"><main><h1>Planted</h1>${body}</main></div>
    <script>
      addEventListener("storage", ({ key }) => {
        Object.assign(document.querySelector(".app").dataset, JSON.parse(localStorage.getItem(key)));
      });
    </script>
  </body>
</html>`;

function answerer(face: Buffer) {
  const loads = new Map<string, number>();

  return ({ url = "/" }: IncomingMessage, response: ServerResponse): void => {
    const { pathname } = new URL(url, "http://127.0.0.1");
    const name = pathname.slice(1);
    const planted = PLANTED[name];

    if (planted !== undefined) {
      const load = (loads.get(name) ?? 0) + 1;
      const { body, face: own = "/face.woff2", later = body } = planted;

      loads.set(name, load);
      response.setHeader("content-type", "text/html");
      response.end(pageOf(load > FIRST_LOADS ? later : body, own));
    } else if (pathname === "/api/dropped") {
      response.destroy();
    } else if (pathname === "/face.woff2") {
      response.end(face);
    } else {
      response.statusCode = { "/api/broken": 500, "/missing.woff2": 404 }[pathname] ?? 200;
      response.end("{}");
    }
  };
}

function surprises(findings: ReadonlyArray<Finding>): Array<string> {
  return Object.entries(PLANTED).flatMap(([name, { faults }]) => {
    const lines = new Set(
      findings.flatMap(({ at, rule, what }) => (at.startsWith(name) ? [`${rule}: ${what}`] : [])),
    );
    const hidden = faults.filter((fault) => ![...lines].some((line) => line.startsWith(fault)));
    const extra = [...lines].filter((line) => !faults.some((fault) => line.startsWith(fault)));

    return hidden
      .map((fault) => `The walk does not see the fault planted on ${name}: ${fault}`)
      .concat(extra.map((line) => `The walk sees a fault that ${name} does not have: ${line}`));
  });
}

export async function plantedSurprises(browser: Browser, atOnce: number): Promise<Array<string>> {
  const face = await readFile(FACE);
  const { port, server } = await onFreePort(() => createServer(answerer(face)));

  return withCleanup(
    { event: "planted-pages-not-closed", fields: {} },
    async () =>
      surprises(
        await walkScreens(browser, {
          atOnce,
          part: { at: 1, of: 1 },
          widths: ["desktop"],
          looks: {
            storageKey: STORAGE_KEY,
            savePath: "/api/look",
            first: { style: "plain", theme: "light" },
            styles: [{ style: "plain" }],
            themes: ["light", "dark"],
          },
          screens: Object.entries(PLANTED).map(([name, { shows = FIRST }]) => ({
            name,
            path: `/${name}`,
            shows,
            base: `http://127.0.0.1:${String(port)}`,
            cookie: null,
          })),
        }),
      ),
    async () => {
      server.closeAllConnections();
      await server[Symbol.asyncDispose]();
    },
  );
}
