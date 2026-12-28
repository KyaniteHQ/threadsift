import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";

import { withCleanup } from "../../src/core/kernel/failure-log.ts";
import { onFreePort } from "../sample-instance/loopback.ts";
import { signedOutFaults } from "./act-flow.ts";
import { loadFaults } from "./act-load.ts";
import { panelFaults } from "./act-panels.ts";
import { pressFaults } from "./act-press.ts";
import type { Crew } from "./act-stage.ts";
import type { WalkScreen } from "./walk-screens.ts";
import type { Finding, Landmarks } from "./walk-visit.ts";

type Planted = readonly [rule: string, ...named: ReadonlyArray<string>];

const PRESS_FAULTS: ReadonlyArray<Planted> = [
  ["dead-press", '"Nothing happens"'],
  ["dead-press", '"Counts quietly"'],
  ["dead-press", '"Pinned"'],
  ["dead-press", '"Remove note"'],
  ["dead-press", '"Open second"', '"Confirm"'],
  ["blocked-sends", '"Looks blocked"'],
  ["blocked-sends", '"Manage step"', '"Final step"'],
  ["unreached", '"Gone on the second visit"'],
  ["sent-twice", '"Sends each press"'],
  ["restore-unsaid", '"Refused alike"'],
  ["silent-refusal", '"Save quietly"'],
  ["silent-refusal", '"Retry only"', "for a Restore"],
  ["silent-refusal", '"Check back quietly"'],
  ["typing-lost", "Kept after a refusal"],
  ["typing-lost", "Remounted after a refusal"],
  ["typing-lost", "Cleared on failure only"],
  ["typing-lost", "Edits a stored value"],
  ["signed-out", '"Leave" in', "still keeps"],
  ["signed-out", '"Leave once"', "sends no sign-out"],
  ["signed-out", '"Leave half"', "planted-search"],
  ["screen-missing", "/missing", "never shows"],
];
const PRESS_SOUND: ReadonlyArray<Planted> = [
  ["dead-press", '"Remove highlight"'],
  ["sent-twice", '"Remove both"'],
  ["silent-refusal", '"Check back and tell"'],
  ["signed-out", '"Leave clean"'],
];
const DRAWN_FAULTS: ReadonlyArray<Planted> = [
  ["blank-required", "Said by nobody"],
  ["required-said", "Said by nobody"],
  ["required-said", "Second of two", "marks another field"],
  ["required-said", "Behind an input submit"],
  ["required-said", "Sent while empty", "sends POST"],
  ["help-kept", "Loses its help"],
  ["help-kept", "Hidden help"],
  ["blank-required", "Sent while blank", "sends POST"],
  ["empty-group", '"Group"'],
  ["focus-scrolls", '"Jumps on focus"'],
  ["glued-name", '"Unread0"'],
  ["held-read", "/api/planted/page"],
  ["label-in-name", '"shut"'],
  ["left-to-right", "p.stored"],
  ["long-line", "p.wide"],
  ["resize-panel", '"Menu"'],
  ["resize-panel", '"Low menu"'],
  ["resize-panel", '"Narrow menu"'],
  ["same-name", '"drop"'],
  ["typing-reads", "Reads for each letter"],
  ["untitled", "A heading the window title leaves out"],
  ["untitled", "An opened thing the title leaves out"],
];
const DRAWN_SOUND: ReadonlyArray<Planted> = [
  ["blank-required", "Own password"],
  ["help-kept", "Help that grows"],
  ["untitled", "A section header the title need not name"],
];
const CACHED = "/api/planted/cached";
const FIRSTS = new Map([["/api/planted/once", 2]]);
const KEEP_ALIVE_MS = 60_000;
const HEADING = "A heading the window title leaves out";
const SHOWS: Landmarks = [{ role: "heading", name: HEADING }];
const KEPT = "A line of saved text that sign-out should take away";

const button = (name: string, act = "", more = "") =>
  `<button type="button" data-act="${act}" ${more}>${name}</button>`;
const sending = (name: string, to: string, says: string, more = "") =>
  button(name, "send", `data-to="${to}" data-says="${says}" ${more}`);
const field = (name: string, to: string, says: string, sends: string) =>
  `<form><input aria-label="${name}">${sending(sends, to, says)}</form>`;
const required = (name: string, more = "", submit = "<button>Send</button>") =>
  `<form novalidate ${more}><input required aria-label="${name}">${submit}</form>`;

