# Web app

The app has no server rendering, because one owner behind a login gains nothing from it.

## Delivery

Vite 8 targets Chrome and Edge 111 by default. Lightning CSS would lower `:dir(rtl)` to language selectors, which miss Arabic in an English-language document, so the build excludes `Features.DirSelector`. Chrome and Edge 111 to 119 ignore the rule, so punctuation in inline code and literal addresses can reorder in right-to-left prose there. Both engines support the selector from 120. [Vite build targets](https://vite.dev/config/build-options.html#build-target), [MDN compatibility data](https://github.com/mdn/browser-compat-data/blob/main/css/selectors/dir.json), [Lightning CSS selector lowering](https://lightningcss.dev/transpilation.html#dir-selector).

### Static files

- Workers' `single-page-application` mode answers every unmatched path with `index.html` and `200` (Workers docs, Static Assets, Single Page Application, Configuration). A missing `/assets/x.js` would then get HTML. So the Worker leaves `not_found_handling` unset and serves `/` itself.
- Hono's `context.req.path` decodes `%2E` to `.`, which would turn the page of a dotted Topic such as `/topics/node.js` into a 404. The container therefore reads the pathname of `new URL(context.req.url)`.

### Caching and headers

- A `_headers` rule with a splat would put the page policy on every asset too, because the rules of `_headers` add up. The page rule sits under `/` only. It still covers every page address, because the Worker answers a page path with `ASSETS.fetch` of `/`.
- On the Worker, the manifest and icons get no `nosniff`, while the container sends it on every static file.
- `Cross-Origin-Opener-Policy` is `same-origin-allow-popups`, because OpenRouter Connect navigates the page.
- The app sends no `Strict-Transport-Security`, because it cannot know how an Instance is reached. Whoever terminates TLS sets that header.
- `Referrer-Policy` is `same-origin`, because `no-referrer` would turn `Origin` into `null` on a form posted to this origin.
- `script-src` needs no `'unsafe-eval'`, because the Zod jitless module turns off the `new Function` probe that Zod 4 runs for its object parsers (Zod README, `jitless`). The module must stay the first import of the entry module. Zod catches a blocked probe and falls back, so a later import shows only as CSP violations, which the smoke spec's `securitypolicyviolation` listener fails on.
- `style-src` needs no `'unsafe-inline'`, because Vite writes the stylesheet to a file and React sets `style` through the CSSOM, which the directive does not govern. Some Base UI parts, such as Select, render a `<style>` element, so `PartsProvider` wraps the app in Base UI's `CSPProvider` with `disableStyleElements` ([Base UI, CSPProvider](https://base-ui.com/react/utils/csp-provider)).

## Tailwind CSS and Base UI

- `web/src/app.css` puts every stylesheet of the app in the layer `components` and Tailwind's utilities in the layer `utilities` after it, so a utility wins over an old class whatever the class's specificity. A rule outside a layer would win over both ([MDN, @layer](https://developer.mozilla.org/en-US/docs/Web/CSS/@layer)), so a new stylesheet gets a layer there too. In a layer, `!important` reverses the order: an `!important` in `components` wins over one in `utilities`.
- `design/system/system.css` is the entry for the tokens and the shared classes. The web app, the Extension and the image tools load it. The Extension has no Tailwind, because its two pages use only those classes.
- `design/system/theme.css` gives the tokens Tailwind names and holds no value of its own. `@theme inline reference` makes a utility read the token itself, such as `var(--surface)`, and puts no second variable on `:root` ([Tailwind CSS, Theme variables](https://tailwindcss.com/docs/theme#referencing-other-variables)). Without it, `--shadow-lg` and `--ease-move` would refer to themselves, and a token that an element inside the app root redefines would not reach the utility.
- The app loads neither Tailwind's default theme, a second source of values, nor its Preflight reset, which would change the pages built on the old classes. So `p-4`, `text-xs`, `bg-red-500` and `sm:` produce nothing and no error. The names that work are in `theme.css`, and `medium:`, `narrow:` and `phone:` follow the `data-bp` bands of the app root. `dark:` does produce a rule, but it follows the system setting and not the owner's Theme, so no class uses it. The tokens carry each Theme.
- Tailwind takes class names from any word in a `.tsx` file and in `float.ts`, the only `.ts` file it reads, so a word such as `table`, `grid` or `hidden` in code produces a utility. An old class must not carry such a name, because the utility would win over it.
- `tailwindcss({ optimize: false })` leaves minifying and lowering to Vite's Lightning CSS. Tailwind's own pass compiles for browser targets of its own, so the build would have two sets of targets.
- `Menu.tsx`, `Tooltip.tsx`, `Dialog.tsx`, `Select.tsx` and `Toast.tsx` in `web/src` hold the Base UI parts. They draw into the app root, or into the topmost modal `<dialog>` while one is open, never into `body`. The root's `data-*` rules reach them there, and the rest of the page is inert under a modal dialog.
- On touch, Base UI closes a Menu or a Select on the press outside it, and the click that follows opens whatever is under the finger (Chromium with touch emulation, 2026-12-23). Under `--bp-narrow` both therefore refuse that close and close on the click of their own backdrop.

## Settings and fonts

### Storage and the root

The theme script is a hashed file that a Vite plugin links into the built page, not an inline script. The Content-Security-Policy then needs no hash and no `'unsafe-inline'` for scripts. The cost is one request before the first paint, which the immutable cache answers on every later load.

The browser frame colours are copies of the Library Style's `--bg`, because a meta tag and the manifest cannot read a custom property. The two `theme-color` tags hold the Light and Dark value as hex, and the manifest's `theme_color` and `background_color` hold the Light one. A change to the Library neutrals (`--nh`, `--nc`) or to the Light or Dark `--bg` must update these four values. No check compares them.

### The shared Look

`POST /api/settings/look/initialize` writes only the Look keys that the Instance has no row for, from the look the browser already shows, and never replaces a stored key. A new Instance has no Look rows. Without the route, its first load would show the defaults and then flip to the look the browser had kept.

### Masthead panels

- The Look panel is a `<dialog>` inside the app root, never a portal to `body`, so the root's `data-*` rules reach it. The Instance menu is the shared Menu, an ARIA `menu` whose links keep the browser's link keys, such as Control or Command with a click.
- A press outside closes a panel and leaves focus where the press put it. Returning focus to the button would take it from the field the owner pressed. Under `--bp-narrow` the panel or menu covers the page, so a press outside returns focus to the button.
- A link from Settings to one of its own sections does not mount the page again, so the hash target does not run, and a Settings entry of the Instance menu reveals its section itself. It does so once the menu has closed, because the section's heading takes focus only when nothing else holds it.
- A page does not move focus to its heading while a panel is open, because the move would close the popover through its `focusout` watcher.
- The Look panel opened from the masthead is placed from the masthead's end, not anchored to its button, because a Font or a Style changes the width of the Instance button and so moves the Look button. Until the popover closes it can sit off its button. Measured moves on 2026-12-08: up to 14px in 560 Font picks at 760 to 1100px with a 16px root font. With a larger root font a Font can switch the masthead between its links and its Menu button, and the button then ends 76px (20px root, 772px wide), 88px (24px, 865px) or 100px (28px, 960px) from the popover's end. These moves come from the anchor, not from the window clamp: of 1296 Font picks at 12 to 32px roots and 760 to 1100px, 31 moved a popover both with and without the clamp.
- `keepInWindow` and `awaitRoom` observe the bar around the containing block, not the containing block. The containing block's width changes while the masthead switches to its Menu button, and observing it raised a `ResizeObserver` loop error under browser zoom. On 2026-12-08 at a 16px root, in windows 220 to 900px tall, every control of the four panels could be reached by scroll, in normal and forced colours.

The Font select sits under the Style tiles and the sample, so their height must not follow the settings. The sample is at least `--sample-h` (12rem) tall. The 12rem room is sized for a 16px root font. On 2026-12-08, in windows 320, 360, 430, 600, 759, 800 and 1680px wide, over every Style, Font, Text size, Text width and Density, the console script below measured the sample's own content at 136 to 192px in Chromium and WebKit, so the Font select does not move. In Firefox the tallest setting passes the room by 0.08px at 320 and 360px. A shorter sample leaves up to 56px empty under its text.

At other root fonts some settings outgrow the room, and the select moves with them. On 2026-12-08 Chromium measured these largest moves over the same settings:

| Root font | Window width | The select moves by up to | Without the room |
| --- | --- | --- | --- |
| 12px | 320px | 15px | 24px |
| 12px | 360 to 759px | 0px | 6px |
| 12px | 800 and 1680px | 15px | 24px |
| 20px | 320px | 59px | 127px |
| 20px | 360px | 29px | 115px |
| 20px | 430 to 1680px | 0px | 46 to 76px |

More room would cost space at the default: 20px needs about 15rem, which leaves about 100px empty under a short sample at 16px.

To measure the content's range again, open the Look panel, pick each Font once so that its faces load, and run this in the browser console. Reload afterwards.

```js
const app = document.querySelector(".app");
const sample = document.querySelector(".st-sample");
const heights = [];
sample.style.minBlockSize = "auto";
for (const style of ["library", "broadsheet", "workbench"])
  for (const font of ["library", "broadsheet", "workbench", "atkinson"])
    for (const size of ["small", "medium", "large"])
      for (const width of ["narrow", "medium", "wide"])
        for (const density of ["compact", "comfortable"]) {
          Object.assign(app.dataset, { style, font, size, width, density });
          sample.dataset.font = font;
          heights.push(sample.getBoundingClientRect().height);
        }
[Math.min(...heights), Math.max(...heights)];
```

### Fonts

- The design tokens import no font host. Every face comes from a Fontsource package in the build, so a self-hosted Instance makes no third-party request.
- The two Atkinson families use `font-display: optional`, so a late face cannot rewrap text the owner has started reading. The cost is that on a slow first load with an empty font cache, the optional faces can miss the paint, and the Reader keeps the system fallback until the next page load. On 2026-12-04 in Chromium, a one-second delay left the Reader title in DejaVu Sans after the files arrived, and a reload drew Atkinson Hyperlegible Next.
- The masthead reserves a minimum width of 115.75 / 24 em for the wordmark. On 2026-12-05 in Chromium with Liberation Sans Bold, the fallback and Schibsted Grotesk both measured 114.14px in List at 24px, and 142.63px and 142.67px in Grid at 30px. The wordmark uses `text-rendering: geometricPrecision`, because with the browser default the fallback and brand widths differ by 1px at each size.
- `Mono Fallback` keeps text set in Commit Mono at its width when the face arrives. In Chromium 156 on Linux, with DejaVu Sans Mono and the Commit Mono files blocked, the Source name in the first row's Kept strip measures 168px at 12px, the same as with the face loaded, and 173.39px without `Mono Fallback` (2026-12-02).
- Vite rewrites a `<link href>` in the page source to the hashed asset address only when the link names the file by a relative path into `node_modules` (Vite docs, Features, HTML). The dev server does not rewrite it, so in development the wordmark's preload fetches the page and the browser reports an unused preload.
- The imports keep every subset of each package, so saved text in other scripts renders in the chosen face.

## Frame and widths

- The gutter spacer `.frame::after` is pure CSS, so no script measures it, and a change between classic and overlay scrollbars, or a zoom, lays the frame out at once. Switching a classic scrollbar to none and back on a loaded page moved the last masthead button by 15px and the Grid's content by 7.5px and back, and left the wordmark where it was (Chromium 156, 2026-11-29). In Compact, the Grid's first card sits 1px inside its start rule.
- `scrollbar-gutter: stable` reserves the room of a classic scrollbar whether or not the box scrolls ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/scrollbar-gutter)). In Chromium 156 with scrollbars hidden (headless), it still reserves 15px while an `overflow: scroll` box measures 0, and a box with `width: 0` gets no gutter where `width: fit-content` gets 15px (2026-11-29). The spacer therefore carries the same two declarations as the scrollers.
- Under 1080px, Grid stacks the paste box above the search row, because the search field, the Layout toggle with its words and a paste box at its width do not fit one row at 760px.
- WCAG 1.4.13 (content on hover or focus) requires that the owner can dismiss a tooltip without moving the pointer or focus. Escape therefore hides the shown tooltip and handles that key press, so no other handler acts on it.
- With `overflow-wrap: anywhere` alone, Chromium breaks a 45-character name at 300px after 44 characters and leaves one, and `text-wrap: balance` does not balance a break that `overflow-wrap` makes. A byline name with no space therefore uses `word-break: break-all`.

## List panes

- The saved pane widths stay out of the settings object, because they are no Look setting and Reset look leaves them.
- `--rail-w` and `--list-w` are registered with `@property`, because unregistered, `getComputedStyle` returns the text of the clamp and the script would read no width.
- The maximums stay fixed at every window width, because the Source rows and a list row gain nothing from more room, so a wider window gives the extra to the Reader.
- On `(pointer: coarse)` the handle's hit area is 41px at the rail and 40px at the list pane, and covers none of the 54 visible buttons, links, inputs, selects and pictures of the List (Chromium 156, 1080px and 1180px wide, 2026-12-11). A Playwright script on the made-up library of the README screenshots read the boxes of both `hr.split` handles and of every visible `button`, `a[href]`, `input`, `select`, `textarea` and `img`, and found no overlap.
- The app sets no `dir="rtl"`, so the maths measures every width from the left. A right-to-left layout needs the handles' direction mirrored.

## Screen chunks

- The setup, sign-in and reset screens stay in the entry chunk. Which one shows is known only after the session answer, and a lazy one would add a request before its form.
- Set the route and the session view only inside a transition. An update outside a transition hides the current screen behind the fallback until the next screen's chunk arrives.
- Rolldown's automatic splitting makes one common chunk per set of importers ([Rolldown, Automatic code splitting](https://rolldown.rs/in-depth/automatic-code-splitting)), and the entry loads all of them before first paint. The `shared` group therefore takes the modules the entry needs that two chunks share. Its `$initial` tag limits it to modules the entry imports statically ([Rolldown, Manual code splitting](https://rolldown.rs/in-depth/manual-code-splitting)). Without the tag the group also takes a module that only lazy chunks share, and the entry then loads it.
- After a change to the `codeSplitting` groups or to what is lazy, run `pnpm build` and count the `modulepreload` links in the built `index.html`. Each one is a file that the first paint waits for. No test counts them. The build has 3: the Rolldown runtime, `zod` and `shared`. Measured on 2026-12-23 with `gzip -9 -c <file> | wc -c`, the entry script and these 3 files are 235.5 kB together. Base UI's Menu and Tooltip are about 51 kB of that, because the masthead needs both.

## Addresses and history

- **One writer.** Only the route (`useRouting`, with its rules in `reduceRoute`) writes the browser history. A second writer could not know that the owner had moved on since its work began, and would write over the entry the owner had reached.
- **The back control adds an entry.** It opens the page where the reading started and does not call `history.back()`. The entry before an Item can be a Related Item or another site, and a traversal ends later, so the app cannot know where it leads. The cost is that the browser's Back then opens the Item again.
- **The return address.** `history.state` outlives a release, so `returnAddress` checks what it reads there and accepts only a canonical address of the app that is not an Item. An entry of an older release has none, and its back control leads to the Library.
- **A visit is a number.** An address cannot show whether the owner moved on, because Back and Forward can lead to an equal one. Late work therefore keeps the number of the visit it started in. The number is the one on the screen, because a press between Back and the next drawing belongs to the page the owner still sees. A new visit starts in the `popstate` handler and not with the drawing, because an answer can arrive between the two.
- **Filters are read from the address.** `listAddress` names the address that holds them. For the Library behind an Item it is the return address. A chosen Source, Topic or Tag adds an entry. A search replaces the entry once typing pauses, because an entry for each pause would fill the browser's Back.
- **A typed search belongs to a visit.** The field never compares its text with the address, because the owner can type the same word on two entries. A pause that ends after Back therefore changes nothing. The cost is that a search typed less than one pause before the owner opens an Item is dropped.
- **A sign-out belongs to its sign-in.** A visit cannot guard it, because leaving a page must not cancel a sign-out. The guard covers what the page does with a late answer: it does not navigate, end the new session on the screen or remove its Note drafts. The browser applies the `Set-Cookie` header of that answer by itself, so an answer whose headers arrive after a new sign-in still ends the new session. The guard also cannot see a sign-in in another tab.

## Read and write deadlines

- A write needs a deadline of its own, because headless Chromium 156 kept a `POST` to a server that never answers pending for 420 s, when the measurement stopped. Every write therefore names its deadline as a required argument.
- The Import batch size and deadline are arithmetic from their source constants, not runs of slow short links. A short link with more hops, or a link that waits on the full fetch deadline, can still pass the deadline. The screen then reads the saved cursor again.
- Only the Restore part uploads and the Restore start call use `NO_DEADLINE`, because a part's time depends on the owner's link.
- Two tabs that press Start import at the same moment read the same cursor, and one of them ends as `stopped`. The cursor never moves back.
- `useGuard` sets a ref before its first await, so a second press in the same frame does nothing while the first request is on its way. A `busy` state alone is still false until the next render. A button the guard blocks keeps `aria-disabled` instead of `disabled`, so focus stays on it.

### What a failed state after a write means

The Instance may have stored the change, may not have, or may have stopped half way. On the container the handler keeps running after the browser ends the request. On Cloudflare the request's work may be canceled when the client disconnects ([Workers limits, Duration](https://developers.cloudflare.com/workers/platform/limits/)), and the Worker passes nothing to `ctx.waitUntil()`, so a handler still running at the deadline can stop before its last write. The same holds for a list read that the browser aborts ([measurement](decisions-and-evidence.md#aborted-list-reads)).

On Cloudflare, `request.signal` aborts on a client disconnect only for a compatibility date of 2026-11-17 or later or with the `enable_request_signal` flag ([Workers, Request](https://developers.cloudflare.com/workers/runtime-apis/request/)). The Worker's compatibility date is later, so it needs no flag. The abort on a deployed Worker is not verified ([Open items and unverified claims](open-items-and-unverified-claims.md), Deploy and update on Cloudflare).

A token budget save sends an absolute value, so one that timed out can still land after a later one and leave the stored value different from the screen until the next read. That needs an Instance that holds one request for more than 20 s and answers the next one first. [Changing code](../agents/changing-code.md) says how a repeated write accepts the answer of its first try.

## Library list

On 12 December 2026 a Chromium probe of 21 processing Items reached four concurrent status requests. With the tab hidden, no further status reads started and the ordinary poll callback stayed idle. Returning to the tab resumed reads. To repeat the check, delay each status response, count concurrent requests, then switch tabs while another Item is due. Run `document.addEventListener("visibilitychange", () => console.log(document.hidden))` in the Chromium console before switching tabs. Dispatching a visibility event alone leaves the tab visible.

### Pages and the cursor

- A saved-order cursor stays valid between reads because an Item id is never reused, `saved_at` is written once at insert, and a Restore keeps both. A change to either rule breaks every open cursor.
- A `posted-newest` cursor holds `posted_at`, which a refresh settles again and the X check can clear. An Item whose posted date changes between two page reads can come on two pages or on none. `joined` drops the earlier row of an Item that a later page repeats, and a reload reads again up to the loaded edge in the active order, so an Item a page skipped shows after the next read.
- A reload reads from the first page through the loaded edge, one request per page, so its cost grows with how far the owner scrolled. [Decisions and evidence](decisions-and-evidence.md#reloading-the-library-list) gives one measured reload and the two cheaper reloads it was chosen over.
- A next page that answers after the Reader saved a new Reading progress for one of its rows keeps the saved value, as a reload does. A value that went from 20 to 80 and back to 20 during the read looks unchanged, so the row takes the answer's value. A row of that page that still says processing, after a status answer changed the Item's status during the read, takes the answered row, so the Item does not show processing again until the next poll.
- The counts run only in a read with no cursor, because each one scans the whole `items` table.
- A status answer carries the whole row, so the list replaces the row without a read. Only the Instance knows whether a changed row still matches a filter or a search, and where a new posted date sorts it, so `staleAfter` asks for a reload in those cases alone. When the Item's Topic, Tags or Source changed on an unfiltered list, the list reads the first page again and takes only its counts, because no route answers the counts alone. A read of the pages that is on its way was sent before the status answer, so its answer can hold the older row, or leave out an Item whose new title matches a search typed since. After any changed row, `staleDuring` therefore has that read made again. A failed read of the counts alone leaves the list and its counts as they are, because the rows on the screen did load.

## Reader

### One page over the Library

- The Library stays mounted and `inert` behind the Reader, because its loaded pages and its scroll position live only in the mounted screen. Any other page is read again from its start when the Reader closes onto it.
- A covered Library neither scrolls nor takes focus. Three late events could make it do so: a Sort change from another tab, a finished Paste and a Try again. Each does nothing while an Item is open, and closing the Reader puts the focus on the right row.
- Escape does not close the Reader, because it belongs to the menus, dialogs and messages over it.
- An Item that the list does not hold is read by its id whatever the list does, so an address still opens its Item when the list read fails.
- The first detail read starts before the Reader's module arrives. It belongs to one library and one Item, because a Restore can use an Item number again. When the owner leaves the Item or the library changes, the read is dropped, and a later visit reads again.

### Previous, Next and focus

- The reading order is taken from the list when the Reader opens and only grows. A list that is read again or sorted differently while an Item is open would otherwise move the owner to another place. Items that leave the filters stay in the order, and deleted ones are skipped. After a refresh the order starts again from the first loaded page.
- An Item opened from its address has no order, also when the list happens to hold it, because the owner did not come from the list.
- For closing onto a page other than the Library, the route remembers the whole address of the link that opened the reading, because one Item can have several links on the Highlights page.

### Arrivals

An address with a Highlight or `?note` belongs to one visit, so Back to it reaches the place again. The reading place is safe while the arrival waits for a page of comments or a fold: closing the Reader then saves a place only when the owner scrolled. When the Highlight is gone, or a Demo visitor sees no Note, the saved place returns.

### The side column

- A container query cannot decide between one column and the side column, because a query's size cannot read a custom property, and `--measure-read` changes with the Font, the Text size and the Text width. `--rd-fit` is therefore registered with `@property` as a length, and a script compares the Reader's slot with its pixel value. A browser without `@property` keeps one column.
- A Contents entry is a button and not a link, because a hash in the address would push a history entry without a return address ([Addresses and history](#addresses-and-history)).
- The post text's headings are read from the DOM, because only the DOM shows what `react-markdown` drew. The HTML tag names that a heading's label drops are the elements of the content sectioning, text content, inline text semantics, image and multimedia, embedded content, demarcating edits, table content and interactive groups of the [MDN element index](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements), without the script, form and document elements, plus `svg`, `path`, `center` and `font`, which READMEs still use in headings.

### Freshness

- The Reader reads the detail again when the list row of its Item arrives with another `revision`, another status or another Digest outcome ([Item revision](decisions-and-evidence.md#item-revision)). A Highlight kept or removed in the Reader and a Note saved in it raise the revision too. The answer of each carries the new revision as `itemRevision`, and a row that arrives with that revision starts no read, because the Reader already shows its own change. A change from elsewhere that is stored after the Reader's save gives the row a higher revision, so the Reader reads. A removal that answers 404 names no revision, so the next row with another revision starts a read. Reading progress raises nothing.
- The detail answer carries `relatedPending`, true while a Related Items pick for the Item is queued or running. While it is true, the open Reader polls `GET /api/items/{id}/related-pick`, which answers only that fact, and reads the detail again once when the answer turns false, so a slow read is never cut short by the next poll. It polls again only when a later detail answer from the Instance says another pick is pending. A Highlight kept or removed in the Reader changes the shown detail but is no such answer. A Highlight edit during that read makes the Reader drop the answer and read once more, as it does for any detail read, so the edit and the Related Items both show. The Reader polls because nothing else tells it that a pick ended: a pick that stores nothing leaves the list row as it was, the browser asks for the status only of an Item that is processing, and the Log gets a `related` entry only when a pick stores at least one Item.
- The Reader reads the detail again when the page is shown again, and when a successful list read leaves out an open Item that the last successful list read held. A list that is loading or failed in between does not count, so a failed search and a retry that leaves the Item out still read it again. An Item deleted in another tab then closes its Reader.
- A Note save reads the list again when a word search is active at the moment the save answers, because the search matches Note text. A search started while the save was on its way counts.
- A Note editor with no unsaved text takes a newer Note that a read of the detail brings. An editor with unsaved text keeps it, and its save meets the usual revision conflict.

### Note saves and drafts

- The field is read-only while a save runs, and the save is kept outside the editor. Otherwise an owner who saves B, types A again and opens the Item once more would lose A: a read sent before the save still answers A, the draft equals it and is dropped, and then B is stored.
- After a save with no answer, the text counts as unsaved even when it equals the last known Note, because the Instance may have stored the attempt or can still store it. A read at the revision of the attempt proves nothing. Only a read above it does, and it asks the owner when the texts differ. After a refresh the page no longer knows of the attempt.
- A draft that `sessionStorage` refuses is held in memory, and the Note says that it is kept only while the page is open. While memory holds an entry for an Item, no read looks into storage, so an older text cannot return. The entry also remembers a removal that storage refused.

### Motion

- React pairs two named `<ViewTransition>` boundaries only when one unmounts and one with the same name mounts in the same commit. Two mounted boundaries with one name get a development error, and the browser then skips the transition ([React, ViewTransition](https://react.dev/reference/react/ViewTransition)).
- React skips view transitions that start inside a `popstate` event ([React, ViewTransition](https://react.dev/reference/react/ViewTransition), Building View Transition enabled routers). The route therefore draws the address of a `popstate` in a later task, so a browser Back that closes the Reader runs it back into its card too.
- View transitions and `view-transition-class` are Baseline Newly available since 2025-10-14 ([MDN, View Transition API](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API)). Without the API React commits at once with no motion. Chromium 111 to 124 and Safari 18.0 to 18.1 use the browser's default duration, because they support view transitions but lack [view-transition-class](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/view-transition-class).

### Reading place

- A `wheel` or `touchmove` listener is passive, and the compositor can scroll the slot before the listener runs. The Reader therefore detects the owner's scroll by comparing the slot's `scrollTop` with its value at the previous `scroll` event, not at the moment of the input. The `scroll` event that the browser queues for the Reader's own reset arrives before any input, so it never counts.
- A reading place lives in `sessionStorage`, so each tab keeps its own.
- The movement check, the save delay and the measurement of Reading progress belong to one text revision. When a refresh replaces the text, the Reader starts again at the new revision and saves nothing until the owner scrolls, except that new text that fits on one screen gets 100 at once, as when the Reader opens it. The last save of the earlier revision carries that revision. The Instance refuses it, and the list reads again up to its loaded edge, so the row shows the stored value.
- React removes the Reader's slot after its cleanup, so the slot still has layout during the final save.
- Without a scroll margin, Chromium scrolls the slot up by half its height to show a focused control of the sticky Reader bar, because the bar's controls sit inside the slot's `scroll-padding-top`. Each control of the bar therefore sets `scroll-margin-block-end` to the window's height (`--vh`) ([measurement](decisions-and-evidence.md#reading-place-at-a-close)).

### Post text renderer

- `react-markdown` builds React elements and drops raw HTML by default, so the app has no `dangerouslySetInnerHTML` and no sanitizer of its own.
- When the renderer chunk does not load, Try again reloads the page, which is what Vite documents for a failed dynamic import ([Vite, Load Error Handling](https://vite.dev/guide/build#load-error-handling)). A retried `import()` is not enough. In headless Chromium (2026-11-09) a second `import()` of a chunk whose first request failed sent no new request, and after a deploy only new HTML names the new chunk. The same holds for every lazy screen chunk. Not verified: Firefox, WebKit, browsers that ship the HTML Standard change that stopped caching HTTP error answers in the module map ([whatwg/html#6768](https://github.com/whatwg/html/issues/6768)), and a chunk that is missing after a deploy.
- The page language is English, so the browser uses its English hyphenation points for the Reader post text even when the text is in another language. Without an English dictionary the browser leaves words whole.

### Comments

- Replies nest as lists inside their parent's list item (the WAI nested-list pattern), because the section is read top to bottom and holds links and buttons. The ARIA `tree` role is for a widget with arrow-key selection.
- On a phone the Reader bar holds up to seven 44px controls: Back, Previous, Next, Comments, Look settings, Open on the Source and More. Below 399px it narrows the gap between them, and below 379px it leaves the Comments button out, because the More menu leads to the comments too. The six that remain fit from 315px. A Playwright script narrowed the window one pixel at a time on an Item of a thread with 64 comments, opened from the middle of the list, and read the classes and the overflow of `.rd-bar` (Chromium 156, 2026-12-23).

## Live regions

- A live region that is inserted together with its text is not reliably announced. A region that reports the result of a press or of a read the owner can try again therefore mounts empty first.
- Orca 51.1 with Gecko may classify a text insertion in an alert as a system event, and its live presenter queues events classified as live-region updates. See [Orca's live region presenter](https://gitlab.gnome.org/GNOME/orca/-/blob/51.1/src/orca/live_region_presenter.py) and [the ARIA alert role](https://www.w3.org/TR/wai-aria-1.2/#alert).
- Orca 51.1 can read the Sheet's text on entry before it speaks the live result, so the Paste card's title stays in reading order. See [Orca's dialog speech generator](https://gitlab.gnome.org/GNOME/orca/-/blob/51.1/src/orca/speech_generator.py).
- Orca can discard a queued live message when focus interrupts speech, so a screen moves focus first and announces after focus settles. See [Orca's presentation manager](https://gitlab.gnome.org/GNOME/orca/-/blob/51.1/src/orca/presentation_manager.py) and [Orca's live region queue](https://gitlab.gnome.org/GNOME/orca/-/blob/51.1/src/orca/live_region_presenter.py).
- The count lines of the Library list, the Highlights page and the Import screen have no live role, because a live region on them would read every change of the text, such as a typed key or a polling answer. A separate region reads the count once, after `ANNOUNCE_SETTLE_MS` (a chosen bound), when the answer matches the current search and filters.
- The screen's announcer stays separate from the count, because deleting an Item changes the count, and a shared region would replace "Item deleted" with that count. It sits outside the pages, so "Item deleted" is also said when the Reader closes onto another page.

## Settings page

### Load

A section's loaded height depends on its answer, so its loading placeholder cannot reserve it. Before paint, `SettingsMain` moves the scroll position by the height that a section above the one in view gained or lost, so the section in view stays where it was.

### Rail and sections

The repository keeps a script to mark the section in view instead of `scroll-target-group` and `:target-current`, which only Chromium 140 and later supports ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/:target-current)).

### Model list

- A typed key goes only to the Base URL it was typed for. The key field clears as soon as the Base URL text becomes another address, and a changed Provider clears it too. A saved key never reaches the browser. The Instance uses it when the Provider and Base URL equal the saved ones.
- A list of models draws at most `MODEL_ROWS_SHOWN` matches. A keystroke in the filter took 49 to 66 ms to the next paint with 100 rows drawn, 114 ms with 300, 184 ms with 1,000, 901 ms with 3,000 and 8,961 ms with 10,000 (Chromium 1284px wide, a local `/models` answer of that many ids, one run each, 2026-11-29), which is why the cap is 100.

### GitHub token section

The prefilled link to GitHub's new fine-grained token page omits `target_name`, which has a known bug ([community discussion 188111](https://github.com/orgs/community/discussions/188111)).

## The Import screen

- The browser parses the pasted text or the chosen file, so the Instance receives only links.
- The skipped lines are the last element of the page. They appear when Links loses focus, which a pointer press causes before its release, so anywhere higher they would move a control from under the pointer and lose the press. The cost is that after a run, or with a notice, they sit further from Links.
- The Import name needs `crypto.subtle`, which browsers offer only in secure contexts. The `__Host-` session cookie already limits the signed-in app to HTTPS or `localhost`.
- The Provider notice can wait up to 15 s for the `claude auth status` probe, so it sits below the run controls, where its late arrival moves no control.

## The Bot setup screen

- The Instance address comes from the configured public origin and never from the browser's address. The owner may sit on a LAN or `http` address, which the bot refuses, because it runs in Grok's cloud.
- A failed Create token answer proves nothing, so the page reads the token list before and after the press. A token that the second read marks `botInstall` and the first read lacked shows that the token was made. The name proves nothing, because the owner can give any token the name "Threadsift bot".
- Create token makes a token with `add` only. The box "Let the bot read the library" adds `read`, which chat search and X bookmark sync need, and the owner sees that a leaked token then reads every Item. The page never sends scopes. The Instance picks them from the box ([Extension and Threadsift bot](extension-and-threadsift-bot.md#self-update)).
- Pressing Create token again makes the new token the one whose install report the Instance accepts. The earlier token stays valid until the owner revokes it, and the help line says so.
- The address help names `THREADSIFT_PUBLIC_ORIGIN` as the way to use another address, because the address shown comes from that setting on both targets and never from the browser's address.

## Installable app and share arrivals

- The app has no service worker. Chromium 156's installability code has no service-worker requirement, web.dev's Install criteria list none, and a `POST` share target that the Instance handles needs none. A service worker would only add offline handling, which the app does not offer.
- After a change to the icon source in the design system, run `pnpm run build:icons`. No check compares the committed icons with the source, because the generator needs Chromium, which the CI `check` job does not install.
- A share arrival's address only selects what to show and never saves, so a forged address writes nothing.
- A share waits in the address of the history entry it arrived on until its card or its link was shown and used, so a refresh, a sign-in or a failed read does not lose it. No other entry gets a copy, because a shared link can hold a secret of another site. A card that shows twice is harmless, because the Instance saved the Item before it redirected.
