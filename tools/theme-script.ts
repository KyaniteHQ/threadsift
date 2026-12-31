import { readFileSync } from "node:fs";

import type { Plugin } from "vite";

import { STYLE, THEME } from "../design/system/settings-table.ts";
import { DARK_SCHEME, PAGE_SETTINGS, STORAGE_KEY } from "../design/system/settings.ts";
import manifest from "../web/manifest.json" with { type: "json" };

const SERVE_ADDRESS = "/theme-script.js";

const STYLE_COLOURS =
  /\{\s*--bg: light-dark\((?<light>[^,]+), (?<dark>[^)]+)\);[\s\S]*\[data-theme="sepia"\] \{\s*--bg: (?<sepia>[^;]+);/u;

function barColours(style: string): Readonly<Record<string, string>> {
  const file = new URL(`../design/system/styles/${style}.css`, import.meta.url);
  const colours = STYLE_COLOURS.exec(readFileSync(file, "utf8"))?.groups;

  if (colours === undefined) throw new Error(`${style}.css does not set --bg for every Theme`);

  return colours;
}

const BAR_COLOURS = Object.fromEntries(STYLE.options.map(({ id }) => [id, barColours(id)]));

const DEFAULT_BAR = BAR_COLOURS[STYLE.default]?.["light"];

const MANIFEST = "manifest.webmanifest";

const MANIFEST_TEXT = JSON.stringify({
  ...manifest,
  theme_color: DEFAULT_BAR,
  background_color: DEFAULT_BAR,
});

function themeScript(): string {
  const rows = JSON.stringify(
    PAGE_SETTINGS.map((row) => ({
      key: row.key,
      attribute: row.attribute,
      default: row.default,
      options: row.options.map((option) =>
        "followsDevice" in option
          ? { id: option.id, followsDevice: option.followsDevice }
          : { id: option.id },
      ),
    })),
  );

  return `(function(){var s;try{s=JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)}))}catch(e){}s=s||{};for(var r of ${rows}){var o=r.options.find(function(o){return o.id===s[r.key]})||r.options.find(function(o){return o.id===r.default});document.documentElement.setAttribute(r.attribute,o.followsDevice?o.followsDevice[matchMedia(${JSON.stringify(DARK_SCHEME)}).matches?1:0]:o.id)}var c=${JSON.stringify(BAR_COLOURS)},h=document.documentElement,m=document.querySelector("meta[name=theme-color]");function b(){m.content=c[h.getAttribute(${JSON.stringify(STYLE.attribute)})][h.getAttribute(${JSON.stringify(THEME.attribute)})]}b();new MutationObserver(b).observe(h,{attributeFilter:${JSON.stringify([STYLE.attribute, THEME.attribute])}})})()`;
}

export function themeScriptPlugin(): Plugin {
  const source = themeScript();
  let address = SERVE_ADDRESS;

  return {
    name: "threadsift-theme-script",
    applyToEnvironment: ({ name }) => name === "client",
    configureServer: (server) => {
      server.middlewares.use(SERVE_ADDRESS, (_request, response) => {
        response.setHeader("Content-Type", "text/javascript");
        response.end(source);
      });
      server.middlewares.use(`/${MANIFEST}`, (_request, response) => {
        response.setHeader("Content-Type", "application/manifest+json");
        response.end(MANIFEST_TEXT);
      });
    },
    buildStart() {
      if (this.environment.mode !== "build") return;

      this.emitFile({ type: "asset", fileName: MANIFEST, source: MANIFEST_TEXT });

      const reference = this.emitFile({ type: "asset", name: "theme-script.js", source });

      address = `/${this.getFileName(reference)}`;
    },
    transformIndexHtml: () => [
      { tag: "link", attrs: { rel: "manifest", href: `/${MANIFEST}` }, injectTo: "head" },
      { tag: "meta", attrs: { name: "theme-color", content: DEFAULT_BAR }, injectTo: "head" },
      { tag: "script", attrs: { src: address }, injectTo: "head" },
    ],
  };
}
