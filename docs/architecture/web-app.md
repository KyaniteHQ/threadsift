# Web app

## Delivery and headers

- `zod-jitless` stays the first import of the web entry. Without it Zod probes `new Function`, and the Content-Security-Policy reports a violation on every load.
- The policy allows no inline script or inline style, and no foreign host except the two frames of [the official boxes](fetchers.md#the-official-boxes-of-x-and-reddit). So the theme script is a linked file, `assetsInlineLimit` is 0, fonts are files of the build and Base UI runs with `disableStyleElements`.
- The page sends `Referrer-Policy: same-origin`, because `no-referrer` makes a form posted to this origin send `Origin: null`.
- `frame-src` also names `'self'`, for the one page that draws diagrams. A source with a path needs a host, and the build does not know the host. The app's own page refuses every frame, so `'self'` opens that page only.
- `/diagram` is one file with Mermaid and our script inside, built by `diagramPagePlugin`. A sandboxed frame has an opaque origin: a module script there needs CORS, and its requests carry no cookies, so a login in front of the Instance would refuse each file that it asks for. One file asks for none, so no header of the other files changes.
- That page sends a policy of its own (`DIAGRAM_POLICY`): `sandbox allow-scripts`, so it is as closed when somebody opens its address, and `default-src 'none'`, so it loads and sends nothing. `script-src` has to allow inline scripts in the header, because the container does not know the build. A second policy in the file names the hashes of its two scripts, and a browser obeys both, so a script that a diagram smuggles in does not run.
- The policy enforces Trusted Types and allows no policy of its own (`trusted-types 'none'`), so nothing may write HTML from a string. The browser build of `decode-named-character-reference` does, and the Reader would fail on a text with `&amp;`, so `entitiesFromTable` in `vite.web.config.ts` takes its table build, about 12 kB more after compression. Search a new package's browser build for `innerHTML`.
- Browsers send what they refuse, and their crash and deprecation reports, to `/api/browser-reports`. Only the owner's session may write there, so a stranger cannot fill the log. The log line leaves out queries, foreign addresses and the sample of the page, and reports that an extension caused are dropped.
- On Cloudflare the page and its files carry HSTS for a year, without `includeSubDomains`, because the owner's other hosts are not ours to decide about. The container sends none: HSTS covers every port of a host name, and a home server often serves another app there over plain HTTP. Whoever ends TLS sets it.
- Sign-out sends `Clear-Site-Data: "cache"` only, which also drops pages kept for Back. `"cookies"` would end the owner's sessions in other apps of the same domain, Cloudflare Access among them, and `"storage"` would erase the Look and a choice not yet saved. The app clears its one cookie and its library entries itself.
- The Worker configuration leaves `not_found_handling` unset, because single-page mode answers a missing asset with HTML and 200.
- There is no service worker.
- The `vendor` chunk holds the packages the first page needs, so a release that changes only app code leaves its address, and the browser's copy, as they are.
- The page preloads `/api/session`, because nothing draws before that answer. So the first session read of a page is dated from the start of the page, or an old answer could pass for a newer one after a Restore in another tab.
- A lazy chunk that failed to load needs a page reload, because Chromium sends no request for a repeated `import()`.

## CSS

- Every stylesheet goes in the layer `components`, before Tailwind's `utilities`. Tailwind's default theme and Preflight are off, so `p-4`, `text-xs` and `sm:` do nothing and give no error. The names that work are in `design/system/theme.css`.
- `BarsAway` watches the scroll by script, because a scroll-state query sees only the scroller's own children, and the bars stand beside it.
- The library holds its first draw until the notices and the waiting links have answered, for a second at most (`useNoticesSettled`), because they stand above the list and would push it down.
- Never use `dark:`. It follows the system, not the owner's Theme.
- A class name that is also a utility, such as `table`, `grid` or `hidden`, gets the utility.
- All Styles share one markup. When a Style reads its parts in another order, change the order in the DOM: CSS `order` leaves the keyboard and the screen reader behind.
- A layout rule starts with `.app[data-style=…]`, because `html` carries `data-style` too and has no `data-bp`.
- `design/system/faces/cutive.css` repeats Fontsource's Cutive with other ascent and descent values, because the font's own put its capitals a fifth of an em above the middle of the line. `Cutive Fallback` holds the same correction, so change both together.
- Floating parts draw into the app root or the topmost modal `<dialog>`, never into `body`. There the `data-*` rules do not reach them, and an open dialog makes them inert.
- The theme script takes the browser bar's colour from the `--bg` of each Style when the app is built, and keeps it equal to the chosen Theme and Style. The build also writes the colour of the default look into the manifest (`web/manifest.json`), which can hold only one. An icon change needs `pnpm run build:icons`. No check covers either.

## smart-fonts faces

- `design/system/fonts` holds files of [smart-fonts](https://github.com/blakecyze/smart-fonts) at commit `e411a337237bb3b5b87166998970bffef927ca0d`. Geist Hex and Geist Markdown are its published files. A browser draws a run of text in one face, so inline code needs one file with both effects: `python source/build.py --mix hex shortcuts --mono --name "Geist Hex Shortcuts"` in that commit builds it, byte for byte.
- `override-colors` in `smart-faces.css` names colours by their place in the file, so a new build of a face needs them read again. Any `letter-spacing` but 0 turns the effects off.
- The faces have Western European letters only. Another letter, such as `ş`, comes from the fallback face, and formatting in the Note field skips it.
- The import of `smart-faces.css` is in `web/src/app.css` and not in `system.css`, because the Extension also loads `system.css` and would ship the files unused.

## Read and write deadlines

Every write names a deadline, because Chromium keeps an unanswered POST open for minutes. Build it as a `WriteDeadline` from the time the Instance may take: it adds the margin that lets a late answer arrive. Only the guarded delete passes no margin, because it sends the same request again. After a write that got no answer, the change may be stored, not stored or, on Cloudflare, where a disconnect can cancel the handler, half done. So the screen claims none of these.

## Addresses and history

- Only `useRouting` writes browser history. The back control pushes an entry instead of calling `history.back()`, because the entry behind an Item can be any page. An entry of the Contents is a link to its section, but a plain press only scrolls and writes no history.
- Late work keeps the number of the visit it started in, because Back can reach an equal address.
- Set the route and the session view only inside a transition, or the fallback replaces the current screen.

## Freshness

TanStack Query holds what the web app reads of the library. `queries.ts` in the store owns every query that asks the Instance. `known-items.ts` owns `KNOWN`, one copy per Item that every list draws its rows from. `library-items.ts` decides what is read again after a change to an Item and when the tab is seen again; the Reader, the Waiting links and the tidy line only read their own query again. These defaults of TanStack Query would break a rule here:

- It joins a read that still runs when that read becomes outdated, and would show the answer from before the change. So call `readOnceMore`, which lets the read end and then reads again, because a large import changes Items faster than a long list is read, and a read that is stopped each time never ends. A next page that waits goes before the owed read, so `readOwed` starts that read only a timer after the screen was told. Where the old answer would undo what the screen already shows, such as a link just added, a removed Waiting link or an edit in the Reader, call `readAgain`, which stops the read first. TanStack Query's own rule for a tab that is seen again joins too, so `seenAgain` takes its place. Only `statusQuery` keeps that rule, and asks at once only when its next read is due.
- It reads as many pages again as were loaded, so new links in front would push the last rows off the list. `listQuery` reads on until the former last row is covered. `WAITING` does not, because one import can put thousands of Waiting links in front. It reads on only for a link whose **Fix address** field is open (`keepWaitingLink`), or the typed address would go with its row.
- It keeps the answer of a query that no screen shows any more until a timer runs, also with `gcTime: 0`. An Item or a View that is opened again at once would show that old answer and ask for nothing. `dropLeftQueries` drops a query when its last user is gone.
- It pauses a call when the browser says it is offline and sends a failed read again. An Instance on the same network needs no internet, and a failure shows at once, so both are off.

Outside the query store, `whenSeenAgain` in `seen-again.ts` is the one signal for a tab that is seen again. The Settings sections (`useReadAgain`), the look (`look-queue.ts`) and the day that ages count from (`useToday`) use it. A field that holds typed text keeps it when its section is read again, and a look choice that the Instance has not stored wins over the one it has.

A tab gets copies of one Item out of order, so keep the copy with the higher Item revision. An Item's status and wait come from its open jobs, which raise no revision, so at an equal revision keep the copy that was asked for last. The answer of a save or a delete counts from when it was sent. Opening an Item raises no revision either, so a copy that says opened wins on that alone. An Item opened anew while this tab still saves its Note is read after that save ends, or it could show the Note from before.

## Delete and Undo

While a delete waits, its row stays in the list as `DeletedRow`, with **Undo** and without a link, and the message offers the same Undo. `withoutHidden` keeps such a row in `items` and takes the Item out of `known`, so nothing opens it, steps to it or asks about it. The row goes when the delete is sent and comes back when it fails. If its Undo had the focus, the focus moves to the next row.

A delete waits 8 seconds in the tab before the Instance hears of it, so no deleted state exists on the Instance. A tab that closes or reloads sends its waiting deletes at once with `keepalive`, because the owner had already pressed **Delete** and nobody is left to press Undo. Two waiting deletes of Items that are related go out together then, so the first can raise the revision of the second, which is refused and stays. A sign-out keeps the Item, and so does a browser that crashes. A delete that got no answer is settled only by an answer about that Item: deleted, gone, changed or too late.

The removal of a Waiting link waits the same way (`createWaitingRemovals`), and a closing tab and a sign-out treat it like a delete. It names the `claim` that the link was read with, and each save and each try of the link changes that. So a link that was saved again in between stays, also when another tab or device saved it. One that the sweep tried in the same seconds stays too, and the page says that it changed. Saving the link again in this tab stops its removal at once.

## Selected passages

- A triple-click in Chromium and WebKit ends its selection at the start of the next block, which can lie outside the text. So `draftOf` looks at which words are selected, not where the selection ends: words of one text only make a Highlight, and the range is cut to that text. Labels of buttons, hidden words and the box itself do not count.
- **Copy** in the box gives the words that the page shows (`copiedText`), not the quote, because a quote also holds hidden tags and would say `10<sup>36</sup>`. A raised word is copied as `10³⁶`. What the Reader adds or hides is left out, apart from parts with `data-copied`, such as the header line of a quoted post on X. A passage without a drawn tag or a formula, or wholly inside hidden words, is copied as its quote.
- A folded code block goes into a Highlight with its hidden lines.
- WebKit empties the selection when the focus moves into the box, so an empty selection closes the box only while the focus is outside it.
- A Highlight holds a place in the text that the Instance projects, so `projectDom` must read the same text from the page. What the Reader adds to a post, such as the line above a code block or the name of a box, is a button, an `input` or carries `data-projection-ignore`. What it draws in another form stays in the page: the `[!NOTE]` of a box, the tags of a raised word and the source of a drawing are hidden and still count. A drawn formula leaves out its drawing and keeps its source. `reader-text.test.ts` compares both sides, so add each new form there.
- `CodeText` cuts the coloured code where a Highlight starts or ends.

## Code, boxes and links in a post

- `Block` in `PostTextComponents` is the one place where the language of a code block chooses how it is drawn.
- A `mermaid` block is a `CodeBlock` with its drawing beside the code. The code stays in the page, hidden so that find in page and a Highlight still open it. `useDiagram` asks for the drawing when the block comes near the screen. The code shows again when the frame answers `failed`, answers nothing for 10 seconds or loads a second time, and the frame goes.
- Mermaid 13 draws to text without a page, so the frame exists for safety only ([Diagrams of a post](security-model.md#diagrams-of-a-post)). Each diagram has its own frame, and the browser's copy of the page serves them all.
- The frame always has `color-scheme: light`, also in the dark Theme, because a browser paints a white ground behind a frame whose scheme differs from that of its page. The drawing takes its colours from the page's tokens.
- A drawing uses the device's own font, because the frame loads no file. It gets narrower only down to `SMALLEST_SCALE` and then scrolls in its own box.
- `sugar-high` loads with the first code block that names a language. The Reader draws from its tokens, never from its HTML. Code stays plain when the tokens do not add up to it, when it is longer than `COLORED_MAX` and when the chunk does not load.
- The fetcher stores a box of an article as `> [!kind] Title`, always with a title, and GitHub writes `> [!NOTE]` alone. `rehypeCallouts` takes any kind with a title and the five kinds of GitHub without one. A post on X keeps the characters as written.
- A stored text can hold HTML tags, and the Reader shows them as text. `rehypeRaisedText` draws only `sup`, `sub`, a `br` in a table cell and the title and description of an `svg`. It never copies an attribute, and a tag without its partner among the same siblings stays text. So does an `svg` with words outside the elements that hold them, because prose can name the tag: “wrap it in `<svg>` tags”. The quote of a Highlight and the line under a search result show the tags, because both come from the stored text. A Cover and the contents write raised numbers and short formulas as `10³⁶` or `2^(1/2)`, because `1036` says something else (`raisedInPlainText`). Ordinary words stay plain.
- A link such as `#install` goes to the heading with that GitHub slug in the same post, and the address does not change, because a fragment would be a new place in the app. When the post has no such heading, the words are drawn without a link.

## Formulas in a post

- The parser knows no formulas, because the Instance projects the same text and a Highlight would move. `rehypeFormulas` finds them in the parsed tree. Markdown has eaten some of the TeX by then, so the TeX comes from the source by position, and a formula stays text when the source and the tree do not show the same letters.
- So the plain text, and with it each saved quote, lacks characters such as `\{`. `exactQuotes` puts them back where a person reads them: in the quotes of the Reader, **Copy**, the line under a search result and the note files of an Export. It replaces only whole formulas, in the text and at the place that the Highlight names. Nothing saved or sent changes, and a Highlight that is no longer found has no place, so it shows the saved quote.
- The words of a Cover keep the loss. They are made in another way, so the place of a formula in them is unknown, and a stand-in for the formula changes how Markdown reads the words around it: `[Lemma 1]: $a + b$` becomes the definition of a link and disappears.
- The Highlights page, the newest Highlight on a Cover and a search that finds a Highlight have only the quote, and reading a text takes 2 to 4 ms per kB. So `shownQuotes` makes one more database call, only when a quote on the page holds two `$`. It reads only texts that do not hold the quote letter for letter, the smallest first, 40 kB in all, and keeps the last 100 texts read, so a repeated read parses nothing. A quote beyond that, or in a text kept in a file, shows as saved. The answer for one Item alone, such as after a retry, also carries the saved newest Highlight until the next read of the list.
- Two `_` or `*` in different formulas make the words between them emphasised. `rehypeFormulas` drops an emphasis that starts or ends inside a formula. About 30 of the 272 formulas of one article needed this.
- The rules for a `$` are those of Pandoc and GitHub, made stricter: no letter touches the outside, except in scripts that write no spaces, and words in plain language are no formula. In doubt it stays text. A post on X keeps its characters, because `$` marks a stock there.
- A formula whose lines start with `-`, `+` or `#` stays text, because Markdown has made a list or a heading of it.
- Temml loads with the first formula and draws MathML with the DOM, which needs no exception from the policy. Its `maxExpand` alone is no protection: a formula of 6 kB with one long macro used up the 2 GB of a Node process. So `drawFormula` refuses every definition of a macro, and also links, pictures, deep nesting and formulas with too many parts. It refuses `\cancelto` because its arrow is a `data:` picture, which the policy blocks. `\sideset` and `\pmb` write a `style` attribute, which the policy blocks too: the first is refused, and the second is drawn as `\boldsymbol`.
- The source lies over the drawn formula, transparent and hidden from a screen reader, so selecting and finding work on it. It holds the plain text, because a Highlight takes its place from it. So `useExactCopy` answers the `copy` event when the selection lies in one text and holds a whole formula: it gives the words of **Copy** (`copiedText`) and their HTML. Every other selection is the browser's own copy, with the loss. A triple-click ends at the boxes around a drawn formula in every browser, whatever `user-select` they have, so `useWholeParagraph` selects the whole line of the paragraph when it holds a formula. The drawn part carries `data-projection-ignore`. A screen reader gets the MathML.
- Chromium keeps the box that a brace or an arrow had before it was stretched, and leaves out each part that falls on a raster tile outside that box, so a brace ends partway through its expression. This depends on the place on the screen and not on the font. Two transparent shadows far to the left and right of the sign widen what Chromium paints. They go when Chromium stretches the box. `check:screens` looks at both ends of each stretched sign in the sample post with formulas.
- No math font ships. Without one on the device, large brackets and roots keep the size of a letter.

## Notes

Typed text that is not saved lives only in the Note field, or in the box of its Highlight, so it goes when the Item closes, the page reloads or the session ends. The box stays open over unsaved text: a press outside, Escape or another Highlight does not close it, and the cross in the list does not remove its Highlight. A save that fails while the Item stays open keeps it in the field and says so. If the Item was closed first, a message names it, but not after the session ended, because the sign-in page shows no title. After a save with no answer, the text counts as unsaved until a read shows a higher revision. While a Note or a pasted text holds unsaved words, the browser asks before it reloads the page or closes the tab (`use-leave-question.ts`). Closing the Item inside the app does not ask.

## Notices of the library page

A failure that only Settings shows is not seen for weeks, so `library-notices.ts` answers with `GET /api/waiting-links` what the library page has to say: background work that stopped, a saved key that cannot be opened, a Daily copy or a check that fails, sorting that failed three times in a row, a text that storage lost, bookmarks that no longer sync, posts that the Daily check removed and new access. All its reads share the one batch of that route.

- A notice about a state ends with the state and has no **Dismiss**. A notice about an event has an `at`, and a dismissal covers everything up to that time, so a later event shows again.
- `services` already names a service that Items wait for, so the notice of its key is left out then. For X it names only the reader that is tried now, and `waiting` counts every link that waits, whatever its note says.
- Every dismissal is one row `seen/<kind>` that only moves forward, so an older tab brings nothing back. For sorting its number is the id of the newest failed task, not a time. `seen/tidied` and `seen/corrected` hold the id of a dismissed Tidying and of a dismissed Correction, and `standingReads` leaves out every run up to that id, so the one before does not come back. Its Undo route still answers, but no page offers it.
- A state that nothing can end any more must not show: the failed Daily check counts only with a token that opens, and failed sorting only with a Provider. An AI task that was overtaken counts as neither success nor failure.
- The sweep runs once a minute. A container that was off for a day has not swept yet when it starts, so `startedAt` holds the notice of stopped work back for 15 minutes.
- The page asks each minute while a link or a service waits and every 10 minutes otherwise, so an open tab learns of a failure too.

## Many links

- A run of many links writes what it has sent to the browser's storage before each batch (`link-runs.ts`), and holds a Web Lock while it runs. A page that opens waits for that lock, so it shows the rest of a list only when no other tab still sends it. The entry goes when the whole list was sent, when a new run holds every link that was left, on **Dismiss**, at the sign-out and when another library is entered. On plain `http://` a browser has no Web Locks, so a second tab can show a list that still runs; sending it twice adds nothing twice.
- The paste field holds one line. A pasted text or a file with several links fills it with the links, and the run takes the links that were read and not the text in the field: a link can end in a character that is cut off a link in running text.
- After a finished run the field holds the links that were refused or are too long, because the card names only the first five and they are stored nowhere. A field that the owner changed during the run stays as it is: on send the field shows exactly the links that go out, so a comparison of the text finds every change.
- A single link is no run. When its save fails after the person left the page with the paste field, a message names it (`tellUnsaved`), with **Try again** unless the address itself is refused. Only the last try of a link speaks, and a try that saved it closes its message (`newTry`). An address typed into **Fix address** is named too. The message goes with the tab and at the sign-out. It stays silent about a link that became a Waiting link.
- A run belongs to the page that started it and ends with it. A batch whose answer is lost is sent once more, and Try again sends it again: the Instance answers `known` for the links it saved.

## Settings page

- Every setting stays mounted and hidden, so typed text, one-time keys and running uploads survive a change of setting. A hidden setting takes no key press and announces nothing.
- A Restore upload belongs to the tab, not to the page (`running-upload.ts`), because it goes on after the owner leaves Settings. The next visit joins it.
- The list of settings starts no check of its own, because a check can cost money.

## Live regions

Mount a live region empty and fill it later, because a region inserted together with its text is not reliably announced. Move the focus before you announce.

## Language of saved text

The page is English and saved text can be in any language, so each element that shows saved text sets `lang` with `languageOf`. A null code gives an empty `lang`: HTML's "language unknown", which stops the inherited `en`.

- The model names the language of the post, `languageCodeOf` keeps its primary subtag, and `digests` stores it as `post_language` beside `language`, the reading language the Digest was asked in. Both are null for a Digest that a caller sent.
- `postLanguage` is null once the Item has a newer text than its Digest. The title of a row and of the Reader is the Digest's, so it takes `digestLanguage`.
- Comments, Notes, the newest Highlight in a row, reasons of Related Items and titles in messages are of unknown language. Topics, Tags, authors and websites are names and set nothing.
- An English label inside the post text, such as the fold button of a code block or the name of a scrolling table, sets `APP_LANGUAGE`. The name of the paste card is an attribute of a box with English buttons in it, so a saved title there is read as English.
