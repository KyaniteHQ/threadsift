import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";

import type { Browser } from "@playwright/test";

import { withCleanup } from "../../src/core/kernel/failure-log.ts";
import { onFreePort } from "../sample-instance/loopback.ts";
import { walkScreens } from "./walk-screens.ts";
import type { Finding, Landmarks } from "./walk-visit.ts";

const KEEP_ALIVE_MS = 60_000;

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
const SLOW_FACE_MS = 500;
const FIRST: Landmarks = [{ role: "heading", name: "Planted" }];

const PLAIN = [{ style: "plain" }] as const;
const GROUPS = {
  desktop: { widths: ["desktop"], styles: PLAIN },
  phone: { widths: ["phone"], styles: PLAIN },
  styled: { widths: ["desktop"], styles: [...PLAIN, { style: "other" }] },
} as const;

interface Planted {
  readonly group?: keyof typeof GROUPS;
  readonly body: string;
  readonly later?: string;
  readonly face?: string;
  readonly shows?: Landmarks;
  readonly faults: ReadonlyArray<string>;
}

const PUSHED =
  ".pushed, .pushed * { font-size: 1rem; line-height: 1.4; } .pushed { width: max-content; margin-inline-start: calc(100vw - 180px); white-space: nowrap; }";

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
  "unknown-font": {
    body: `<button onclick="this.style.fontFamily = 'Nowhere, serif'">Odd face</button>`,
    faults: ['foreign-font: main > button "Odd face" asks for Nowhere'],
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
  "colour-only-place": {
    body: `<p style="background: none"><a class="place" aria-current="page" href="#here">Here</a> <a class="place" href="#there">There</a></p>`,
    faults: ['state-lost: aria-current="page" of p > a.place "Here"'],
  },
  "colour-only-dot": {
    body: `<p>New <i class="dot" style="background: #777"></i></p>`,
    faults: ["mark-lost: the dot p > i.dot"],
  },
  "faint-dot": {
    body: `<p>New <i class="dot" style="background: #8888"></i></p>`,
    faults: ["faint-mark: the dot p > i.dot"],
  },
  "faint-field": {
    body: `<label>Pale field <input style="border: 1px solid #8884; background: transparent"></label>`,
    faults: ['faint-mark: label > input "Pale field" has an edge of'],
  },
  "late-part": {
    body: `
      <p>Reading</p>
      <script>
        fetch("/api/part").then(() => {
          setTimeout(() => {
            document.querySelector("main").insertAdjacentHTML("beforeend", '<label><input readonly value="A value of many words" style="width: 60px">Late field</label>');
          }, 250);
        });
      </script>`,
    faults: ['value-cut: label > input "Late field"'],
  },
  "unseen-motion": {
    body: `
      <style>@keyframes come { from { opacity: 0 } }</style>
      <div style="height: 3000px">Tall</div>
      <div style="content-visibility: auto; contain-intrinsic-size: 1px 40px"><p style="animation: come 0.2s">Below the window</p></div>`,
    faults: [],
  },
  "light-field-on-dark": {
    body: `<label style="display: block; background: #000; color: #fff"><input type="checkbox"> Dark band</label>`,
    faults: ['scheme-mismatch: label > input "Dark band"'],
  },
  "bare-button": {
    body: `<div style="background: #99b; color: #000"><button style="border: 0; background: #99b">Bare press</button></div>`,
    faults: ['lost-button: div > button "Bare press"'],
  },
  "cut-code": {
    body: `<pre style="width: 100px; overflow: clip; text-overflow: ellipsis">pnpm run a-long-command --with=values</pre>`,
    faults: ["value-cut: main > pre"],
  },
  "shared-edge": {
    body: `<div><button>Upper press</button></div><a href="#lower" style="position: absolute; margin-top: -14px; width: 200px; height: 40px" aria-label="Lower link"></a>`,
    faults: ['covered: div > button "Upper press" lies under a "Lower link"'],
  },
  "copy-after-submit": {
    body: `
      <form onsubmit="event.preventDefault(); this.nextElementSibling.hidden = !this.elements[0].value">
        <label>Token name <input></label> <button>Create</button>
      </form>
      <p hidden><button onclick="this.textContent = 'Copied it'">Copy</button> <button>Close</button></p>`,
    faults: ['press-moves: p > button "Close"'],
  },
  "slow-face": {
    body: `
      <style>@font-face { font-family: Slow; src: url("/slow.woff2"); }</style>
      <button onclick="this.style.fontFamily = 'Slow, serif'">Slow face</button>`,
    faults: [],
  },
  "small-field": {
    group: "phone",
    body: `
      <style>input { min-height: 44px; } .app[data-size="small"] input { font-size: 13px; }</style>
      <label>Small field <input></label>
      <script>document.querySelector(".app").dataset.size = "large"</script>`,
    faults: ['small-field: label > input "Small field" has text of 13px'],
  },
  "twin-field": {
    group: "phone",
    body: `
      <style>input { min-height: 44px; } .app[data-size="small"] .far input { font-size: 13px; }</style>
      <div><label>Twin <input></label></div>
      <div class="far"><label>Twin <input></label></div>
      <script>document.querySelector(".app").dataset.size = "large"</script>`,
    faults: ['small-field: label > input "Twin" has text of 13px'],
  },
  "no-text-size": {
    group: "phone",
    body: `<style>input { min-height: 44px; }</style><label>Unsized <input></label>`,
    faults: ["small-field: no element carries data-size"],
  },
  "narrow-memory": {
    body: `
      <div><button>Told by a font</button></div>
      <div><button>Told by a size</button></div>
      <div><button>Told at a phone width</button></div>
      <script>
        const [byFont, bySize, byPhone] = document.querySelectorAll("button");
        const app = document.querySelector(".app");
        const indent = (button) => { if (app.clientWidth < 1000) button.style.marginInlineStart = "24px"; };
        document.fonts.addEventListener("loadingdone", () => indent(byFont));
        addEventListener("resize", () => { if (app.clientWidth >= 1000) byFont.style.marginInlineStart = ""; });
        new ResizeObserver(() => indent(bySize)).observe(app);
        new ResizeObserver(() => { if (app.clientWidth < 400) byPhone.style.marginInlineStart = "24px"; }).observe(app);
      </script>`,
    faults: [
      'narrow-memory: div > button "Told by a font"',
      'narrow-memory: div > button "Told by a size"',
      'narrow-memory: div > button "Told at a phone width"',
    ],
  },
  "large-text": {
    body: `<div style="display: flex; flex-direction: column; align-items: start; gap: 40px"><button style="width: 160px; font-size: 1rem; white-space: nowrap">A label of words</button><button style="width: 120px; overflow: clip"><span style="display: block; overflow: clip; font-size: 1rem; line-height: 1.4; white-space: nowrap; text-overflow: ellipsis">A name cut short</span></button><button style="width: 120px; font-size: 1rem"><span style="display: -webkit-box; overflow: clip; -webkit-box-orient: vertical; -webkit-line-clamp: 1">A quote cut after its first line</span></button><button style="height: 34px; padding: 0; font-size: 1rem">Tall</button><button style="height: 40px; padding: 0; width: 100px; font-size: 1rem">Words that wrap</button><button style="height: 44px; width: 120px; padding: 0; overflow: clip; text-overflow: ellipsis; font-size: 1rem; line-height: 1.2">Wraps over two lines</button></div>
      <div style="display: flex; flex-direction: column; align-items: start; gap: 40px"><button style="width: 110px; font-size: 1rem">Twin save</button><button style="width: 110px; height: 34px; padding: 0; font-size: 1rem">Twin save</button></div>
      <style>.grows, .grows * { font-size: 1rem; line-height: 1.4; }</style>
      <div class="grows" style="display: grid; grid-template-columns: repeat(2, 100px); gap: 40px"><a href="#tabs" style="display: flex; min-width: 0; min-height: 44px">Highlights</a><a href="#tabs" style="display: flex; min-width: 0; min-height: 44px">Log</a></div>
      <div class="grows" style="display: flex; flex-direction: column; gap: 40px; width: 200px">
        <p style="white-space: nowrap">A change in one line</p>
        <div style="white-space: nowrap"><span>Inline words run on too</span></div>
        <table style="table-layout: fixed; width: 200px"><tr><td style="white-space: nowrap">Fixed column</td><td>b</td></tr></table>
        <div style="overflow: auto; white-space: nowrap">A long line that a reader scrolls</div>
        <p>Words that wrap as they should</p>
        <div style="display: -webkit-box; overflow: clip; -webkit-box-orient: vertical; -webkit-line-clamp: 1"><p>A folded comment that runs over many lines of its own</p></div>
        <div style="white-space: pre-wrap">Spaces hang                                        here</div>
        <a href="#row" style="display: flex; align-items: center; height: 44px"><bdi>Wraps in a fixed row</bdi></a>
      </div>`,
    faults: [
      'big-text-spill: div > button "Wraps over two lines"',
      'big-text-spill: div > button "Twin save"',
      'big-text-spill: div > button "A label of words"',
      'big-text-spill: div > button "Words that wrap"',
      'big-text-spill: div.grows > a "Highlights"',
      'big-text-spill: div.grows > p "A change in one line"',
      'big-text-spill: div.grows > div "Inline words run on too"',
      'big-text-spill: tr > td "Fixed column"',
      'big-text-spill: div.grows > a "Wraps in a fixed row"',
    ],
  },
  "past-page": {
    body: `<style>${PUSHED} .late { display: none; } @container (max-width: 60rem) { .late { display: block; } }</style>
      <div><button class="pushed"><span style="display: block">Pushed off</span></button></div>
      <div style="width: 180px; margin-inline-start: calc(100vw - 200px); overflow: auto"><button class="pushed" style="margin: 0">Scrolled to</button></div>
      <div style="overflow-y: auto"><section><button class="pushed">Pushes its page</button></section></div>
      <div style="container-type: inline-size"><button class="pushed late">Comes with large text</button></div>
      <div style="display: flex; justify-content: flex-end"><button style="font-size: 1rem">Kept inside</button></div>`,
    faults: [
      'big-text-cut: div > button.pushed "Pushed off"',
      'big-text-cut: section > button.pushed "Pushes its page"',
      'big-text-cut: div > button.pushed.late "Comes with large text"',
    ],
  },
  "past-page-phone": {
    group: "phone",
    body: `<meta name="viewport" content="width=device-width, initial-scale=1">
      <style>${PUSHED}</style>
      <div style="position: fixed; inset: auto 0 0"><button style="width: 100%; font-size: 1rem; line-height: 1.4">Fixed bar</button></div>
      <div><button class="pushed">Pushed off</button></div>`,
    faults: ['big-text-cut: div > button.pushed "Pushed off"'],
  },
  "moved-along": {
    body: `<style>.pushed { font-size: 1rem; line-height: 1.4; white-space: nowrap; }</style>
      <button onclick="this.textContent = 'Pressed'" style="display: block">Press first</button>
      <button onclick="this.nextElementSibling.firstElementChild.style.width = 'calc(100vw - 180px)'">Move it</button>
      <div style="display: flex"><span style="flex: none"></span><button class="pushed" style="flex: none">Moved along</button></div>`,
    faults: [
      'press-moves: div > button.pushed "Moved along"',
      'big-text-cut: div > button.pushed "Moved along"',
    ],
  },
  sliver: {
    body: `<div style="height: 48px; overflow: auto"><div style="height: 53px">Sliver</div></div>`,
    faults: ["sliver-scroll: main > div"],
  },
  "covered-edge": {
    body: `<div><button style="height: 100px">Edge press</button></div><a href="#edge" style="position: absolute; margin-top: -4px; width: 200px; height: 24px" aria-label="Edge link"></a>`,
    faults: ['covered: div > button "Edge press" lies under a "Edge link"'],
  },
  "covered-side": {
    body: `<div><button style="box-sizing: border-box; width: 100px; padding: 12px 20px">Side</button></div><a href="#side" style="position: absolute; margin-top: -40px; margin-left: 96px; width: 24px; height: 30px; border: 2px solid #000" aria-label="Side link">go</a>`,
    faults: ['covered: div > button "Side" lies under a "Side link"'],
  },
  "turn-first": { group: "styled", body: `<button>Sound press</button>`, faults: [] },
  "turn-second": {
    group: "styled",
    body: `
      <style>[data-style="other"] .squat { box-sizing: border-box; height: 34px; padding: 0; width: 100px; font-size: 1rem; }</style>
      <div><button class="squat">Words that wrap</button></div>
      <button onclick="this.nextElementSibling.showModal()">Open squat dialog</button>
      <dialog><div><button class="squat">Words inside wrap</button></div></dialog>`,
    faults: [
      'big-text-spill: div > button.squat "Words that wrap"',
      'big-text-spill: div > button.squat "Words inside wrap"',
    ],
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
    .place[aria-current] { background: #ccc; color: #000; }
    .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; }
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
    } else if (pathname === "/slow.woff2") {
      setTimeout(() => {
        response.end(face);
      }, SLOW_FACE_MS);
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
  const { port, server } = await onFreePort(() =>
    createServer({ keepAliveTimeout: KEEP_ALIVE_MS }, answerer(face)),
  );

  const walkGroup = (group: keyof typeof GROUPS) => {
    const { styles, widths } = GROUPS[group];

    return walkScreens(browser, {
      atOnce,
      playedElsewhere: null,
      widths,
      looks: {
        storageKey: STORAGE_KEY,
        savePath: "/api/look",
        first: { style: "plain", theme: "light" },
        styles,
        themes: ["light", "dark"],
        textSizes: { attribute: "data-size", options: ["small", "large"] },
      },
      screens: Object.entries(PLANTED)
        .filter(([, planted]) => (planted.group ?? "desktop") === group)
        .map(([name, { shows = FIRST }], turn) => ({
          name,
          turn,
          path: `/${name}`,
          shows,
          base: `http://127.0.0.1:${String(port)}`,
          cookie: null,
        })),
    });
  };

  return withCleanup(
    { event: "planted-pages-not-closed", fields: {} },
    async () =>
      surprises(
        (await Promise.all([walkGroup("desktop"), walkGroup("phone"), walkGroup("styled")])).flat(),
      ),
    async () => {
      server.closeAllConnections();
      await server[Symbol.asyncDispose]();
    },
  );
}
