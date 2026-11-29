# Web app

The web app is a React 19 single-page app built by Vite. One static build serves both install targets: Workers static assets on Cloudflare and Hono's `serveStatic` on the container. The app has no server rendering, because one owner behind a login gains nothing from it.

Two rules shape the code:

- Behaviour that needs the DOM (Reader bar fitting, folding by measured height, the reading place, the keys) lives in plain TypeScript modules that take an element.
- The design tokens, the component styles and the settings table are the one source of values and settings. The settings module builds the defaults, the stored-settings reader and the root attributes from the table's rows. The [spec](../spec.md) owns what each setting does.

## Contents

- [Delivery](#delivery)
- [Settings and fonts](#settings-and-fonts)
- [Frame and widths](#frame-and-widths)
- [Screen chunks](#screen-chunks)
- [Read and write deadlines](#read-and-write-deadlines)
- [Library list](#library-list)
- [Reader](#reader)
- [Live regions](#live-regions)
- [Settings page](#settings-page)
- [The Import screen](#the-import-screen)
- [Installable app and share arrivals](#installable-app-and-share-arrivals)

## Delivery

### Static files

Both targets answer `index.html` for a path whose last segment has no `.`, and `404` for any other path that matches no file. A request for `/favicon.ico` or a missing `/assets/x.js` therefore never gets HTML.

Workers' `single-page-application` mode cannot do this, because it answers every unmatched path with `index.html` and `200` (Workers docs, Static Assets, Single Page Application, Configuration). So the Worker leaves `not_found_handling` unset, binds `ASSETS`, and serves `/` itself for a `GET` or `HEAD` of a path without an extension.

- `run_worker_first` lists `/api/*`, `/share` and `/mcp`, so the Worker answers those before any static asset. The setting only decides when the Worker runs. `isServerPath` also sends `/api`, `/api/*`, `/share` and `/mcp` to the Hono app, because `serveDocument` answers a `POST` with 404.
- The container mounts the Hono app before the static files, so `/share` and `/mcp` reach it without a rule. It serves the page with `isDocumentPath` on the pathname of `new URL(context.req.url)`. Hono's `context.req.path` decodes `%2E` to `.`, which would turn the page of a dotted Topic such as `/topics/node.js` into a 404.
- `currentPath` and `pathOf` drop one trailing slash from every page and Item address before anything reads it, so `/log/` opens the Log and `/items/42/` opens Item 42.

### Caching and headers

| Files | `Cache-Control` |
|---|---|
| Hashed `/assets/*` | `public, max-age=31536000, immutable` |
| `index.html` | `no-cache` |

The container sets them in `webRoutes` and compresses with Hono's `compress` middleware. On Workers the platform compresses, and the build writes `_headers` from the same constants (Workers docs, Static Assets, Headers), so the two targets cannot drift. The container answers `/_headers` with the page and never serves that file. `/index.html` redirects to `/` with `307`.

`DOCUMENT_HEADERS` is the one source of the headers on the page. The container sets them on `index.html`, and the build writes them under `/` in `_headers`. That rule covers every page address on Workers, because the Worker answers a path such as `/items/5` with `ASSETS.fetch` of `/`, and the platform applies `_headers` to that response. A rule with a splat would put the policy on every asset too, because the rules of `_headers` add up.

- The Worker's `_headers` adds only `X-Robots-Tag` under `/*` ([HTTP interfaces](http-interfaces.md), Search engines) and holds its other rules under `/assets/*` and `/`, so the manifest and icons get no `nosniff` on the Worker, while the container sends it on every static file.
- `Cross-Origin-Opener-Policy` is `same-origin-allow-popups`, because the app opens no window from script and OpenRouter Connect navigates the page.
- The `file` cache rule keeps a stricter policy for `/api/files/*`, and the document's headers never replace it. The container mounts the API before the static files, and `_headers` never touches a Worker response.
- The app sends no `Strict-Transport-Security`, because it cannot know how an Instance is reached. Whoever terminates TLS sets that header.
- `Referrer-Policy` is `same-origin`. It sends no `Referer` to another site, such as OpenRouter after the connect flow, and still sends `Origin` on a form posted to this origin, which `no-referrer` would turn into `Origin: null`.

`DOCUMENT_POLICY` holds each Content-Security-Policy directive. The reasons the code cannot show:

- `script-src` needs no `'unsafe-eval'`, because the Zod jitless module turns off the `new Function` probe that Zod 4 runs for its object parsers (Zod README, `jitless`). It stays the first import of the entry module, so it runs before any schema is built. Zod catches a blocked probe and falls back, so a later import shows only as `eval` violations in the browser console, which fail the smoke spec.
- `style-src` needs no `'unsafe-inline'`, because Vite writes the stylesheet to a file and React sets `style` through the CSSOM, which the directive does not govern.
- `font-src` carries `data:`, because Vite inlines one JetBrains Mono subset in the stylesheet.
- `img-src` needs only `'self'`. `Picture` renders an image that is not a stored file as a link (`isImageRouteOf`), and card images come from `fileRouteOf`.

## Settings and fonts

### Storage and the root

All twelve settings are one JSON object in `localStorage` under `STORAGE_KEY`. `readStored` checks each key on its own, so one bad value falls back alone. Each tab writes the whole object. A pick or Reset look builds that object from the stored one, and from the tab's own settings only when nothing readable is stored. So a tab never writes back a value that another tab replaced, even before its `storage` event arrives. `useSettings` takes the stored object again on each `storage` event for that key whose new value parses. A removal of the key, or `localStorage.clear()`, in another tab therefore changes nothing in this tab. It also reads the stored object once when it starts to listen, which covers a change made while the page loaded, and again on a `pageshow` from the back/forward cache. A Layout change from another tab closes the open Item (Layout change, below).

`html` carries the same `data-theme`, `data-style` and `data-layout` as the app root (the rows marked `onPage`), so the page canvas resolves the same `--bg` in every Layout and Theme. A blocking classic script (no `defer`, `async` or `type=module`) sets those attributes from the stored object before the first paint, so a stored Dark never draws a Light frame. The build emits it as the hashed file `/assets/theme-script-<hash>.js`, linked from `index.html`. The Content-Security-Policy then needs no inline-script hash and no `'unsafe-inline'` for scripts. The cost is one request before the first paint, which the immutable cache answers on every later load.

The browser frame colours are copies of the Library Style's page colour, because a meta tag and the manifest cannot read a custom property. `index.html`'s two `theme-color` tags hold the Light and Dark `--bg` as hex (`#f4f8f7`, `#0e1111`), and the manifest's `theme_color` and `background_color` hold the Light one. A change to the Library neutrals (`--nh`, `--nc`) or to the Light or Dark `--bg` updates these four values in the same change.

### Masthead panels

The Look panel and the Instance menu are each a `<dialog>` inside the app root and never a portal to `body`. The `data-*` rules of the root reach them that way, and the Look panel's own `data-font` keeps it in the default type pair. Both run on `usePanel` and `panel-dom`: opening moves focus to the checked choice or the first control. Escape and the sheet's backdrop close the panel and return focus to its button. A press outside closes it and leaves focus where the press put it, because returning focus to the button would take it from the field the owner pressed. A followed Instance menu link closes the menu too. The Instance menu is a disclosure of links and one button, not an ARIA `menu`, so Tab and the browser's own link keys work inside it.

- The Instance button reads "Instance" and never the address, so the row's width does not depend on the host. The address shows only in the opened menu (`signedInLine`).
- Every entry of the Instance menu is an `InternalLink`. From another screen, Agent tokens and Backup navigate to `/settings#tokens` and `/settings#backup`, and `useHashTarget` scrolls to the section and focuses its heading. On Settings, a `pushState` to the address the page already shows does not run it again, so the entry calls `revealSectionAfterRender` after the menu has closed. The section is the address's hash (`sectionOf`), and each section's `h2` has `tabIndex={-1}`. An entry for the screen on show carries `aria-current="page"`, and each entry has a `data-focus-key`, so focus stays on it when the width change swaps the menu between popover and sheet.
- `useMastheadPanels` is the one owner of which of the two panels is open, so at most one is. Its state is keyed on the route and on `inert`: a route change, or an Item covering the masthead, resets it, and the panel closes without taking focus. `Library` stays mounted across `/` and `/items/<id>`, so an open panel there would otherwise outlive the masthead's cover.
- A page takes focus on its heading when its data is ready, unless a panel is open (`PANEL_SELECTOR`), because the focus move would otherwise close the popover through its `focusout` watcher.
- A Reader that covers the screen (Page, and every Item under 760px) makes the masthead `inert`, and the Page Reader also hides it, so its controls are neither reached nor drawn under the Reader. A page has one `banner`, the masthead: `PageHead` is a `div`.

- Choice groups. Each single-choice group is a `radiogroup` of native radio inputs, each inside a `<label>` drawn as the segment or the swatch. The browser then gives each group one Tab stop and arrow-key choice, and the label shows the focus ring through `:has(:focus-visible)`.
- Form. From 760px the panel is a non-modal popover (`show()`). Under 760px it is a modal sheet (`showModal()`), because the browser then makes the rest of the page inert and puts the panel in the top layer above `::backdrop`.
- Open state. The panel keeps its open state, its focused control (`data-focus-key`) and the body's scroll position when the Reader place changes (the width crossing 760px, or Open items changed from the Look panel), so it stays open and shows again in the other form. `ReaderPane` holds that state (`useHeldPanelState`) above the subtree it swaps, because the Sheet's dialog closes before the panel's own cleanup runs and a closed dialog reads a scroll position of 0. The Reader's title does not take focus while the panel holds it (`panelHoldsFocus`).

### Fonts

The design tokens import no font host. Every face comes from a Fontsource package in the build, so a self-hosted Instance makes no third-party request, and the faces use `font-display: swap`.

- The entry module imports the faces of the default Font (Schibsted Grotesk and Commit Mono, also the Look panel's type pair), the IBM Plex pair, and Schibsted Grotesk as the wordmark's face, which no Font or Style changes. Every other family is a dynamic import from the style-faces table, and `useSettings` starts the selected faces in an effect after the first render. A face that fails to load leaves the fallback face in place and does not reload the page.
- `pnpm run check:faces`, run by the `design:check` task, fails the gate when a font stack starts with a family that the faces of its Style or Font do not provide, or when a row loads a face that no stack names. It also fails when the wordmark's stack (`--f-brand`) is declared anywhere but once in a top-level `:root` rule, so a Font or Style could change it, or starts with a family that the entry module does not load. Each mistake would show the fallback font with no error. The check covers no weights or italics.
- The wordmark keeps its width when its face arrives. Until Schibsted Grotesk loads, it draws in `Schibsted Grotesk Fallback`, a local Arial Bold or one of its metric twins, Liberation Sans Bold and Arimo Bold, with `size-adjust` and the ascent, descent and line-gap overrides set from Schibsted Grotesk at weight 600. The wordmark sets `text-rendering: geometricPrecision`, because Chromium on Linux otherwise hints the fallback to whole pixels and the widths differ by up to 3px at 24px. In Chromium 156 on Linux, with Liberation Sans Bold and the Schibsted Grotesk files blocked, the masthead wordmark measures 115.75px at 24px and 144.69px at 30px, the same as with the face loaded. A device with none of these fonts, such as an Android phone, draws `system-ui` first, and the wordmark changes width when the face arrives.
- The page preloads the Latin file of Schibsted Grotesk, the only file the wordmark needs. Vite rewrites a `<link href>` in the page source to the hashed asset address when the link names the file by a relative path into `node_modules` (Vite docs, Features, HTML); a bare package name stays as written. The Vite dev server does not rewrite it, so in development the preload fetches the page instead and the browser reports an unused preload.
- Fontsource's variable packages name their family with a `Variable` suffix (Fontsource docs, Variable fonts). Each font token names `'<Family> Variable'` first and the plain family as the fallback, and a family that has only static packages registers the plain name.
- Imports keep all package subsets, so saved text can use the supported scripts.

## Frame and widths

Every signed-in screen is a `.frame`: the masthead row, then the screen, which scrolls in its own panes. A page (Index, Log, Settings and the others) is `PageFrame`, which draws the masthead and a column of `--page-col` (880px), or `--page-settings` (1120px) on Settings, whose start edge is the wordmark's.

One frame serves every screen: `--frame-w`, the width cap `--grid-max` plus `--frame-pad` (`--s5`; `--s4` under 760px) at each side, centred. The masthead, the List's panes, the Grid's search row, its filters and its cards, and the pages' left edge all take it. `--grid-max` is the room of `--cols-max` (6) cards at `--card-min` (320px), the gaps between them (`--grid-gap`) and the grid's start rule (`--grid-rule`). In the Library Style, which has no gap and a 1px rule, that is 6 × 320 + 5 × 0 + 1 = 1,921px. A Style with a gap has 6 × 320 + 5 × 24 + 0 = 2,040px. The cards sit in `repeat(auto-fill, minmax(min(var(--card-min), 100%), 1fr))`, so a window narrower than the cap shows fewer columns and the cap stops a wider one at 6.

- `.frame` is a grid of four columns, `minmax(0, 1fr) minmax(0, --frame-w) minmax(0, 1fr) auto`, so the second column is the frame: as wide as the cap, or as wide as the window leaves, with the first and third columns sharing what remains and so centring it. The fourth column holds the room of a classic scrollbar: `.frame::after` is a box with `width: fit-content`, no height and `overflow: hidden; scrollbar-gutter: stable`, as wide as the gutter that the scrollers reserve and 0 where scrollbars take no room. No script measures it, so a change between classic and overlay scrollbars, or a zoom, lays the frame out at once.
- Every child of `.frame` spans all four columns. `.masthead` is a subgrid of them, with its row `.mh-row` in the second column, so its line and ground span the window while its content sits on the frame, `--frame-pad` inside. In List above 760px, `.lib` spans columns 2 to 4 and is at most `--frame-w` wide: it starts on the frame's left edge, and in a window narrower than the frame it reaches the window's end, where each pane's own scrollbar sits. In Grid, `.lib` is the scroller and `.bg` is as wide as the frame, centred. A page's `.pg` is the scroller, and `.pg-head` and `.pg-col` start at `max(0, (100% - --frame-w) / 2)` of its content width, the frame's left edge. `.lib` (Grid and under 760px), `.pg` and `.auth` set `scrollbar-gutter: stable`, so a short page and a long one, and a sign-in step and a taller one, reserve the same room. The List's panes, the Reader's slot and the Look panel do not.
- `scrollbar-gutter: stable` reserves the room of a classic scrollbar whether or not the box scrolls ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/scrollbar-gutter)). In Chromium 156 with scrollbars hidden (headless), it still reserves 15px while an `overflow: scroll` box measures 0, and a box with `width: 0` gets no gutter where `width: fit-content` gets 15px, measured on 2026-11-29. A column of the frame therefore carries the same two declarations as the scrollers, and `scrollbar-width: none` on the box and on `::after` leaves 0.
- Measured on 2026-11-29 in Chromium 156, Library Style, Light, 15 Items, with the 11 routes of the frame (the library in List and in Grid, an open Item in List, the Index, a Topic page, Highlights, Proposals, the Log, Import, Settings and the address `/settings/obsidian`, which opens Settings) at 1284px, 1680px, 2000px, 2560px and 3840px: the wordmark's left edge, the Instance button's right edge and the content's left edge are the same on all 11 routes of a width. With no room taken by a scrollbar they are 24px and 1260px at 1284px, 39.5px and 1960.5px at 2000px, 319.5px and 2240.5px at 2560px, and 959.5px and 2880.5px at 3840px. With a classic 15px scrollbar they are 24px and 1245px at 1284px, 32px and 1953px at 2000px, 312px and 2233px at 2560px, and 952px and 2873px at 3840px. Switching a classic scrollbar to none and back on a loaded page, with no resize, moved the three edges by 7.5px and 15px and back. The Grid's first card sits 1px inside its start rule. The grid has 5 columns at 1680px and 1920px and 6 at 2560px and 3840px.
- Under 1080px, Grid stacks the paste box above the search row, because the search field, the Layout toggle with its words and a paste box at its width do not fit one row at 760px.
- The masthead decides by room, not by a pixel width alone, whether its links stay in the bar (`useCompactMasthead`). It lays the row out with the links, and when the last control ends past the row's end padding it sets `data-compact` and the links go into the Menu. The check runs again on a resize of the row or of a part, on a change of an attribute of the app root (Font, Text size) and when a font finishes loading. Under 760px the bar is always compact. The Instance button holds both its word and the menu icon, which CSS switches on `data-compact`, so the measurement does not depend on the state it sets. With the browser's font at 16px, 20px and 24px, the right edge of the Instance or Menu button stays inside the window from 360px to 3840px.
- `LayoutToggle` shows the words List and Grid from 760px and the icons alone below it, each with the option's label as its name. Under 760px a CSS tooltip of the same word opens below the control on hover and on keyboard focus (`::before` bridges the gap, so the pointer can move onto it). Escape hides it (`useTipDismissal`, a capturing `keydown` listener, so it also runs while the search field has focus and stops the event), and the next pointer entry or focus on an option shows it again, because WCAG 1.4.13 asks for a way to dismiss content shown on hover or focus that stays hoverable and persistent. The toggle is also drawn while the library is empty or its first load failed, with the search field left out.
- In a Grid card and a List row, every byline part balances its lines (`text-wrap: balance`), so a name with a space does not leave one letter on its last line. A name with no space (an author handle or a Topic) also breaks in the middle (`word-break: break-all`, class `it-name`). With `overflow-wrap: anywhere` alone, Chromium breaks a 45-character name at 300px after 44 characters and leaves one, and `text-wrap: balance` does not balance a break that `overflow-wrap` makes.

## Screen chunks

The Settings, Import, Proposals and Log screens load through React `lazy` from one `LOADERS` table. A new lazy screen goes into `LOADERS`, which also lets the entry module start its chunk when the address names it, so a reload does not wait for the session answer first.

- One `ModuleBoundary` handles only failed module loads. It shows `Unreachable` with Try again, which reloads the page.
- Set the route and the session view only inside a transition (`useFlow` with `inTransition`). The current screen then stays until the next screen's chunk arrives, and an update outside a transition would hide it behind the fallback ([React, Suspense](https://react.dev/reference/react/Suspense)).
- The Vite config has two `codeSplitting` groups. `zod` holds Zod and its jitless module, so jitless is set before any schema is built. `shared` holds each module that two chunks share, because Rolldown's automatic splitting makes one common chunk per set of importers ([Rolldown, Automatic code splitting](https://rolldown.rs/in-depth/automatic-code-splitting)) and the entry loads all of them before first paint.
- After a change to these groups, run `pnpm build` and count the `modulepreload` links in the built `index.html`. Each one is a file that the first paint waits for.

## Read and write deadlines

`call()` is the only place the web app uses `fetch`. It gives every `GET` an abort deadline, `READ_DEADLINE_MS`, so a read that the Instance never answers ends in the screen's failed state with Retry or Try again and not in a loading state with no end.

A write needs a deadline of its own. Headless Chromium 156 kept a `POST` to a server that never answers pending for 420 s, when the measurement stopped. `post()`, `put()`, `patch()` and `del()` therefore take the deadline as a required argument, so the type checker refuses a write that names none. The argument is a value from the write-deadlines module, or `NO_DEADLINE`. Each value is the bound of what the route handler waits for plus a margin (`MARGIN_MS`, equal to `READ_DEADLINE_MS`), and the wait constants come from contract modules the server also reads, so a change there moves the deadline with it. [Jobs, leases and the schedule](jobs-leases-and-the-schedule.md) owns the server's deadlines. A write that only touches the database gets the margin alone (`DATABASE_WRITE_DEADLINE_MS`, 20 s), a Paste gets `PASTE_DEADLINE_MS`, and the Import batch gets `IMPORT_BATCH_DEADLINE_MS`.

The Import batch carries up to `IMPORT_BATCH_LINKS` links, which fit its deadline at the time of one short link (2 fetches, each at most `HOP_DEADLINE_MS`). `IMPORT_BATCH_PATIENCE_MS` is the longest legitimate wait of a batch (about 15 minutes), so no request deadline can sit above it. These values are arithmetic from their sources, not runs of 7 slow short links, and a short link with more hops, or a link that waits on the full `FETCH_DEADLINE_MS`, can still pass the deadline. The recovery below covers it. The route takes up to `BATCH_LINKS_MAX` (100) links, a limit chosen for the Worker's query and subrequest counts ([Data model outline](data-model-outline.md), Limit of 100 links), and a routine may send that many.

Only the Restore part uploads and the Restore start call use `NO_DEADLINE`, because a part's time depends on the owner's link.

### A deadline that runs out is not a failure

The work may still be running or may have landed. The screen reads the state from the server again and settles on the state of the operation that timed out.

- Accept is a database write. When its deadline runs out, the screen reads the Proposal (`GET /api/proposals/{id}`) up to `UNDECIDED_CHECKS` times, `POLL_MS` (3 s) apart, while the row stays pressed. A state of `accepting` shows the row as applying. A Proposal still `open` after the last read shows the failed state with Try again. A Proposal that is gone, `rejected` or `declined` after Accept, or a `not-current` answer, shows the already-decided note. A 503 `restoring` answer shows its note at once and makes none of these reads. Reject uses the same check, and the Proposals page polls applying rows silently until none is applying.
- Import batch. Before the first batch the run reads `GET /api/imports/{name}` once and compares the saved cursor with the position the screen saw. That position is the check for Start import, the cursor the last run saw for Continue, and the whole list for Import again. When the two differ, the run starts from the saved cursor, so a stale screen sends no link that another tab or routine already sent. When the saved cursor already covers the whole list, the run sends nothing and the screen shows the list as already imported, as the check does. Import again starts from the first link only while the saved cursor still says the whole list was imported. Before each batch the run reads `cursor` and `updatedAt` again and expects the cursor it wrote last, or the one it read first. Another cursor means a second tab or routine moved it, so the run ends as `stopped` at the saved position, and Continue resumes from there. The request carries the cursor it read as `import.previous` and that cursor's `updatedAt` as `import.previousUpdatedAt`. So `saveImport` moves the saved cursor only while the stored cursor and its `updatedAt` are the ones the run read. A batch still running when the run ends cannot move the cursor back over a later one. This holds after Import again brings the cursor back to the value the batch read. The answer of each batch holds the cursor the Instance stores. When it is not the cursor the batch sent, another tab or routine moved it, and the run ends as `stopped` at the stored position, as it does when the read before a batch finds another cursor. Two tabs that press Start at the same moment read the same cursor. A batch of one tab can then find the cursor that the other tab moved, and that tab ends as `stopped`. The cursor never moves back, and a link that both tabs send is found in the library, kept as it is and counted as known.
- Landing check. When the request reaches its deadline, `batchLanding` reads the state again, `POLL_MS` after each read ends, until the batch counts as saved: the cursor reaches the batch's end and `updatedAt` is newer than the value read before this attempt, so a cursor that an earlier run left does not count. The wait ends when:
  - the owner presses Stop (an `AbortSignal` ends the pause and the read together, and one last read still counts a batch that landed),
  - `CURSOR_READ_FAILURES_MAX` (3) reads in a row fail, which ends the run as `network`,
  - `IMPORT_BATCH_PATIENCE_MS` passes, which ends it as `unconfirmed`, the failed state that says the Instance did not confirm the batch, with Continue. Continue reads the saved cursor first, so it skips the batch when it landed after all and sends it again when it did not. The loop checks this bound once per iteration, so the run can end up to about 43 s later (`READ_DEADLINE_MS` plus `POLL_MS` plus `READ_DEADLINE_MS`).
- Counts. A batch that landed after its deadline adds nothing to the counts, because only the answer carries them. The run keeps the number of those links in `Progress.uncounted`, and the screen shows `uncountedLabel` under the counts note.

### What a failed state after a write means

The Instance may have stored the change, may not have, or may have stopped half way. On the container the handler keeps running after the browser ends the request. On Cloudflare the request's work may be canceled when the client disconnects ([Workers limits, Duration](https://developers.cloudflare.com/workers/platform/limits/)), and the Worker passes nothing to `ctx.waitUntil()`, so a handler still running at the deadline can stop before its last write.

Two kinds of request read the request's signal and stop on a disconnect instead. The Settings verify and test routes (AI Verify, Grok Bot Test, and the GitHub, Vault mirror and Reddit account Verify) pass the signal to their upstream request. An MCP request's transport closes on a disconnect. Its `add` tool passes no signal to the save, so on the container the save runs to its end, and on Cloudflare the save can be canceled as above. On Cloudflare, `request.signal` aborts on a client disconnect only for a compatibility date of 2026-11-17 or later or with the `enable_request_signal` flag ([Workers, Request](https://developers.cloudflare.com/workers/runtime-apis/request/)). The Worker's configuration sets the compatibility date 2026-11-19, so it needs no flag. The abort on a deployed Worker is not verified ([Open items and unverified claims](open-items-and-unverified-claims.md), Deploy and update on Cloudflare).

A read-state write and a token budget save send an absolute value, so one that timed out can still land after a later one and leave the stored value different from the screen until the next read. That needs an Instance that holds one request for more than 20 s and answers the next one first. Every other caller treats any rejection as its screen's failed state with the action offered again. [Changing code](../agents/changing-code.md) says how a repeated write accepts the answer of its first try.

### A write that a Restore holds

A write that a Restore holds off answers 503 with `code: "restoring"` ([Export, backup and restore](export-backup-and-restore.md)). `unlessRestoring` is the one reader of that answer. `callUnlessRestoring` wraps `callOk` for a write, and `postBatch` and `sendAccept` call `unlessRestoring` on the response of `call`. It reads a clone of the body, so a 503 without that code keeps its body, and `callUnlessRestoring` throws the same unexpected-status error as `callOk` for it. A refused write returns `RESTORING`, the one marker that every held write carries in its own result type. `isRestoring` reads its `kind`. A caller whose result has one `kind` per variant switches on it with a `const exhaustive: never` default, so a new variant fails the type check; `useSaveOnPick` takes a view or the marker and reads it with `isRestoring`.

Each caller maps the marker to a text of its own, never to its generic failure text, and none of them reads the page again, because nothing changed. A Restore holds the library while it runs, after it failed and gave up, and again from Resume until it finishes, so each text says that pressing again works once the restore has finished or been cancelled in Backup, and names only the control on screen.

- `saveLink` and `regenerateDigest` give the `restoring` notice. The Paste card shows it with the detail for its press: a Paste or a Try again in the list. Try again in the Reader does not use the Paste card, which sits in the list column, `inert` while the Reader covers it. The Reader's `Note` calls the save itself, holds the answer of its own press in its state, and shows a failure beside its button; the Reader is keyed by Item, so the answer goes with the Item.
- `retryTopicOverview`: `useWriteOverview` keeps the `Overview` that was on screen when the refusal came, and the note shows only while the page holds that same overview, so it never sits beside a pending or a written one.
- `sendAccept`: the `restoring` state of a Proposals row, shown beside the row's buttons.
- `verifyAi` and `saveAiSettings`: the result line of the AI section.
- `saveRedditSettings`: `useSaveOnPick` shows its `restoring` text.
- `keepHighlight`: the Highlight failure line, with the selection and the Keep panel put back. `putNote`: the `restoring` attempt of `noteReducer`, which keeps the draft in the field and goes back to idle when the draft is back to the saved note.
- `postBatch`: the Import run ends with the `restoring` ending.

The server holds no other write the web app sends. Reject, delete, Read state, the X reader choice, and the account, integration, Export and Restore calls read no such answer.

## Library list

### Pages and the cursor

`GET /api/items` answers at most `PAGE_SIZE` (50) Items and `next`, the cursor of the page after, so a page is bounded whatever the library holds. A single read of a large library could cross D1's 50 MB result cap (about 100,000 Items at the 503 bytes one Item answered in a measured library of 3,000 Items; a guess, because the cap counts D1's rows, which the JSON only approximates).

The cursor is `<saved date>.<Item id>`, and it names a position and not a record.

- The id breaks a tie between Items saved in the same millisecond, so a page edge inside such a run neither repeats nor skips an Item.
- The Item id is never reused and `saved_at` is written once at insert. A delete, a refresh, a Digest or a Read state change between two reads therefore moves no later page, an Item saved after the first read is newer than every cursor, and a cursor survives the deletion of the Item it names. A Restore keeps every id and `saved_at`, so an old cursor names the same position afterwards.
- A cursor the server did not give is accepted when its two numbers are safe integers. Any other cursor is a 400.
- The counts (`countQueries`) run in the batch of a read with no cursor only, because each scans the whole `items` table. They cover the whole library, so the filter pane and the header stay true while the rows come in pages.

### Pages in the browser

`ListState` keeps the pages the browser has read, and `items` is always the newest-first start of the library for the filters in `query`. A late answer from an older generation of reads is dropped, so a write that asks for a reload never meets stale rows. Each generation holds one abort signal from the screen's ticket (`useTicket`). A new generation aborts it, which drops the late answer and cancels that generation's requests, so each key of a search cancels the read of the text before it. The signal is a required argument of every list read, so the type checker refuses a read that names none. The Highlights, Proposals, Index and Log pages and the Topic page follow the same rule for their first read, Load more and reload, and leaving a page aborts its open reads. The abort ends the browser's side, and an answer that still arrives is dropped. Whether the handler still runs depends on the install target, as [What a failed state after a write means](#what-a-failed-state-after-a-write-means) says ([measurement](decisions-and-evidence.md#aborted-list-reads)). A reload reads the first page and then the pages after it until it passes the last row the list had loaded, and replaces the rows by Item id, so the owner keeps their place. A new Item is placed by its saved date and id, and not at all when it belongs to a page not yet read. An Item absent from the loaded list is read through `GET /api/items/:id/status` and kept apart, so opening it needs no intervening pages. The Highlights, Proposals, Index and Log pages read through `usePagedRead`. Its `refresh` reads the first page and the pages after it until they cover the rows on screen. Its `retry` reads only the first page again and keeps the rows on screen until that read answers; the Proposals page calls it after an Accept or Reject. While `retry` runs, Load more shows as unavailable and a press starts no read. A new ticket would abort `retry`, and the next page would join the rows from before it.

A Paste of a link the library already holds opens its Item at `/items/<id>`, as does a known-link share that arrives at `/?refreshed=<id>`. A new-link share at `/?saved=<id>` keeps the library and its paste card.

### Item polling

The library reads `GET /api/items/:id/status` for each `processing` Item (`useItemPolling`): the first 10 reads of an Item once a second, then every 5 seconds. The app has no websocket, so both targets serve it the same way.

- Reads of one Item never overlap, and the read count belongs to the Item, so a new `processing` Item does not start the others' reads over.
- An Item whose `wait` names a `retryAt` is read next at `retryAt`, at most 60 seconds ahead (the sweep period, a chosen bound).
- A 404 means the Item was deleted elsewhere, so the library drops it and never reads that id again. A hidden tab makes no reads.

### Writes from the list

- A failed list read, including a reload after a write, shows the load error with Try again (`useListRead`), so the owner never reads stale rows silently.
- Read state writes go one after another for each Item. A press computes its wanted state from the last wanted state still in flight, so two presses of `m` before the first answer send `read` and then `unread`, and the older answer cannot be the last one applied. The Read state each write answers goes into the list's row as soon as the answer arrives, and only that field changes. The list then reloads after every successful write. A press after the answer reads the new state, even while that reload runs. `PUT /api/items/:id/read-state` changes no other column, and a Paste refresh and the Digest job never write it.
- Attention never steals focus: an attention that asks for focus waits for its row only while the rows on screen were read for other filters than the ones in use, and once the rows match the filters and none is the row, it is dropped, so a row that appears later never takes focus from the owner (`useOpenItem`).

### Cold load

Rows and the Reader appear when their data arrives, and the page accepts reflow when a font face arrives so the saved text does not wait for fonts. Every visit starts with the list-loading layout, and an empty library switches to the empty layout after the read, because no previous list state is stored. The Reader head stays inert, out of flow and at opacity 0 while Item data or its Markdown chunk is pending, and `useFocusMoved` keeps a late Reader response from taking focus after the owner chooses another control.

## Reader

### Places

`data-reader` on the app root is `pane`, `page` or `sheet`. Under 760 px it is always `page`, and in List the Reader then covers the screen, the list column is `inert`, focus moves to the Reader's title, and the back control returns focus to the row.

- Sheet is a modal `<dialog>` that holds the Reader's slot and the Previous and Next buttons, because only a descendant of the dialog sits in the top layer above its `::backdrop`.
- Closing goes through the address like every other close, so Escape, the back gesture (`cancel`) and Close all end in `/`. Opening an Item pushes a history entry that records the path it came from, and j, k, Previous and Next from an open Item replace the entry. A close goes back one entry when that path was the library, and replaces the address with `/` for an Item reached directly, so browser Back never reopens a closed Item. Two fast closes go back one entry, because `history.state` keeps the old `from` until the first Back lands. `leave` holds the conditions.
- Layout change. A change of Layout clears the open Item in the same event (`onLayoutChange`). From the Layout toggle, List opens its first unread Item on its own and, in Grid, that Item would cover the grid the owner just switched to. From another tab, the open Item was opened for the old Layout, as a List pane or a Grid page or sheet, so the tab returns to the library in the new Layout.
- Paste card in Grid. From 760 px the card floats under the header, as [the design system](../../DESIGN.md) (Elevation & Depth) says. A card in the page flow would move every card down and back up on each Paste.

### Motion

A covering Reader (Grid Sheet, Grid Page and every layout under 760 px) grows from its card and runs back into it through React's `<ViewTransition>` ([React, ViewTransition](https://react.dev/reference/react/ViewTransition)). React starts the view transition itself when a transition commits, so the route writes stay inside `startTransition` and need no motion state of their own.

- React pairs two named boundaries only when one unmounts and one with the same name mounts in the same commit. Two mounted boundaries with one name get a development error, and the browser then skips the transition.
- `SharedItem` names the boundary per Item. It wraps the covering Reader slot, keyed by the Item, and one listed card: the card the Reader opens from or last showed. No card is wrapped while an Item is open.
- An open wraps its card in an urgent update before the route write commits. The route write then removes the card's boundary as the slot's mounts, and a close mounts the card's boundary again as the slot's unmounts.
- A step with j, k, Previous or Next swaps the keyed slot while no card carries a name, so nothing pairs and the Reader stays still. A step reads the open Item from the address, so a press that comes before the previous step commits moves on from the Item that step asked for. Escape and the arrow keys read the address too, so an Escape right after a click closes the Item the click opened.
- React animates only the named boundaries and hides the page's own snapshot (it animates `::view-transition-group(root)` to opacity 0 and turns off its pointer events). The page behind the card changes at once while the card moves. It takes no input while a covering Reader is open, and Page hides it.
- React skips view transitions that start inside a `popstate` event ([React, ViewTransition](https://react.dev/reference/react/ViewTransition), Building View Transition enabled routers). The route sets the path from `popstate` in a later task, so a browser Back that closes the Reader runs it back into its card too.
- Under reduced motion the view transition still starts, and a `prefers-reduced-motion: reduce` rule turns off every view-transition animation. In the List pane nothing is wrapped.
- Two opens before the first commits leave one history entry: `openItem` replaces an address that is already an Item the screen has not shown yet.
- View transitions and `view-transition-class` are Baseline Newly available since 2025-10-14 ([MDN, View Transition API](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API)). Without the API React commits at once with no motion. Safari 18.0 and 18.1 have view transitions but not the class, so they drop the `.lib-item` rule and run the browser's default duration in place of `--dur-move`.

### Loading and staleness

When `useItemDetail` fails to read `GET /api/items/:id` again and the Reader still holds an answer for the same Item, it keeps the body and marks the copy `earlier`. The Reader then shows `READER_STALE` and Try again above the Summary, so the header (from the list) and a body from an earlier read are never shown as one current Item.

- Try again on that line marks the copy `rereading` and keeps the body. The button keeps its label and takes the disabled look with `aria-busy`, and a press while the read runs does nothing, so no second read starts and no answer is dropped.
- A read that fails again marks the copy `earlier` again, and the Reader announces `READER_STALE` once more, so the owner hears that the press failed.
- Try again on the failed line, which holds no body, shows the loading state.
- A read that answers 404 means the Item is gone. The Reader drops it from the list (`forget`, as the status poll does for a gone Item), the address then finds no Item, and the screen returns to the library, as it does for any address of a deleted Item.

### Reading place

The Reader restores its reading place once, after its text and `document.fonts.ready` settle. `READ_DEADLINE_MS` bounds the wait, so a font that never answers cannot prevent restoration, and the text renders while the restore waits. The Reader scrolls its slot to the top when the Item opens. From then on it records whether the owner scrolled. Input a person makes (`wheel`, `touchmove`, a scroll key pressed while focus is inside the slot, or a press on the slot's own scrollbar) arms the record. The record counts the owner's scroll when the slot's `scrollTop` differs from its value at the previous `scroll` event of the slot, in a `scroll` event or when the restore or the close reads it before that event arrives. The comparison uses the last `scroll` event and not the moment of the input, because a `wheel` or `touchmove` listener is passive and the compositor can scroll the slot before the listener runs. Space on a button or a key in a text field arms the record but scrolls nothing, so `scrollTop` stays at its last value and nothing counts. A scroll the browser made to a focused control before the record was armed counts neither, because it moved the last value without an input. Home after such a scroll counts, also when it jumps to 0. The record stays armed, so a later scroll the browser makes alone, such as one to a focused control after a key that scrolled nothing, counts. The `scroll` event that the browser queues for the Reader's own reset arrives before any input arms the record, so it never counts, and the restore stops listening before it scrolls. The restore runs unless, after an input armed the record, the slot's `scrollTop` moved from its value at the previous `scroll` event, so a reader who started to scroll keeps that position, even after scrolling back to the top. A reader who scrolled and closes the Reader or opens another Item during the wait has that place saved, and one who did not scroll keeps the saved place.

A reading place lives in `sessionStorage`, so each tab keeps its own. The tab keeps the last `PLACES_MAX` places it saved (a chosen bound), ordered by their last save, and drops the oldest first. The stored value names the database (`GET /api/session`) and holds a list of pairs of Item id and place, and a read under another database finds no place. The read also accepts a list of pairs alone or an object keyed by Item id, the forms earlier builds wrote, as places of the current database, so a tab that is still open keeps its places across an update. Those converted places have no save order and sit ordered by Item id until the next save. It holds the block index, the fraction and the offset, and the first 80 characters of the block's text with white space collapsed. Restoring uses the block at that index only when its text still starts with the saved text. Otherwise it scrolls to the first block that does, and when none does the Reader stays at the top. A refresh, a new Digest or a different comment selection that adds or removes blocks therefore never lands the owner on unrelated text.

The place anchors on `.md > *`, so a Kept comment's blocks are anchors like the post's. A block with no visible part, or whose visible part is above the reading edge, is never chosen as the anchor, and a saved anchor whose point is clipped on return scrolls to its comment's fold box.

Once the Reader watches the slot, it saves the place `SAVE_DELAY_MS` after the last `scroll` event of the slot. It watches after the restore, or at once when the address points at a Highlight or the Note of the Item. It also saves on `pagehide`, when the Reader closes and when another Item opens. Every save measures the slot with `anchorAt` at the moment it runs. The save while reading and the save at the close therefore store the same place for the same scroll position. They differ when the slot or its layout changed between them, and the close then keeps the place the screen showed when it closed.

On the page Reader in Chromium, focus that reaches a control of the sticky Reader bar scrolls the slot up by half its height. The measured cases are `focus()` on the back control, Shift+Tab from the Reader's title, and the return of focus to the Look button after Escape closes Look settings. The control sits inside the slot's `scroll-padding-top`: with that padding at 0, nothing moves. Playwright's `click` moves the slot the same way, because its first attempt scrolls the target into view before it presses. A mouse press, a touch tap and an Escape that closes the Reader move nothing ([measurement](decisions-and-evidence.md#reading-place-at-a-close)).

### Post text renderer

The renderer is `react-markdown` with `GFM_PLUGINS`, loaded as its own chunk (`PostText`) next to a shared chunk that holds the Markdown parser both the renderer and the text projection use. `postTextReady()` starts the import the first time a Reader renders and caches whether it loaded, so the sign-in screen and an empty library never download it.

- It builds React elements and drops raw HTML by default, so the app has no `dangerouslySetInnerHTML` and no sanitizer of its own.
- `urlTransform` keeps only `http`, `https`, `mailto` and `#` links, and `readerUrl` also lets the file-route paths of stored images through.
- An image shows as an `img` only for a stored file of the open Article (see Showing images in the [Data model outline](data-model-outline.md)), and as a link otherwise.

The Reader waits for the chunk with `use()` only when `drawsMarkdown` says the Item draws Markdown: post text, or a comment the comment tree shows. An Item with neither, such as a Link-only Item or a thread whose shown comments are all Context stubs, opens without it. The lazy renderer shares the same import promise. When the chunk does not load, the Reader that needs it shows its failed notice, and its Try again reloads the page, which is what Vite documents for a failed dynamic import ([Vite, Load Error Handling](https://vite.dev/guide/build#load-error-handling)). A retried `import()` is not enough: in headless Chromium (2026-11-09) a second `import()` of a chunk whose first request failed sent no new request, and after a deploy only new HTML names the new chunk. Not verified: Firefox, WebKit, browsers that ship the HTML Standard change that stopped caching HTTP error answers in the module map ([whatwg/html#6768](https://github.com/whatwg/html/issues/6768)), and a chunk that is missing after a deploy.

### Comments

- `standingOf` and `countOf` are the one definition of the count and its label. `viewOf` builds the section line from them, `commentCountOf` builds the row and the bar button, and the row's columns (`COMMENT_COUNT_COLUMNS`) hold the raw counts.
- Replies nest as lists inside their parent's list item (the WAI nested-list pattern), because the section is read top to bottom and holds links and buttons. The ARIA `tree` role is for a widget with arrow-key selection.
- A folded body stays in the accessibility tree so its preview is read. Keyboard focus (`:focus-visible`) landing in it opens the comment, so a link below the preview never takes focus while `aria-expanded` says false.
- The bar's Comments button has three forms (full, `N of M`, `N`) that `fitBar` switches with the other parts. On a phone the last two steps first narrow the gap between the actions (`.rd-bar.tight`), because six 44 px controls need it below 332 px. They then show only the number, without icon or side padding (`.rd-cm.digits`), because a Kept count can reach 2,000 (`KEPT_COMMENTS_MAX`) and `1,000` needs 35 px at the default size, which only the 44 px control without padding holds at 320 px.
- A press of the button while the Reader still loads waits for the heading to render and then jumps. A later press replaces that wait, and any focus move before the heading renders, or a load that ends without a Comments section, drops it.

## Live regions

A live region that is inserted together with its text is not reliably announced. A region that reports the result of a press or of a read the owner can try again therefore mounts empty first, and an empty alert takes no space (`[role="alert"]:empty`).

- Paste box. It mounts a polite `<output>` and an empty `role="alert"` element before any status arrives and writes every status into one of them. The card has no live role. While a Reader Sheet covers the paste box, its status goes through `FieldAnnouncer`, and `useFieldAnnouncementsIn` mounts that region inside the Sheet, because a modal dialog makes regions outside it inert. The Added, refreshed and failure cards close themselves 6 s after they show, held while the pointer or focus is inside.
- Counts. The count lines of the Library list and the Highlights page have no live role, because their search text changes on every key. `SettledAnnouncement` reads the settled count instead, after `ANNOUNCE_SETTLE_MS` (500 ms, a chosen bound), once the answer matches the current search and filters. While the Reader covers the list column, it follows the count silently, so closing the Reader does not replay it.
- Reader. Its announcer (`useAnnouncement`) stays separate, because marking an Item read changes the count, and a shared region would replace "Marked as read" with that count.
- Notes after a press or a failed read. The Proposals row (`Actions`), the Note box, the Topic overview, the Reader's failed and stale lines (`ReaderNotices`), the failure of a Keep or Remove of a Highlight, the failed Load more of the Library list and the Retry notice of every list screen (`RetryNotice`) keep their `role="alert"` element or `<output>` mounted and empty, and fill it when the text arrives. `[role="alert"]:empty` and `output:empty` leave the layout, so an empty region adds no gap. In Grid, `RetryNotice` marks its region `notice-slot`, which spans every column of the card grid. `AlertRegion` and `StatusRegion` draw the note and the Retry button of the Reader's two lines, the Topic overview and the failure of a Keep or Remove of a Highlight, and hold the button inside the region, so a screen reader reads the button's name with the note.
- Regions that mount with their text. A region that is the first content of a screen or a pane mounts with it: the Reader's loading line, the loading label of a list, the sign-in and Setup notices, the OpenRouter notice and the Import summary. The first Reader of a page load can mount after its read failed, when the text renderer chunk is still loading, and then shows the failed line with its text.
- Forms. `FieldAnnouncer` mounts one polite region for the whole app. A required field the owner leaves empty is read there once after `ANNOUNCE_SETTLE_MS`, and the line is retracted when the field is filled or unmounts.

## Settings page

### Load

`useSettingsLoad` reads the data of every section together, the Obsidian section's included. `SettingsPage` shows a ghost placeholder under the page heading until every read has answered or failed, then mounts every section once, each taking its first answer as a prop. A section's loaded height depends on the answer (the URL help shows only on the Worker, a Provider decides how many fields show, a missing sealing key adds a note, the token list grows with its rows, a failed read shows an alert), and a placeholder sized by a guess would still move the sections below it. A read past `READ_DEADLINE_MS` counts as failed for that visit, and its late answer is ignored.

`useHashTarget` scrolls the page to the section named by the hash once its sections have loaded, and again once the Restore block has its status. It moves focus to that section's heading unless focus is already on another control. The address `/settings/obsidian` is an alias: `pathOf` and `currentPath` answer `/settings` for it, `sectionOf` answers `obsidian`, and `useHashTarget` rewrites the address to `/settings#obsidian` with `replaceState` after it revealed the section, so a reload or a copied link keeps the section.

### Rail and sections

`SettingsSections` draws the sections from one list of parts, and the rail (`SettingsRail`) reads the same list for its links, so the order lives in one place. A section is a `SettingsSection`: a head (the `h2` and its description) and a body (the controls), side by side from `--bp-medium` up. `LoadedSection` draws every section that reads its own view, and `introWhen` lets a section choose its description from the view it loaded, as the Obsidian section does for the container.

- `useSectionInView` marks the section in view. A section is current when its top is above a reading line 20% down the scrolling page, and the last section is current at the end of the page. The last section keeps a minimum height of one screen, so a short last section can still be scrolled to the top. The check runs in a frame after a scroll or a resize. The repository keeps this script instead of `scroll-target-group` and `:target-current`, which only Chromium 140 and later supports ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/:target-current)).
- The rail is one `nav` with one list. Above `--bp-narrow` the list is the rail. Under it, the list is a panel that `useJumpMenu` opens from the "Jump to section" button (`aria-expanded` and `aria-controls`); Escape closes it and returns focus to the button, and a press outside closes it. A link follows its hash natively and moves focus to the section's heading in the next frame. The pinned button takes the page's `scroll-padding-top`, so a section never starts under it.
- `Command` draws a copyable command with `useCopyText`, which the token reveal shares: `Copied` goes to a hidden `output`, and a blocked write selects the text (the command's, or the token field's) and shows a line. `Command` splits its text at `<name>` parts and draws each as a `cmd-ph` span.

### Refusals

`useActionFlow` takes one fallback text per action, so a press that fails without a known reason names the button pressed. A Save or Connect button with nothing to act on, and a Verify or Test button that has no help line, keeps `aria-disabled` and still takes the press. `useAction` gets an `Unavailable` text, and a `refuse` event shows it in the section's result line without starting a request and without touching a request already running. A blocked submit button carries `formNoValidate`, so a required empty field does not hide the reason. `SettingsResult` keeps its `<output>` and `role="alert"` elements mounted and empty, and keys the text by press, so a repeated refusal is announced again.

While nothing is saved, the Verify and Test button of the AI, GitHub token, Grok Bot and Reddit account sections stays unavailable, and `SettingsActions` shows the reason as a help line tied to the button with `aria-describedby`, so it is read before any press. The Remove or Disconnect button of the GitHub token, Grok Bot, Reddit account and Obsidian sections does the same while nothing is saved, and the Obsidian section shows that reason in the help line instead of its status line. A row draws one help line for each different reason and ties each button to its own, so Verify and Remove can show two reasons together, and equal reasons show once. A button blocked for the reason a help line states, such as Save in the Obsidian section when the Instance has no sealing key, is tied to it too. A Verify, Test, Remove or Disconnect button with a help line takes no press. A Save button with a help line still submits the form, and the refusal also shows in the result line. For every other blocked reason, such as an unreadable saved value, the press stays refused with the reason in the result line.

### GitHub token section

The section's three steps carry one link that opens GitHub's new fine-grained token page already filled in, as [GitHub token](../guides/github-token.md) describes. The link omits `target_name`, which has a known bug ([community discussion 188111](https://github.com/orgs/community/discussions/188111)). The buttons are named Save token, Verify token and Remove token, because the AI section's Save and Verify share the page and every control needs its own name.

### Reddit account section

For the states `none`, `expired` and `unreadable`, the Extension button leads the section as the primary action, above the paste field, whose lead line says pasting is the other way. Disconnect is allowed for `missing`, because the route needs no key. The status line of `none` and `expired` follows the archive fill choice of the section above, which `RedditSections` passes down through `ArchiveFillContext`, and while that setting failed to load it names the archive fill only as a condition, Reddit archive fill On, and states no outcome. The relay module posts one message with a new id to its own window and waits 3 s for the Extension's content script to say it works, then up to 35 s for the new state. The protocol is in [Extension and Threadsift bot](extension-and-threadsift-bot.md), Connect Reddit.

### Backup section

`useBackup` polls running exports through the shared `usePolling`. One `<output className="bk-state">` stays mounted in every state and only changes its text. A running export shows no percentage, because the total is unknown while it runs.

`GET /api/export` returns only `gave-up` and `list-changed` as failures (`SHOWN_EXPORT_FAILURES`). The web app has no text for `cancelled` and `replaced`, because `exportStatus` answers `none` for both. Start export tolerates a 409 (another tab started one), Delete export tolerates a 404, and each reads the state again as its own step. A 503 `restoring` from Start export shows `EXPORT_TEXT.startRestoring` and reads the Restore status once. The Restore block polls only while its own view runs. Without that read, a tab opened before another tab started the Restore would show neither Resume restore nor Cancel restore, which the text names. `BackupForm` holds the Restore state, so both blocks read the same one. A read that fails after a press that succeeded shows `EXPORT_TEXT.loadFailed` in the result line, so a successful press never shows the failure line of the button pressed.

### Restore block

`RestoreBlock` reads `GET /api/restore` itself, because the Export state and the Restore state are two reads. [Export, backup and restore](export-backup-and-restore.md) owns the server's behaviour.

- Upload. The block cuts the chosen file into parts of the size the server answers and sends them one after another, with one attempt each and no client deadline. After a reload, choosing the same file (the same size and, when this browser stored it under the same database, the same name and modified time) sends the missing parts only, and another file is refused with its own text.
- Refusals. A refusal of the zip arrives as the `failed` state with its code, so its text shows while the page polls and after a reload. A part or the start that the Instance refuses with `not-uploading` (another tab cancelled or started the Restore) shows that code's text. An `other-release` failure whose status has `holdsLibrary` true has its own text, because a deploy moved the Instance to a newer migration after the check and the library stays held until the owner cancels. The status carries no tally, so that text does not say whether records were restored. `heldRefusalLabel` chooses the text of a held failure for each refusal code.
- Buttons. Cancel shows while the upload waits, while the Restore runs and after it failed. Resume shows after a `gave-up` failure with every part stored. While a cancel runs, the page shows the removal line and no button, and a cancel that failed 3 times offers Cancel again.
- Picker. `offersPicker` shows the file picker only while the library is empty and the Restore is not running or cancelling, and not after a failure whose status has `holdsLibrary`, because `POST /api/restore` refuses a second upload while that run holds the library.
- A finished Restore adds a line with the number of files the zip lacked when it is above 0. A stored picture that fails to load shows a link to the image's original web address when the Item holds one.

The texts come from the copy script ([Changing code](../agents/changing-code.md), Interface text).

## The Import screen

The browser reads the pasted text or the chosen `.csv` or `.txt` file, so the Instance receives only links.

- `parseImportList` keeps every character of a URL that stands alone in a line or field, so `https://en.wikipedia.org/wiki/SQLite_(database)` stays whole. Only a line with other words around its address drops trailing punctuation.
- `runImport` sends batches of at most `IMPORT_BATCH_LINKS` links that also fit the 64 KiB body limit of `POST /api/items/batch` (`nextBatch`). The cursor counts links done, so a failed call stops at the last saved cursor and Continue sends from there. A batch whose request reaches `IMPORT_BATCH_DEADLINE_MS` is read from the saved cursor again, as Read and write deadlines describes, and a recovered batch counts as saved only when its own write moved the cursor.
- A file read that finishes after newer input or a started run is dropped (`useImportInput`). The list input stays read-only during a run, and Stop aborts its wait (`useImportRun`).
- The Import name needs `crypto.subtle`, which browsers offer only in secure contexts. The `__Host-` session cookie already limits the signed-in app to HTTPS or `localhost`.
- The plan Provider notice reads `GET /api/settings/ai`, which can wait up to 15 s for the `claude auth status` probe. It sits below the run controls, where its late arrival moves nothing, and it never blocks the run.

## Installable app and share arrivals

- Installable app. The app has no service worker. Chromium 156's installability code has no service-worker requirement, web.dev's Install criteria list none, and a `POST` share target that the server handles needs none. A service worker would only add offline handling, which the app does not offer. The share route runs on both targets, so `/share` is in the Worker's `run_worker_first`. The icons are the brand's ([the design system](../../DESIGN.md), Brand Brief, Quarto). After a change to the icon source in the design system, `pnpm run build:icons` writes the favicon, the manifest's icons, the Apple touch icon and the Extension's icons again; it renders them in Chromium through Playwright, so the files stay in the repository and neither build draws them. Running it is a manual step after each edit of the icon source, and no check compares the committed icons with the source, because the generator needs Chromium, which the CI `check` job does not install.
- Share arrivals. `App` reads the address once and removes the query with `history.replaceState`, so a reload or Back never repeats it. The arrival (`?link=` with a notice, or `?saved=`) stays until the owner edits the box or a save succeeds, so a wrong password, a sign-out and a second sign-in keep the link and write nothing. A save that starts does not release it, because a save that ends in a sign-in screen unmounts the paste box and the link must come back after sign-in. The address only selects what to show and never saves, so a forged address writes nothing.