const PAGES = new Map([
  [
    "/press-a",
    [
      button("Nothing happens"),
      button("Counts quietly", "count"),
      button("Pinned", "", 'aria-pressed="true"'),
      `<ul><li>${button("Remove highlight", "say")}</li><li>${button("Remove note")}</li></ul>`,
      button("Open first", "panel", 'data-inner="say"'),
      button("Open second", "panel", 'data-inner=""'),
      button("Menu step", "step"),
      '<div class="later"></div>',
    ].join(""),
  ],
  [
    "/press-b",
    [
      sending("Looks blocked", "blocked", "always", 'aria-disabled="true"'),
      sending("Sends each press", "twice", "always"),
      sending("Refused alike", "restore", "always"),
      sending("Save quietly", "quiet", "never"),
      sending("Retry only", "half-restore", "failure"),
      button("Remove both", "both"),
      button("Check back and tell", "late", 'data-tells="yes"'),
      button("Check back quietly", "late"),
    ].join(""),
  ],
  [
    "/press-c",
    [
      button("Leave once", "once"),
      field("Kept after a refusal", "forget", "always", "Send and forget"),
      field("Remounted after a refusal", "remount", "always", "Send and remount"),
      field("Cleared on failure only", "clear-restore", "both", "Send and clear"),
      `<form><input aria-label="Edits a stored value" value="stored">${sending("Send the edit", "stored", "always")}</form>`,
      '<input aria-label="Remember this search" class="remembered">',
      button("Leave", "leave"),
      button("Leave clean", "clean"),
      button("Leave half", "half"),
    ].join(""),
  ],
  [
    "/drawn",
    [
      '<button type="button" aria-label="Shut">Open file</button>',
      '<button type="button"><span>Unread</span><span style="margin-left: 8px">9</span></button>',
      `<ul><li><h3>First row</h3>${button("Drop")}</li><li><h3>Second row</h3>${button("Drop")}</li></ul>`,
      '<p class="stored">שלום עולם</p>',
      `<p class="wide">${"Long saved text that runs far past a readable line. ".repeat(6)}</p>`,
      `<div class="scrolls">${button("Jumps on focus").repeat(20)}</div>`,
      '<input type="search" aria-label="Narrow the group">',
      '<fieldset><legend>Group</legend><div class="choices"><button type="button">Choice</button></div></fieldset>',
      required("Said by nobody"),
      '<form novalidate data-mark="help"><input required aria-label="Loses its help" aria-describedby="help"><p id="help">Help that must stay</p><button>Send</button></form>',
      '<form novalidate data-mark="first"><input required aria-label="First of two" aria-describedby="first-help"><p id="first-help">Help of the first</p><input required aria-label="Second of two"><button>Send</button></form>',
      required("Behind an input submit", "", '<input type="submit" value="Send">'),
      required("Sent while empty", 'data-mark="send"'),
      required("Sent while blank", 'data-mark="blank"'),
      '<form novalidate data-mark="blank"><input required aria-label="Own password" type="password" autocomplete="new-password"><button>Send</button></form>',
      '<form novalidate data-mark="grows"><input required aria-label="Help that grows" aria-describedby="grows grows-said"><span class="vh" id="grows">Name the repository.</span><p id="grows-said"></p><button>Send</button></form>',
      '<form novalidate data-mark="hidden"><input required aria-label="Hidden help" aria-describedby="tip"><span class="vh" id="tip">Help that only a reader hears</span><p id="said"></p><button>Send</button></form>',
      '<section><header><h2 tabindex="-1">An opened thing the title leaves out</h2></header></section>',
      "<section><header><h2>A section header the title need not name</h2></header></section>",
      '<input aria-label="Reads for each letter" class="eager">',
      '<button type="button" aria-haspopup="menu" popovertarget="menu">Menu</button>',
      '<div popover id="menu" role="menu"><button type="button">Inside</button></div>',
      '<div class="narrow"><button type="button" aria-haspopup="menu" popovertarget="narrow">Narrow menu</button></div>',
      '<div popover id="narrow" role="menu"><button type="button" class="narrow">Only when narrow</button></div>',
      '<div class="low"><button type="button" aria-haspopup="menu" popovertarget="low">Low menu</button></div>',
      '<div popover id="low" role="menu"><button type="button">Far below</button></div>',
    ].join(""),
  ],
  ["/items/1", ""],
]);

