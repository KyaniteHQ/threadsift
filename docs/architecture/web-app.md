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
- `Menu.tsx`, `Tooltip.tsx` and `Dialog.tsx` in `web/src` hold the Base UI parts. They draw into the app root, or into the topmost modal `<dialog>` while one is open, never into `body`. The root's `data-*` rules reach them there, and the rest of the page is inert under a modal dialog.
- On touch, Base UI closes a Menu on the press outside it, and the click that follows opens whatever is under the finger (Chromium with touch emulation, 2026-12-23). Under `--bp-narrow` the Menu therefore refuses that close and closes on the click of its own backdrop.
- The messages of the app are `MessageStack.tsx`, not Base UI's Toast. A Toast viewport takes the key F6 on the whole page for itself, and the app has no keyboard shortcuts of its own. One live region stays in the page, because a screen reader announces only what is added to a region it already knows. The region moves into the topmost modal `<dialog>` with the floating parts, so its actions stay reachable there.

## Settings and fonts

### Storage and the root

The theme script is a hashed file that a Vite plugin links into the built page, not an inline script. The Content-Security-Policy then needs no hash and no `'unsafe-inline'` for scripts. The cost is one request before the first paint, which the immutable cache answers on every later load. The script reads the browser's copy of the look in its own `try`, so a browser that refuses `localStorage`, or holds a broken copy, still gets every attribute.

The browser frame colours are copies of Marker's `--bg`, because a meta tag and the manifest cannot read a custom property. The two `theme-color` tags hold the Light and Dark value as hex, and the manifest's `theme_color` and `background_color` hold the Light one. A change to Marker's Light or Dark `--bg` must update these four values. No check compares them.

### The shared Look

`POST /api/settings/look/initialize` writes only the Look keys that the Instance has no row for, from the look the browser already shows, and never replaces a stored key. A new Instance has no Look rows. Without the route, its first load would show the defaults and then flip to the look the browser had kept. The browser sends one request for each setting, because the Instance refuses a request that holds one unknown value, and an Instance of another release may not know a Style.

A choice waits in the browser until the Instance has it:

- Each choice is its own `localStorage` entry, named by its setting and its time, and each is sent alone. A Style that an older Instance refuses therefore waits by itself, and the Theme chosen beside it is saved.
- One tab sends at a time, under a Web Lock, and it sends only the newest choice of each setting. The tab asks for the lock when the owner chooses, so an older choice of one tab cannot land after a newer choice of another. A browser without Web Locks keeps this order inside each tab only.
- An entry goes only after the Instance took it or a later choice replaced it. A lost answer, a refusal and a closed tab leave it for the next load.
- A choice that the browser cannot store is sent once. When the Instance does not take it, the row says that it was not saved, because nothing is left to send it later. A stored choice whose turn does not come within the write deadline says the same until a later turn sends it.
- A choice is not sent while the browser refuses to read or to remove an older one of the same setting, because the older one would stay behind and could be sent after it. The row says that the choice was not saved until a later turn sends it.
- What another tab or the owner changed while the first read was on its way wins over that read.
- An entry of a release that still had a Font setting is deleted unsent. It holds every setting that waited, in one value, and the Instance would refuse it for its Font or its Accent.
- A tab of such a release writes its own Style and Font into the shared copy of the look. This release keeps the Style on show when the copy holds one that it does not know.
- The rows of removed settings, and a stored Style that this release does not know, stay in the `instance_look` table. An earlier release then reads its own values again after a rollback.

### Masthead panels

- The Look panel is a `<dialog>` inside the app root, never a portal to `body`, so the root's `data-*` rules reach it. The Menu of the masthead is the shared Menu, an ARIA `menu` whose links keep the browser's link keys, such as Control or Command with a click.
- A press outside closes a panel and leaves focus where the press put it. Returning focus to the button would take it from the field the owner pressed. Under `--bp-narrow` the panel or menu covers the page, so a press outside returns focus to the button.
- The notice of open Proposals stands before the Look button. Its number comes from a read after the page shows, so it takes room that was free and moves no button. The Proposals page reports its own number after each decision, so the notice needs no second read.
- A heading that takes focus when a page or a setting opens leaves the focus alone while a panel, a menu or a dialog is open.
- A page does not move focus to its heading while a panel is open, because the move would close the popover through its `focusout` watcher.
- The Look panel opened from the masthead is placed from the masthead's end, not anchored to its button, because a Style changes the width of the words after it and so moves the Look button. Until the popover closes it can sit off its button. In Chromium on 2026-12-23, with the paste field and a notice of 2 Proposals, the masthead of the Library showed its page links from 892px up in Field, 922px in Marker, 927px in Desk and 951px in Gallery, so below those widths a change of Style can also move the links between the row and the bar at the bottom.
- `keepInWindow` and `awaitRoom` observe the bar around the containing block, not the containing block. The containing block's width changes while the masthead switches to its short form, and observing it raised a `ResizeObserver` loop error under browser zoom. On 2026-12-08 at a 16px root, in windows 220 to 900px tall, every control of the panels could be reached by scroll, in normal and forced colours.

### Fonts

