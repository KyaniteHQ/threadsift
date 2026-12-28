import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";

import { withCleanup } from "../../src/core/kernel/failure-log.ts";
import { onFreePort } from "../sample-instance/loopback.ts";
import { signedOutFaults } from "./act-flow.ts";
import { loadFaults } from "./act-load.ts";
import { panelFaults } from "./act-panels.ts";
import { pressFaults } from "./act-press.ts";
import type { Crew } from "./act-stage.ts";
import type { Landmarks } from "./walk-visit.ts";

const PLANTED = [
  "blank-required",
  "blocked-sends",
  "dead-press",
  "empty-group",
  "focus-scrolls",
  "glued-name",
  "held-read",
  "help-kept",
  "label-in-name",
  "left-to-right",
  "long-line",
  "required-said",
  "resize-panel",
  "restore-unsaid",
  "same-name",
  "sent-twice",
  "signed-out",
  "typing-lost",
  "typing-reads",
  "untitled",
];
const KEEP_ALIVE_MS = 60_000;
const SHOWS: Landmarks = [{ role: "heading", name: "A heading the window title leaves out" }];
const KEPT = "A line of saved text that sign-out should take away";
const PAGE = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<title>Planted</title>
<style>
  .app { font: 16px/24px sans-serif; min-height: 100vh; }
  .wide { width: 1400px; }
  .scrolls { height: 120px; overflow: auto; }
  .scrolls > * { display: block; }
  [popover] { position: fixed; inset: 10px auto auto 1200px; margin: 0; }
</style>
<div class="app"></div>
<template><main>
  <h1>A heading the window title leaves out</h1>
  <p>${KEPT}</p>
  <section>
    <h2>Presses</h2>
    <button type="button">Nothing happens</button>
    <button type="button" aria-disabled="true" data-send="blocked">Looks blocked</button>
    <button type="button" data-send="twice">Sends each press</button>
    <button type="button" data-send="restore">Refused alike</button>
    <button type="button" data-send="/api/logout">Leave</button>
    <form>
      <input aria-label="Kept after a refusal">
      <button data-send="lost" data-clears>Send and forget</button>
    </form>
  </section>
  <button type="button" aria-label="Shut">Open file</button>
  <button type="button"><span>Unread</span><span style="margin-left: 8px">9</span></button>
  <ul>
    <li><h3>First row</h3><button type="button">Drop</button></li>
    <li><h3>Second row</h3><button type="button">Drop</button></li>
  </ul>
  <p class="stored">שלום עולם</p>
  <p class="wide">${"Long saved text that runs far past a readable line. ".repeat(6)}</p>
  <div class="scrolls">
    ${'<button type="button">Jumps on focus</button>'.repeat(20)}
  </div>
  <input type="search" aria-label="Narrow the group">
  <fieldset><legend>Group</legend><div class="choices"><button type="button">Choice</button></div></fieldset>
  <form novalidate>
    <input required aria-label="Said by nobody">
    <button>Send one</button>
  </form>
  <form novalidate>
    <input required aria-label="Loses its help" aria-describedby="help">
    <p id="help">Help that must stay</p>
    <button>Send two</button>
  </form>
  <input aria-label="Reads for each letter" class="eager">
  <button type="button" aria-haspopup="menu" popovertarget="menu">Menu</button>
  <div popover id="menu" role="menu"><button type="button">Inside</button></div>
</main></template>
<script>
  const app = document.querySelector(".app");
  const draw = () => {
    app.append(document.querySelector("template").content.cloneNode(true));
    sessionStorage.setItem("planted", "${KEPT}");
    for (const form of app.querySelectorAll("form")) {
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const help = form.querySelector("#help");
        if (help) {
          form.querySelector("input").setAttribute("aria-invalid", "true");
          help.textContent = "Fill this in";
        }
      });
    }
    app.querySelector(".eager").addEventListener("input", (event) => {
      fetch("/api/planted/search?q=" + encodeURIComponent(event.target.value));
    });
    app.querySelector(".scrolls").addEventListener("focusin", () => {
      app.querySelector(".scrolls").scrollTop += 60;
    });
    app.querySelector("[type=search]").addEventListener("input", () => {
      fetch("/api/planted/group").then(() => app.querySelector(".choices").replaceChildren());
    });
    for (const button of app.querySelectorAll("[data-send]")) {
      button.addEventListener("click", (event) => {
        event.preventDefault();
        const to = button.dataset.send;
        fetch(to.startsWith("/") ? to : "/api/planted/" + to, { method: "POST", body: "{}" });
        if ("clears" in button.dataset) button.form.querySelector("input").value = "";
      });
    }
  };
  fetch("/api/planted/page").then(draw);
</script>
</html>`;

function answer({ url = "/" }: IncomingMessage, response: ServerResponse): void {
  const isData = url.startsWith("/api/");

  response.setHeader("content-type", isData ? "application/json" : "text/html");
  response.end(isData ? "{}" : PAGE);
}

export async function plantedSurprises(crew: Crew): Promise<ReadonlyArray<string>> {
  const { port, server } = await onFreePort(() =>
    createServer({ keepAliveTimeout: KEEP_ALIVE_MS }, answer),
  );
  const screens = ["/", "/items/1"].map((path) => ({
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
    async () => {
      const pressed = await pressFaults(planted, screens.slice(0, 1));
      const found = [
        ...pressed.findings,
        ...(await signedOutFaults(planted, pressed.signOuts)),
        ...(await loadFaults(planted)),
        ...(await panelFaults(planted)),
      ];
      const seen = new Set(
        found.flatMap(({ at, rule }) => (at.startsWith("planted") ? [rule] : [])),
      );

      return PLANTED.flatMap((rule) =>
        seen.has(rule) ? [] : [`planted: the walk does not see the fault planted for ${rule}`],
      );
    },
    () => {
      server.closeAllConnections();

      return new Promise((closed) => {
        server.close(closed);
      });
    },
  );
}