const SCRIPT = `
  const app = document.querySelector(".app");
  let isFirstVisit = false;
  const main = () => app.querySelector("main");
  const say = (text) => {
    const line = document.createElement("p");
    line.textContent = text;
    main().append(line);
  };
  const post = (to) => fetch(to.startsWith("/") ? to : "/api/planted/" + to, { method: "POST", body: "{}" });
  const leave = () => post("/api/logout");
  const acts = {
    say: () => say("Done"),
    count: (button) => { button.dataset.count = String(Number(button.dataset.count ?? 0) + 1); },
    panel: (button) => {
      let slot = button.nextElementSibling?.matches("section") ? button.nextElementSibling : null;
      if (slot === null) { slot = document.createElement("section"); button.after(slot); }
      slot.innerHTML = '<h2>Sure</h2><button type="button" data-act="' + button.dataset.inner + '">Confirm</button>';
    },
    step: () => {
      app.querySelector(".later").innerHTML = '<button type="button" data-act="deeper">Manage step</button>';
    },
    deeper: (button) => {
      button.insertAdjacentHTML("afterend", '<button type="button" data-act="send" data-to="final" data-says="always" aria-disabled="true">Final step</button>');
    },
    send: async (button) => {
      const form = button.closest("form");
      const { to, says } = button.dataset;
      const { status } = await post(to);
      const input = form?.querySelector("input");
      if (to === "forget") input.value = "";
      if (to === "stored") input.value = "stored";
      if (to === "remount") input.outerHTML = input.outerHTML;
      if (to === "clear-restore" && status === 500) input.value = "";
      if (says === "always") say("Could not save");
      if (says === "both") say(status === 503 ? "A restore is running" : "Could not save");
      if (says === "failure" && status === 500) say("Try again");
    },
    both: async (button) => {
      button.disabled = true;
      await Promise.all([12, 34].map((id) => fetch("/api/planted/" + id, { method: "DELETE" })));
      say("Could not remove");
    },
    late: async (button) => {
      button.setAttribute("aria-disabled", "true");
      await post("late-" + button.textContent.length);
      await fetch("/api/planted/state");
      await new Promise((resolve) => setTimeout(resolve, 3000));
      button.removeAttribute("aria-disabled");
      if (button.dataset.tells === "yes") say("It was not accepted");
    },
    leave,
    clean: () => { sessionStorage.clear(); localStorage.clear(); leave(); },
    half: () => { sessionStorage.removeItem("planted"); leave(); },
    once: () => { if (isFirstVisit) leave(); },
  };
  app.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-act]");
    if (button === null) return;
    event.preventDefault();
    acts[button.dataset.act]?.(button);
  });
  app.addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.target;
    const [first] = form.querySelectorAll("input");
    if (form.dataset.mark === "help") {
      first.setAttribute("aria-invalid", "true");
      form.querySelector("p").textContent = "Fill this in";
    }
    if (form.dataset.mark === "first") first.setAttribute("aria-invalid", "true");
    if (form.dataset.mark === "send") post("empty");
    if (form.dataset.mark === "blank") {
      if (first.value === "") {
        first.setAttribute("aria-invalid", "true");
        first.setAttribute("aria-errormessage", "blank-error");
        form.insertAdjacentHTML("beforeend", '<p id="blank-error">Fill this in</p>');
      } else post("blank");
    }
    if (form.dataset.mark === "grows") {
      first.setAttribute("aria-invalid", "true");
      form.querySelector("#grows").textContent = "Name the repository. And its branch.";
      form.querySelector("#grows-said").textContent = "Fill this in";
    }
    if (form.dataset.mark === "hidden") {
      first.setAttribute("aria-invalid", "true");
      first.setAttribute("aria-describedby", "said");
      form.querySelector("#said").textContent = "Fill this in";
    }
  });
  const wire = () => {
    app.querySelector(".eager")?.addEventListener("input", (event) => {
      fetch("/api/planted/search?q=" + encodeURIComponent(event.target.value));
    });
    app.querySelector(".scrolls")?.addEventListener("focusin", () => {
      app.querySelector(".scrolls").scrollTop += 60;
    });
    app.querySelector("[type=search]")?.addEventListener("input", () => {
      fetch("/api/planted/group").then(() => app.querySelector(".choices").replaceChildren());
    });
  };
  const draw = () => {
    app.append(document.querySelector("template").content.cloneNode(true));
    sessionStorage.setItem("planted", "${KEPT}");
    wire();
    app.querySelector(".remembered")?.addEventListener("input", (event) => {
      sessionStorage.setItem("planted-search", event.target.value);
    });
    if (location.pathname === "/drawn") post("background");
    if (location.pathname === "/press-c") {
      fetch("/api/planted/once").then((answer) => answer.json()).then(({ first }) => { isFirstVisit = first; });
    }
    if (location.pathname === "/press-a") {
      fetch("/api/planted/visit").then((answer) => answer.json()).then(({ first }) => {
        if (first) main().insertAdjacentHTML("beforeend", '<button type="button" data-act="say">Gone on the second visit</button>');
      });
    }
    if (location.pathname === "/drawn" && sessionStorage.getItem("cached") === null) {
      fetch("${CACHED}").then(() => sessionStorage.setItem("cached", "yes"));
    }
  };
  if (location.pathname !== "/missing") fetch("/api/planted/page").then(draw);
`;