- The design tokens import no font host. Every face is a file in the build, from a Fontsource package or from `design/system/fonts`, so a self-hosted Instance makes no third-party request.
- `design/system/fonts` holds files of [smart-fonts](https://github.com/blakecyze/smart-fonts) at commit `e411a337237bb3b5b87166998970bffef927ca0d`. Geist Hex and Geist Markdown are its published files. A browser draws a run of text in one face, so inline code needs one file with both effects: `python source/build.py --mix hex shortcuts --mono --name "Geist Hex Shortcuts"` in that commit builds it, byte for byte.
- `override-colors` in `smart-faces.css` names colours by their place in the file, so a new build of a face needs them read again. They darken or lighten the greys of the faces to the contrast floor. Any `letter-spacing` but 0 turns the effects off.
- The smart-fonts faces have Western European letters only. Another letter, such as `ş`, comes from the fallback face, and formatting in the Note field skips it.
- `web/src/app.css` imports `smart-faces.css`, not `system.css`, because the Extension loads `system.css` and would ship the files unused.
- Every face uses `font-display: swap`, so a first visit with an empty font cache draws the fallback face and then the Style's own face. With `optional`, that visit would keep the fallback until the next page load, and Marker is what a first visit shows.
- No face is preloaded. Which faces a page needs follows the Style, and the page source cannot know the Style.
- The imports keep every subset of each package, so saved text in another script renders in the chosen face where the face has that script. Besley, Cutive and Belleza have Latin and Latin Extended only, so other scripts render in a system font wherever a Style uses one of them. A browser downloads a subset only when a page draws a character from it.
- Each face of the [Styles](../../DESIGN.md#styles) has a fallback face with its average width and line height, cut from Arial or Times New Roman or from the Liberation or Tinos and Arimo face with the same metrics. On 2026-12-23 in Chromium on Linux with Liberation, two paragraphs of 644 and 198 characters came out within 2.5% of the width of the real face, at every weight that has a fallback face, and the line height differed by 1px at most. The browser picks the nearest weight, so a weight between two fallback faces can differ more. A system without any of those fonts skips the fallback face.
- Fontsource gives the plain and the optical-size files of Literata one family name, so an app that loads both draws whichever loaded last. Field therefore loads the optical-size files alone. The Latin one is 110,080 bytes.
- The build inlines no asset (`assetsInlineLimit: 0`), because Vite turns a small SVG or font into a `data:` address and the Content-Security-Policy allows images and fonts from the Instance only. The Extension's build keeps Vite's default.

## Frame and widths

- The gutter spacer `.frame::after` is pure CSS, so no script measures it, and a change between classic and overlay scrollbars, or a zoom, lays the frame out at once. Switching a classic scrollbar to none and back on a loaded page moved the last masthead button by 15px and back, and left the wordmark where it was (Chromium 156, 2026-11-29).
- `scrollbar-gutter: stable` reserves the room of a classic scrollbar whether or not the box scrolls ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/scrollbar-gutter)). In Chromium 156 with scrollbars hidden (headless), it still reserves 15px while an `overflow: scroll` box measures 0, and a box with `width: 0` gets no gutter where `width: fit-content` gets 15px (2026-11-29). The spacer therefore carries the same two declarations as the scrollers.
- Base UI turns a tooltip off for touch, because touch has no hover ([Base UI, Tooltip](https://base-ui.com/react/components/tooltip)). `HelpTip` therefore also opens its tooltip on a press, and its text stays in the page as the description of the button and, where `id` is given, of the field.
- The masthead is a subgrid over the frame's two columns, and `.pg` scrolls in the row below. The end column of the frame is as wide as a classic scrollbar, so the Menu ends on the line where the content of a scrolling page ends.
- A Topic page always shows its scrollbar track, because its head is a band across the page and would otherwise end short of the window's edge beside an empty gutter.
- WCAG 1.4.13 (content on hover or focus) requires that the owner can dismiss a tooltip without moving the pointer or focus. Escape therefore hides the shown tooltip and handles that key press, so no other handler acts on it.
- With `overflow-wrap: anywhere` alone, Chromium breaks a 45-character name at 300px after 44 characters and leaves one, and `text-wrap: balance` does not balance a break that `overflow-wrap` makes. A byline name with no space therefore uses `word-break: break-all`.

## Screen chunks

- The setup, sign-in and reset screens stay in the entry chunk. Which one shows is known only after the session answer, and a lazy one would add a request before its form.
- Set the route and the session view only inside a transition. An update outside a transition hides the current screen behind the fallback until the next screen's chunk arrives.
- Rolldown's automatic splitting makes one common chunk per set of importers ([Rolldown, Automatic code splitting](https://rolldown.rs/in-depth/automatic-code-splitting)), and the entry loads all of them before first paint. The `shared` group therefore takes the modules the entry needs that two chunks share. Its `$initial` tag limits it to modules the entry imports statically ([Rolldown, Manual code splitting](https://rolldown.rs/in-depth/manual-code-splitting)). Without the tag the group also takes a module that only lazy chunks share, and the entry then loads it.
- After a change to the `codeSplitting` groups or to what is lazy, run `pnpm build` and count the `modulepreload` links in the built `index.html`. Each one is a file that the first paint waits for. No test counts them. The build has 3: the Rolldown runtime, `zod` and `shared`. Measured on 2026-12-24 with `gzip -9 -c <file> | wc -c`, the entry script and these 3 files are 249.0 kB together. Base UI is about 51 kB of that ([Decisions and evidence](decisions-and-evidence.md#tailwind-css-and-base-ui) holds the parts).

## Addresses and history

- **One writer.** Only the route (`useRouting`, with its rules in `reduceRoute`) writes the browser history. A second writer could not know that the owner had moved on since its work began, and would write over the entry the owner had reached.
- **The back control adds an entry.** It opens the page where the reading started and does not call `history.back()`. The entry before an Item can be a Related Item or another site, and a traversal ends later, so the app cannot know where it leads. The cost is that the browser's Back then opens the Item again.
- **The return address.** `history.state` outlives a release, so `returnAddress` checks what it reads there and accepts only a canonical address of the app that is not an Item. An entry of an older release has none, and its back control leads to the Library.
- **An entry the browser made.** A `#` link in the text, such as a footnote, makes the browser add an entry without a state and fire `popstate`. The route compares the whole `href`, because `location.hash` is empty for a link to `#` alone. When such an entry keeps the address on the screen, the route gives it the return address and the visit of the reading, so the way back stays.
- **A press before the drawing belongs to the page on the screen.** An Item link that is pressed while Back is still being drawn adds an entry and leads back to the page that held the link, also when Back reached the same Item. Previous, Next and the back control do nothing in that moment, because they would act on an entry the owner does not see yet. Only a second press on an Item link replaces the entry of the first.
- **A visit is a number.** An address cannot show whether the owner moved on, because Back and Forward can lead to an equal one. Late work therefore keeps the number of the visit it started in. The number is the one on the screen, because a press between Back and the next drawing belongs to the page the owner still sees. A new visit starts in the `popstate` handler and not with the drawing, because an answer can arrive between the two.
- **Filters are read from the address.** `listAddress` names the address that holds them. For the Library behind an Item it is the return address. A chosen Source, Topic or Tag adds an entry. A search replaces the entry once typing pauses, because an entry for each pause would fill the browser's Back.
- **A typed search belongs to a visit.** The field never compares its text with the address, because the owner can type the same word on two entries. A pause that ends after Back therefore changes nothing. The cost is that a search typed less than one pause before the owner opens an Item is dropped.
- **A sign-out belongs to its sign-in.** A visit cannot guard it, because leaving a page must not cancel a sign-out. The guard covers what the page does with a late answer: it does not navigate, end the new session on the screen or remove its Note drafts. The browser applies the `Set-Cookie` header of that answer by itself, so an answer whose headers arrive after a new sign-in still ends the new session. The guard also cannot see a sign-in in another tab.

## Read and write deadlines

- A write needs a deadline of its own, because headless Chromium 156 kept a `POST` to a server that never answers pending for 420 s, when the measurement stopped. Every write therefore names its deadline as a required argument.
- The Import batch size and deadline are arithmetic from their source constants, not runs of slow short links. A short link with more hops, or a link that waits on the full fetch deadline, can still pass the deadline. The screen then reads the saved cursor again.
- Only the Restore part uploads and the Restore start call use `NO_DEADLINE`, because a part's time depends on the owner's link.
- Two tabs that press Import links at the same moment read the same cursor, and one of them ends as `stopped`. The cursor never moves back.
- `useGuard` sets a ref before its first await, so a second press in the same frame does nothing while the first request is on its way. A `busy` state alone is still false until the next render. A button the guard blocks keeps `aria-disabled` instead of `disabled`, so focus stays on it. A Source choice or a Topic choice whose count turns to 0 does the same while it holds the focus, because Chromium takes the focus from a button that becomes `disabled`.

### What a failed state after a write means

The Instance may have stored the change, may not have, or may have stopped half way. On the container the handler keeps running after the browser ends the request. On Cloudflare the request's work may be canceled when the client disconnects ([Workers limits, Duration](https://developers.cloudflare.com/workers/platform/limits/)), and the Worker passes nothing to `ctx.waitUntil()`, so a handler still running at the deadline can stop before its last write. The same holds for a list read that the browser aborts ([measurement](decisions-and-evidence.md#aborted-list-reads)).

On Cloudflare, `request.signal` aborts on a client disconnect only for a compatibility date of 2026-11-17 or later or with the `enable_request_signal` flag ([Workers, Request](https://developers.cloudflare.com/workers/runtime-apis/request/)). The Worker's compatibility date is later, so it needs no flag. The abort on a deployed Worker is not verified ([Open items and unverified claims](open-items-and-unverified-claims.md), Deploy and update on Cloudflare).

A token budget save sends an absolute value, so one that timed out can still land after a later one and leave the stored value different from the screen until the next read. That needs an Instance that holds one request for more than 20 s and answers the next one first. [Traps](../../AGENTS.md#traps) says how a repeated write accepts the answer of its first try.

## Library list

On 12 December 2026 a Chromium probe of 21 processing Items reached four concurrent status requests. With the tab hidden, no further status reads started and the ordinary poll callback stayed idle. Returning to the tab resumed reads. To repeat the check, delay each status response, count concurrent requests, then switch tabs while another Item is due. Run `document.addEventListener("visibilitychange", () => console.log(document.hidden))` in the Chromium console before switching tabs. Dispatching a visibility event alone leaves the tab visible.

### Pages and the cursor

- A saved-order cursor stays valid between reads because an Item id is never reused, `saved_at` is written once at insert, and a Restore keeps both. A change to either rule breaks every open cursor.
- A `posted-newest` cursor holds `posted_at`, which a refresh settles again and the X check can clear. An Item whose posted date changes between two page reads can come on two pages or on none. `joined` drops the earlier row of an Item that a later page repeats, and a reload reads again up to the loaded edge in the active order, so an Item a page skipped shows after the next read.
- A reload reads from the first page through the loaded edge, one request per page, so its cost grows with how far the owner scrolled. [Decisions and evidence](decisions-and-evidence.md#reloading-the-library-list) gives one measured reload and the two cheaper reloads it was chosen over.
- A tab gets copies of one Item from lists, pages, status reads and the answers to its own writes, and they can arrive in any order. It keeps the copy with the higher Item revision. Reading progress raises no revision, so at the same revision the answer to the write that left last wins, and a read counts only when no write of the Item was open or left since the read began. A comparison of the values cannot tell a percent that went from 20 to 80 and back from one that never changed.
- A View drops a row that no longer fits it, except a row whose dot was pressed in this list. That one keeps its place until the next read of the first page, so nothing moves under the pointer. The loaded rows stay in the list whether they are drawn or not, because the cursor and the edge of a reload belong to them.
- A change of the reading state reads the list again only when a read is running, because its answer can hold the old state or miss the Item, or when the change brings the Item into the View and no loaded row holds it. Under an open Reader that second read waits until the list is on screen again.
- A row of a next page that still says processing, after a status answer changed the Item's status during the read, takes the answered row, so the Item does not show processing again until the next poll.
- The counts run only in a read with no cursor, because each one scans the whole `items` table.
- A status answer carries the whole row, so the list replaces the row without a read. Only the Instance knows whether a changed row still matches a filter or a search, and where a new posted date sorts it, so `staleAfter` asks for a reload in those cases alone. When the Item's Topic, Tags or Source changed on an unfiltered list, the list reads the first page again and takes only its counts, because no route answers the counts alone. A read of the pages that is on its way was sent before the status answer, so its answer can hold the older row, or leave out an Item whose new title matches a search typed since. After any changed row, `staleDuring` therefore has that read made again. A failed read of the counts alone leaves the list and its counts as they are, because the rows on the screen did load.

### One markup for every Style

- The Library has one order in the document, and CSS places its parts for each Style. Where the eye meets the parts in another order, the page builds them in that order: in Field the filters come after the Items. `order` in CSS would leave the keyboard and a screen reader in the first order ([WCAG 2.2, Focus Order](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html)).
- The list keeps its loading picture until the shelf answers, one second at most, so the page changes from grey blocks to its content once. The search field and the filters stay hidden during that time, because the height of the Shelf is not known before. The grey list is an element of its own and not the list that follows it, so a Shelf of another height moves nothing that is drawn.
- The Shelf draws an Item from its own answer, because the Item to continue and the older Item can lie outside the loaded rows. A loaded copy with a higher Item revision wins, because the list reads a Digest that lands later and the Shelf is not read again for it.
- The titles of the Shelf and the words of a cover are cut in the text and not by `line-clamp`, because a clamp in a face with a tight line height shows the top of the next line or cuts the tails of the last one.
- The paste field reserves the room of the Proposals notice in the masthead, because the notice arrives after the page.
- In a compact masthead a press on the paste field gives it the room of the wordmark until the focus leaves it. Focus alone does not, because the Library moves the focus to the field when the owner arrives from another page, and that would hide the page's first-level heading and move the field with no press.
- Wide and narrow pages draw the filters from the same parts, in the page or in a dialog. The dialog mounts its copy only while it is open, so no control stands twice in the page.

## Reader

### One page over the Library

- The Library stays mounted and `inert` behind the Reader, because its loaded pages and its scroll position live only in the mounted screen. Any other page is read again from its start when the Reader closes onto it.
- A covered Library neither scrolls nor takes focus. Three late events could make it do so: a Sort change from another tab, a finished Paste and a Try again. Each does nothing while an Item is open, and closing the Reader puts the focus on the right row.
- Escape does not close the Reader, because it belongs to the menus, dialogs and messages over it. A message takes the key last, on `window` and only when nothing prevented its default action. The browser itself closes a native dialog and an open `popover="auto"`, such as the panel of a Highlight, with Escape and prevents nothing, so `message-escape.ts` names these two. A search field with text clears itself and prevents the default action, because only some browsers clear it. An open `<select>` needs no rule: on 2026-12-24 Chromium 156 and a Firefox 162 window closed it and sent the page no `keydown`.
- An Item that the list does not hold is read by its id whatever the list does, so an address still opens its Item when the list read fails.
- The first detail read starts before the Reader's module arrives. It belongs to one library and one Item, because a Restore can use an Item number again. When the owner leaves the Item or the library changes, the read is dropped, and a later visit reads again.

### Previous, Next and focus

- The reading order is taken from the list when the Reader opens and only grows. It waits for the list of the return address, because after Back the screen can still hold the list of another page. A list that is read again or sorted differently while an Item is open would otherwise move the owner to another place. Items that leave the filters stay in the order, and deleted ones are skipped. After a refresh the order starts again from the first loaded page.
- An Item opened from its address has no order, also when the list happens to hold it, because the owner did not come from the list.
- For closing onto a page other than the Library, the route remembers the whole address of the link that opened the reading, because one Item can have several links on the Highlights page. It remembers one link for each history entry, because Back can reach an earlier reading of the same Item. The links stay in memory. `history.state` keeps only the place of the entry in the history, so after a refresh the heading takes the focus.

### Delete and Undo

- The 8 seconds of Undo pass in the tab, and the Instance hears of the delete only after them. So a closed tab, a sign-out and a crash all keep the Item, and no deleted state has to be stored, exported or restored. The price: a second tab still shows the Item during that time.
- Hiding is a layer over what each page has read, not a change of it. Undo and a refusal then need no copy of the Item, and a read that arrives late cannot bring back an Item that the tab knows to be gone.
- A refusal settles only the request it answers. After a request without an answer, only "deleted", "gone", "changed" or "too late" settles the delete, so a 401, a 404 or a 412 in between proves nothing. The last request leaves after the deadline, when no earlier copy can delete any more, and its answer is the truth. A read of the Item cannot take its place, because it does not know whether the deadline has passed for the database.
- A list that leaves the Item out proves nothing either, because a filter or a page can do that. Only an answer about the Item itself makes it gone.
- The timer counts with the wall clock, because the clock behind `performance.now()` can stand still while a device sleeps. A timer that fires more than 10 seconds late cancels the delete, because the owner may not have seen the message.
- A message that names a title closes with the library that showed it, because the next person at the sign-in page may not be the owner. An answer that arrives later says nothing.
- Each press of Delete puts its message last, also when an older message about the same Item still stands, because Escape acts on the last one. The later states of that delete keep its place.
- The Index and a Topic page read again until they no longer hold a deleted Item that has a picture, because the next picture of the Index and of the wall of Gallery can be of an Item that the page has not loaded. A Topic page drops an answer when the page changed after the read began, because the owner can ask for a new overview meanwhile, and the older answer would show the old state and end the reads.
- Undo stops the delete of its own tab only. A request without an answer can still land until its deadline, 30 seconds after the first one, and a page that was reloaded in between shows the Item and does not know of it.
- An Item that is still processing can refuse its delete, perhaps more than once, because each finished job raises its revision. An exception for it could destroy a Paste that is newer than the press.

### Arrivals

An address with a Highlight or `?note` belongs to one visit, so Back to it reaches the place again. The reading place is safe while the arrival waits for a page of comments or a fold: closing the Reader then saves a place only when the owner scrolled. When the Highlight is gone, or a Demo visitor sees no Note, the saved place returns.

### Layout and Contents

- All Styles draw the same markup, and a Style places the parts with grid areas. Reading order, Tab order and the smoke steps are therefore the same in every Style. Where Tab order and the eye differ, the order follows the markup: in Field, Tab reaches Contents before the text, although Contents stands to the right of it.
- `html` carries `data-style` too, so that a page draws its colours before the app starts, but no `data-bp`. A layout rule starts with `.app[data-style="…"]`, because `[data-style="…"]:not([data-bp~="single"])` also matches `html` and would put the wide layout on a phone.
- The picture that an article's text leaves to the head stays in the page, hidden, so the text that a new Highlight is located in is the stored text (`rehypeLeadPicture`). The stored Markdown marks no caption: Defuddle writes a `figcaption` as a paragraph of its own after the picture. A paragraph after the picture therefore counts as a caption when it is all emphasis, no longer than 80 characters, or does not end as a sentence. A short opening paragraph keeps the picture in the text too, and a long caption that ends as a sentence does not.
- A Contents entry is a button and not a link, because a hash in the address would push a history entry without a return address ([Addresses and history](#addresses-and-history)).
- The post text's headings are read from the DOM, because only the DOM shows what `react-markdown` drew. The HTML tag names that a heading's label drops are the elements of the content sectioning, text content, inline text semantics, image and multimedia, embedded content, demarcating edits, table content and interactive groups of the [MDN element index](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements), without the script, form and document elements, plus `svg`, `path`, `center` and `font`, which READMEs still use in headings.

### Freshness

- The Reader reads the detail again when the list row of its Item arrives with another `revision`, another status or another Digest outcome ([Item revision](decisions-and-evidence.md#item-revision)). A Highlight kept or removed in the Reader and a Note saved in it raise the revision too. The answer of each carries the new revision as `itemRevision`, and a row that arrives with that revision starts no read, because the Reader already shows its own change. A change from elsewhere that is stored after the Reader's save gives the row a higher revision, so the Reader reads. A removal that answers 404 names no revision, so the next row with another revision starts a read. A Reading progress raises nothing, and a mark as read or unread raises the revision.
- The detail answer carries `relatedPending`, true while a Related Items pick for the Item is queued or running. While it is true, the open Reader polls `GET /api/items/{id}/related-pick`, which answers only that fact, and reads the detail again once when the answer turns false, so a slow read is never cut short by the next poll. It polls again only when a later detail answer from the Instance says another pick is pending. A Highlight kept or removed in the Reader changes the shown detail but is no such answer. A Highlight edit during that read makes the Reader drop the answer and read once more, as it does for any detail read, so the edit and the Related Items both show. The Reader polls because nothing else tells it that a pick ended: a pick that stores nothing leaves the list row as it was, the browser asks for the status only of an Item that is processing, and the Log gets a `related` entry only when a pick stores at least one Item.
- The Reader reads the detail again when the page is shown again, and when a successful list read leaves out an open Item that the last successful list read held. A list that is loading or failed in between does not count, so a failed search and a retry that leaves the Item out still read it again. An Item deleted in another tab then closes its Reader.
- A Note save reads the list again when a word search is active at the moment the save answers, because the search matches Note text. A search started while the save was on its way counts.
- A Note editor with no unsaved text takes a newer Note that a read of the detail brings. An editor with unsaved text keeps it, and its save meets the usual revision conflict.

### Note saves and drafts

- A sign-out asks before it removes unsaved Notes. The only view of another tab's drafts is the Web Locks list, because `sessionStorage` belongs to one tab. Each tab holds a shared lock named `threadsift.unsaved.<draft key>` for each draft it keeps, and the count is the number of distinct names held or pending there, plus the drafts this tab keeps itself (its own lock may not be granted yet) and the drafts that an older build left in `localStorage`. Two tabs that hold a draft of one Item count once. The web app counts again just before it sends the sign-out and asks again only when the number grew. A browser that cannot list its locks, and a tab whose own lock request failed, asks once without a number. The web app holds the locks only where `navigator.locks` exists, which is every secure context, and the signed-in app is one because of the `__Host-` cookie. Accepted limits: a Note begun after the second count, a tab of an earlier build (it holds no lock), a lock request that fails in one live tab (no other tab sees it), and a tab that the browser discarded with a draft in it (its locks end with it, its draft stays in its `sessionStorage`).
- The field is read-only while a save runs, and the save is kept outside the editor. Otherwise an owner who saves B, types A again and opens the Item once more would lose A: a read sent before the save still answers A, the draft equals it and is dropped, and then B is stored.
- After a save with no answer, the text counts as unsaved even when it equals the last known Note, because the Instance may have stored the attempt or can still store it. A read at the revision of the attempt proves nothing. Only a read above it does, and it asks the owner when the texts differ. After a Keep mine with no answer, the version it was to replace leaves the screen, because Use newer would show it as saved while the Instance can hold the owner's text. After a refresh the page no longer knows of the attempt.
- A draft that `sessionStorage` refuses is held in memory, and the Note says that it is kept only while the page is open. While memory holds an entry for an Item, no read looks into storage, so an older text cannot return. The entry also remembers a removal that storage refused.
- An editor that could not read the stored draft shows the saved Note and leaves the draft stored, so the next editor that can read it offers it. Text that the owner types in between replaces it.
- A kept save is dropped where the drafts of a library are dropped, also in a tab that sees the sign-out of another tab, and a save that is sent after that is not kept. Otherwise the text would come back after the next sign-in.

### Motion

- React pairs two named `<ViewTransition>` boundaries only when one unmounts and one with the same name mounts in the same commit. Two mounted boundaries with one name get a development error, and the browser then skips the transition ([React, ViewTransition](https://react.dev/reference/react/ViewTransition)).
- `WithBreaks` hides each `<wbr>` from assistive technology, because Chromium 156 otherwise puts a space into the accessible name at each one. The text, its copy and its line breaks stay as they are.
- Every List row keeps its boundary except the row of the open Item. A row that got its boundary only when the owner opened it was built again at that press. The link lost the focus, and Back before the Reader had loaded could not return it.
- React skips view transitions that start inside a `popstate` event ([React, ViewTransition](https://react.dev/reference/react/ViewTransition), Building View Transition enabled routers). The route therefore draws the address of a `popstate` in a later task, so a browser Back that closes the Reader runs it back into its row too.
- View transitions and `view-transition-class` are Baseline Newly available since 2025-10-14 ([MDN, View Transition API](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API)). Without the API React commits at once with no motion. Chromium 111 to 124 and Safari 18.0 to 18.1 use the browser's default duration, because they support view transitions but lack [view-transition-class](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/view-transition-class).

### Reading place

- A `wheel` or `touchmove` listener is passive, and the compositor can scroll the slot before the listener runs. The Reader therefore detects the owner's scroll by comparing the slot's `scrollTop` with its value at the previous `scroll` event, not at the moment of the input. The `scroll` event that the browser queues for the Reader's own reset arrives before any input, so it never counts.
- A reading place lives in `sessionStorage`, so each tab keeps its own.
- The movement check, the save delay and the measurement of Reading progress belong to one text revision. When a refresh replaces the text, the Reader starts again at the new revision and saves nothing until the owner scrolls, except that new text that fits on one screen gets 100 at once, as when the Reader opens it. Each save also carries the newest Item revision the Reader knows: the higher of the row's and the detail's, which a Highlight or a Note saved in the Reader updates. The last save of the earlier text carries that text's revision. The Instance refuses it, and the row takes the Item that the refusal carries.
- When the detail holds a higher Item revision than the row, the tab reads the status of the Item once. The row would otherwise offer a mark on a state that is no longer stored, and the Instance would refuse it.
- React removes the Reader's slot after its cleanup, so the slot still has layout during the final save.
- Without a scroll margin, Chromium scrolls the slot up by half its height to show a focused control of the sticky Reader bar, because the bar's controls sit inside the slot's `scroll-padding-top`. Each control of the bar therefore sets `scroll-margin-block-end` to the window's height (`--vh`) ([measurement](decisions-and-evidence.md#reading-place-at-a-close)).

### Post text renderer

- `react-markdown` builds React elements and drops raw HTML by default, so the app has no `dangerouslySetInnerHTML` and no sanitizer of its own.
- When the renderer chunk does not load, Try again reloads the page, which is what Vite documents for a failed dynamic import ([Vite, Load Error Handling](https://vite.dev/guide/build#load-error-handling)). A retried `import()` is not enough. In headless Chromium (2026-11-09) a second `import()` of a chunk whose first request failed sent no new request, and after a deploy only new HTML names the new chunk. The same holds for every lazy screen chunk. Not verified: Firefox, WebKit, browsers that ship the HTML Standard change that stopped caching HTTP error answers in the module map ([whatwg/html#6768](https://github.com/whatwg/html/issues/6768)), and a chunk that is missing after a deploy.

### Comments

- Replies nest as lists inside their parent's list item (the WAI nested-list pattern), because the section is read top to bottom and holds links and buttons. The ARIA `tree` role is for a widget with arrow-key selection.
- On a phone the Reader bar holds up to six 44px controls: Back, Previous, Next, Look settings, the original and More. They fit from 303px. Below 354px the name on Back starts to end in an ellipsis, also when it is as short as "Library". A Playwright script narrowed the window one pixel at a time on an Item opened from the middle of the list and read the overflow of `.rd-bar` in each Style (Chromium 156, 2026-12-23).

## Live regions

- A live region that is inserted together with its text is not reliably announced. A region that reports the result of a press or of a read the owner can try again therefore mounts empty first.
- Orca 51.1 with Gecko may classify a text insertion in an alert as a system event, and its live presenter queues events classified as live-region updates. See [Orca's live region presenter](https://gitlab.gnome.org/GNOME/orca/-/blob/51.1/src/orca/live_region_presenter.py) and [the ARIA alert role](https://www.w3.org/TR/wai-aria-1.2/#alert).
- Orca can discard a queued live message when focus interrupts speech, so a screen moves focus first and announces after focus settles. See [Orca's presentation manager](https://gitlab.gnome.org/GNOME/orca/-/blob/51.1/src/orca/presentation_manager.py) and [Orca's live region queue](https://gitlab.gnome.org/GNOME/orca/-/blob/51.1/src/orca/live_region_presenter.py).
- The count lines of the Library list, the Highlights page and the Import screen have no live role, because a live region on them would read every change of the text, such as a typed key or a polling answer. A separate region reads the count once, after `ANNOUNCE_SETTLE_MS` (a chosen bound), when the answer matches the current search and filters.
- The screen's announcer stays separate from the count, because a read of the list changes the count, and a shared region would replace what the Reader says with that count.

## Settings page

### One setting at a time

- Every setting stays mounted, and all but one carry `hidden`. Typed text, a key or token that shows once, a running upload and a poll would otherwise end when the owner opens another setting. The address alone says which one is shown, so Back and Forward need no state of their own.
- The page reads the setting on show first. The page sends one request for each setting, and a browser runs only a few HTTP/1.1 requests to one host at a time, so the shown one could otherwise wait behind the others.
- `/settings` is one address for two screens: Look beside the list from `--bp-narrow` up, and the list alone below. The address stays `/settings` at every width, so a window that changes width adds no history entry and a link to it works on every screen.

### What a hidden setting may do

- Its work goes on, but it takes no key and says nothing. Escape listens on the whole page, so without this rule Escape in one setting would drop a Daily budget typed in another. A failure that arrives while its setting is hidden is on screen when the owner comes back and is never read out late.
- A new owner key, a key whose activation got no clear answer and a new agent token show once, and leaving Settings loses them. While their setting is hidden, a message of the app with Show stands for each. It has no time limit and never holds the value.
- A form that sends its own request makes its fields read-only until the answer arrives, so nothing typed meanwhile is lost to a clear after the answer. A field is cleared only by the success of a request that sent its value: a failure, a refusal and a removal leave what the owner typed, and so does a save that did not send it (a folder save keeps a typed Git token). Removing the Grok Bot webhook empties the address field only while it still shows the removed address. The sign-in page's key field still clears after a failed request; it is outside Settings and was not changed.
- A sign-out sends once until its answer. The session holds the request and its busy state, not the Menu entry, so closing and reopening the Menu still reads Signing out and cannot send a second request, and Settings’ Sign out of every browser uses the same holder. A press while a sign-out runs sends nothing: the Menu ignores it, and Settings shows its failure text. A second count that is on its way is dropped, and nothing is sent, when the owner presses Cancel in the Menu or leaves the Menu or Settings. Settings ignores Cancel while it sends, so there only leaving the screen drops the count. A Restore upload that this browser holds no fingerprint of says so once, in the status line only.
- A new agent token replaces the form that made it, in Settings and in Bot setup, until the owner closes it, so a second creation cannot take the value off the screen. Revoking that token, or a Revoke all whose answer no longer lists it, closes the value too. The Instance gives a failed creation one of two answers. A refusal says nothing was created. No answer, a gateway error or an unreadable body says that creation was not confirmed, also when the list shows nothing new, because the token may appear later. Settings then marks each row that is new since the attempt and has the name and scopes that were sent. The marks follow each list read and end with the next creation. A reload forgets them. A read of the token list that started before a creation, a revoke, a Revoke all or a budget change is read again when it answers, so it cannot remove the new row or bring back a revoked one. Of two overlapping reads the one that started last wins, and a read that answers after a write never shows a list from before that write: it is replaced by a read that starts after the write, also when it would have taken the answer of a later read, such as the one a Revoke all makes. A creation that a list already shows is not added twice. Every accepted read updates the rows, the marks and the open value the same way.
- The model list ignores a width of 0. A hidden setting measures 0, and storing it would replace the height that the next visit reserves.

### What the list marks

- The list marks only a setting that needs the owner, by the rules of `setting-exceptions.ts`. Each mark is computed from the answer that the setting's own form draws, so a repair takes it away without a reload. A failed read, a new key and a new token stay out of the list, because they belong to this visit and not to the Instance.
- The list starts no check of its own, because a check can cost money. The Obsidian conflicts are read again only while that setting is on show, so their mark is as fresh as the last look at it.

### Model list

- A typed key goes only to the Base URL it was typed for. The key field clears as soon as the Base URL text becomes another address, and a changed Provider clears it too. A saved key never reaches the browser. The Instance uses it when the Provider and Base URL equal the saved ones.
- A list of models draws at most `MODEL_ROWS_SHOWN` matches. A keystroke in the filter took 49 to 66 ms to the next paint with 100 rows drawn, 114 ms with 300, 184 ms with 1,000, 901 ms with 3,000 and 8,961 ms with 10,000 (Chromium 1284px wide, a local `/models` answer of that many ids, one run each, 2026-11-29), which is why the cap is 100.

### GitHub token

The prefilled link to GitHub's new fine-grained token page omits `target_name`, which has a known bug ([community discussion 188111](https://github.com/orgs/community/discussions/188111)).

## The Import screen

- The browser parses the pasted text or the chosen file, so the Instance receives only links.
- The skipped lines are the last element of the page. They appear when Links loses focus, which a pointer press causes before its release, so anywhere higher they would move a control from under the pointer and lose the press. The cost is that after a run, or with a notice, they sit further from Links.
- The Import name needs `crypto.subtle`, which browsers offer only in secure contexts. The `__Host-` session cookie already limits the signed-in app to HTTPS or `localhost`.
- The Provider notice can wait up to 15 s for the `claude auth status` probe, so it sits below the run controls, where its late arrival moves no control.

## The Bot setup screen

- The Instance address comes from the configured public origin and never from the browser's address. The owner may sit on a LAN or `http` address, which the bot refuses, because it runs in Grok's cloud.
- A failed Create token answer proves nothing about the token, so Bot setup says the creation was not confirmed and does not guess from the token list: the token may appear later, and its name proves nothing, because the owner can give any token the name "Threadsift bot".
- Create token makes a token with `add` only. The box "Let the bot read the library" adds `read`, which chat search and X bookmark sync need, and the owner sees that a leaked token then reads every Item. The page never sends scopes. The Instance picks them from the box ([Extension and Threadsift bot](extension-and-threadsift-bot.md#self-update)).
- Pressing Create token again makes the new token the one whose install report the Instance accepts. The earlier token stays valid until the owner revokes it, and the help says so.
- The address help names `THREADSIFT_PUBLIC_ORIGIN` as the way to use another address, because the address shown comes from that setting on both targets and never from the browser's address.

## Installable app and share arrivals

- The app has no service worker. Chromium 156's installability code has no service-worker requirement, web.dev's Install criteria list none, and a `POST` share target that the Instance handles needs none. A service worker would only add offline handling, which the app does not offer.
- After a change to the icon source in the design system, run `pnpm run build:icons`. No check compares the committed icons with the source, because the generator needs Chromium, which the CI `check` job does not install.
- A share arrival's address only selects what to show and never saves, so a forged address writes nothing.
- A share waits in the address of the history entry it arrived on until its card or its link was shown and used, so a refresh, a sign-in or a failed read does not lose it. No other entry gets a copy, because a shared link can hold a secret of another site. A card that shows twice is harmless, because the Instance saved the Item before it redirected.
- A new Item pasted on another page goes to the Library with the address of a share, because only the Library holds the row that the Paste card shows. When the owner has left the page of the Paste before its answer, nothing opens. An Item whose delete is on its way cannot open either, so its card stays on the page and follows the Item there while the card shows it.