const pageOf = (path: string) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Planted</title>
<style>
  .app { font: 16px/24px sans-serif; min-height: 100vh; }
  .wide { width: 1400px; }
  .scrolls { height: 120px; overflow: auto; margin-top: 300px; }
  .scrolls > * { display: block; }
  .low { margin-top: 1500px; }
  .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  [popover] { position: fixed; inset: 10px auto auto 1200px; margin: 0; }
  #narrow { inset: 10px auto auto 10px; }
  @media (min-width: 600px) { .narrow { display: none; } }
</style>
<div class="app"></div>
<template><main><h1>${HEADING}</h1><p>${KEPT}</p>${PAGES.get(path) ?? ""}</main></template>
<script>${SCRIPT}</script>
</html>`;

function server() {
  const asked = new Map<string, number>();

  return createServer({ keepAliveTimeout: KEEP_ALIVE_MS }, answer);

  function answer({ url = "/" }: IncomingMessage, response: ServerResponse): void {
    const { pathname } = new URL(url, "http://planted");
    const isData = pathname.startsWith("/api/");

    response.setHeader("content-type", isData ? "application/json" : "text/html");
    const before = asked.get(pathname) ?? 0;

    asked.set(pathname, before + 1);
    response.end(
      isData ? JSON.stringify({ first: before < (FIRSTS.get(pathname) ?? 1) }) : pageOf(pathname),
    );
  }
}

const isNamed =
  (found: ReadonlyArray<Finding>) =>
  ([rule, ...named]: Planted) =>
    found.some(
      (finding) =>
        finding.rule === rule &&
        finding.at.startsWith("planted") &&
        named.every((each) => finding.what.includes(each)),
    );

const told = (words: string, planted: ReadonlyArray<Planted>) =>
  planted.map(([rule, ...named]) => `planted: ${words} for ${rule} at ${named.join(" ")}`);

async function onPlanted<Result>(
  crew: Crew,
  paths: ReadonlyArray<string>,
  work: (planted: Crew) => Promise<Result>,
): Promise<Result> {
  const { port, server: served } = await onFreePort(server);
  const screens: ReadonlyArray<WalkScreen> = paths.map((path) => ({
    name: `planted${path}`,
    path,
    shows: SHOWS,
    base: `http://127.0.0.1:${String(port)}`,
    cookie: null,
  }));
  const planted: Crew = {
    ...crew,
    screens,
    restoring: [
      { method: "POST", template: "restore", matches: (path) => path.endsWith("restore") },
    ],
  };

  return withCleanup(
    { event: "planted-pages-not-closed", fields: {} },
    () => work(planted),
    () => {
      served.closeAllConnections();

      return new Promise((closed) => {
        served.close(closed);
      });
    },
  );
}

export function pressSurprises(crew: Crew): Promise<ReadonlyArray<string>> {
  const paths = ["/press-a", "/press-b", "/press-c", "/missing", "/items/1"];

  return onPlanted(crew, paths, async (planted) => {
    const pressed = await pressFaults(planted, planted.screens.slice(0, -1));
    const signedOut = await signedOutFaults(planted, pressed.signOuts, pressed.kept);
    const found = [...pressed.findings, ...signedOut];
    const sees = isNamed(found);

    return [
      ...told(
        "the walk does not see the fault planted",
        PRESS_FAULTS.filter((each) => !sees(each)),
      ),
      ...told(
        "the walk reports sound behaviour",
        PRESS_SOUND.filter((each) => sees(each)),
      ),
    ];
  });
}

export function drawnSurprises(crew: Crew): Promise<ReadonlyArray<string>> {
  return onPlanted(crew, ["/drawn"], async (planted) => {
    const loaded = await loadFaults(planted);
    const sees = isNamed([...loaded.findings, ...(await panelFaults(planted))]);
    const unseen = told(
      "the walk does not see the fault planted",
      DRAWN_FAULTS.filter((each) => !sees(each)),
    );

    const wrong = [
      ...unseen,
      ...told(
        "the walk reports sound behaviour",
        DRAWN_SOUND.filter((each) => sees(each)),
      ),
    ];

    return loaded.notAsked.includes(CACHED)
      ? wrong
      : [...wrong, `planted: the walk counts the cached read ${CACHED} as held`];
  });
}
