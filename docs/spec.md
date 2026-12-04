# Threadsift: v1 spec

Each bullet states one behaviour of v1. A feature the code does not build yet appears only under Hosted product and Later. [The architecture index](architecture.md) lists the pages that hold the mechanics and the status of each part. [Decisions and evidence](architecture/decisions-and-evidence.md) holds the reasons and measurements, and [HTTP interfaces](architecture/http-interfaces.md) the route rules.

## Contents

- [Goal](#goal)
- [Release order](#release-order)
- [Product](#product)
- [The Extension](#the-extension)
- [Settings, look and layout](#settings-look-and-layout)
- [Design](#design)
- [Ingest flow](#ingest-flow)
- [Fetchers](#fetchers)
- [Comment filter](#comment-filter)
- [Agent output per Item](#agent-output-per-item)
- [The library page and the Reader](#the-library-page-and-the-reader)
- [Highlights, Notes and the Highlights page](#highlights-notes-and-the-highlights-page)
- [Export, backup and restore](#export-backup-and-restore)
- [The library wiki](#the-library-wiki)
- [AI providers](#ai-providers)
- [Grok Bot](#grok-bot)
- [Obsidian vault mirror](#obsidian-vault-mirror)
- [Access](#access)
- [Interfaces](#interfaces)
- [Install and deployment](#install-and-deployment)
- [Hosted product (after the first release)](#hosted-product-after-the-first-release)
- [Later (not in the first release)](#later-not-in-the-first-release)

## Goal

Threadsift has two aims:

1. A free, open-source app that anyone can self-host, with a container or a Cloudflare deploy button.
2. Later, the same app as the owner's own hosted product, with its own pricing.

## Release order

| Release | What it is |
|---|---|
| First release | The self-hosted open-source app, one owner per Instance. It ships as a container image (Podman or Docker) and as a Cloudflare deploy button on the same day, and the browser smoke spec runs on both. |
| After it | The hosted product, once its pricing and the AI and content terms are settled. |
| Later passes | A desktop app and mobile apps. The web app comes first. |

## Product

- **Name and licence.** The product is Threadsift. The licence is AGPL-3.0-only. The required CLA check verifies that outside contributors have signed the contributor licence agreement.
- **App type.** A public web app with an owner login. Each connected agent gets its own token. The app needs a public HTTPS address so that Grok Bot can reach it.
- **Static files.** The container sends the document security policy on every page. Browsers can cache hashed assets as immutable and must revalidate other static files ([Web app](architecture/web-app.md#caching-and-headers)).
- **Search engines.** Every answer of an Instance, on both install targets, carries `X-Robots-Tag: noindex, nofollow`, so a search engine does not list the Instance's address. The one exception is the 400 that the container's Node server writes for a request it cannot parse as HTTP. The Instance answers 404 for `/robots.txt`, because a crawler that `robots.txt` keeps out never fetches a page and never reads its `noindex` rule ([HTTP interfaces](architecture/http-interfaces.md), Search engines). On Cloudflare the platform can answer `/robots.txt` before the Worker runs: a domain on the Free plan with no `robots.txt` of its own gets Cloudflare's Content Signals Policy, a file of comments that holds no rule ([Cloudflare docs, Managed robots.txt](https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/)).
- **Intake.** One link at a time through the paste box, the Web Share Target, the Extension, the HTTP API, MCP or Grok Bot, plus an Import of many links at once.
- **Import.** The Import screen at `/import`, opened from the Import entry of the Instance menu, takes a pasted list or a CSV or text file, shows its progress and resumes a list it imported before ([Web app](architecture/web-app.md), The Import screen). The screen has two labelled parts, the Links field and a file choice. Reddit's saved-posts CSV export goes in through the list import as Link-only Items.
- **Import file.** A file whose first line names a `permalink` or a `url` column is read by that column, one link per row, and any other file is read one link per line. Choosing a file replaces what the Links field holds.
- **Start import.** The Import screen draws Start import from the first visit. It is unavailable while the list holds no link, while the check of the list runs and while a chosen file is read, and a line beside the button says which.
- **X bookmarks.** The Threadsift bot sends the post ids of the owner's X bookmarks, in a sync and in a one-time import of all bookmarks, and the Instance fetches each thread through the chosen X reader. With `x-api` chosen, only the X API limits bound what a large import spends, and the links past the day limit wait for the next UTC day.
- The sync routine starts paused ([Threadsift bot setup](../bot/setup.md)), runs every 3 hours once the owner turns it on, reads at most 20 pages of 100 ids, and reads the bookmark list only, so folders are not imported. It skips remembered ids and repeats within the run. Each clean nonempty run remembers the ids from its first 20 pages first, then keeps older remembered ids up to 2,000 distinct ids. A deleted Item can return once its id leaves this window. Sync stops after a page ends in a remembered id or the previous first page loses one bookmark and pulls another into its place. The first sync after a single-id upgrade uses the old stop position. A later removal can cost more reads while that first window is small. A newly bookmarked post below the pages read needs Import all.
- **Tags.** The UI has no Tag editing. The Provider's Digest checks the existing Tags and Topics before it creates one, so near-duplicates do not appear. A caller-sent Digest sets its own Tags, and a Digest the Threadsift bot writes does not see the Tag list. Proposals keep the lists clean over time.
- **Comments.** A high-pass filter keeps a comment only when it adds something, with no fixed count.
- **Threadsift bot.** A public Grok Bot template that any Grok Bot user can install. Its skill files live in this repository.
- **Reddit.** Thread content comes from the owner's own signed-in tab (the Extension) and, in the self-hosted builds, from the owner's connected Reddit account and then the Arctic Shift archive. The server fetches no thread from reddit.com otherwise. In a Reddit tab the Extension reads a thread on a Save press and, only while "Fill saved Reddit items" is on (off by default), when the tab loads or navigates to a post or comment, a background tab included ([Reddit post or comment](#reddit-post-or-comment)).
- **Delete.** The owner can delete an Item from the Reader, after a confirmation. Deleting removes the Item, its Digest, its stored images, its Highlights, its Note and the Log entries that name it. Agents use `DELETE /api/items/:id`.
- **Search.** Full-text search covers title, post text, Kept comments (not the comments the Reader shows before a Digest covers the thread), the Digest's clean title, Summary, Tags, a GitHub repository's description and topics, Highlights and Notes. The search box waits for a pause in typing. A one-character word matches a whole token. Longer words match prefixes, and every word must match.
- **Who changes what.** The owner changes only Read state, Highlights and Notes, accepts or rejects Proposals, and can delete an Item. The agent sets everything else.

## The Extension

- A browser extension for desktop Chrome and Firefox 140 or newer saves the page in the owner's own tab in one click. Firefox for Android is not supported.
- Any http or https page works except a page on x.com, twitter.com or github.com, a page on a link shortener's own address (`bit.ly`, `t.co` and the other short-link hosts) and a Reddit page that is not a post or comment. The server refuses those, and the Extension says it cannot save them.
- When the Instance refuses to replace an Item’s saved content because the token lacks Delete, the popup says the saved copy was kept. It tells the owner to create a token with Read, Add and Delete.
- On a Reddit thread it sends the thread's `.json` with the answers for the replies behind its `more` stubs, and falls back to Defuddle's Reddit extractor when that request fails or its answers cannot be assembled into one thread.
- A page capture is sent only when the tab still holds the page the Save started on, with a hash, a tracking parameter or a trailing slash the page adds itself ignored. When the tab moved to another page meanwhile, nothing is sent and the Extension says it could not save.
- With "Fill saved Reddit items" on, a Reddit tab that loads or navigates to the post or comment of a Reddit Item without a saved thread fills that Item. A tab that was already open when Fill was turned on needs a reload. In Firefox, Turn on also asks for the optional browsing activity data permission, because Fill sends the Instance the address of each Reddit post or comment page a tab loads or navigates to; Deny leaves Fill off.
- In the self-hosted builds, the Extension's Connect Reddit button connects the owner's Reddit account ([Connect a Reddit account](guides/reddit-account.md)).
- The owner enters the Instance's address and an agent token on the Extension's settings page. The Extension requests that one host at each Save whose address and token pass the page's checks, and the browser asks permission only when the Extension does not hold the host yet.
- After it saves them, the Extension's worker sends one request with that address and token, and the settings page says what came back: the address and the token work, the name was not found, the connection was refused or timed out, no secure connection could be made, the browser could not connect, the address is not a Threadsift Instance, the Instance is older than the Extension, the token was refused, the token lacks the Read and Add scopes, or the check did not finish ([Extension and Threadsift bot](architecture/extension-and-threadsift-bot.md), Check the address at Save settings). When the check fails, the fields keep what the owner typed.
- A changed address needs its agent token: the settings page does not keep the saved token for another address and saves nothing until the owner enters one. Another port, or `localhost` in place of `127.0.0.1`, is another address. A change of case or a trailing slash is not.
- When a save cannot reach the Instance, the popup names the cause the browser reports: the name was not found, the connection was refused or timed out, or no secure connection could be made. Without a reported cause it says it could not reach the address.
- The Extension holds only the `activeTab`, `scripting`, `storage` and `webRequest` permissions, the last to read why its own call to the Instance failed. It asks for the Instance's host at Save settings, and for more only for the two Reddit features ([Extension and Threadsift bot](architecture/extension-and-threadsift-bot.md), Permissions). It saves one page per click and never crawls.
- One command builds the Extension's Chrome and Firefox store zips and the source archive that Firefox Add-ons reviews, checks both zips, fails when a store's listing text gives no reason for a permission, a data collection permission or a host permission of that store's manifest, and rebuilds both from the archive; the gate runs it ([Extension and Threadsift bot](architecture/extension-and-threadsift-bot.md), Package for the stores). The owner uploads the first version to each store by hand; the release workflow submits each later stable release to both, and neither a release candidate nor a stable release older than the newest ([Extension and Threadsift bot](architecture/extension-and-threadsift-bot.md), Extension release).

## Settings, look and layout

- **Masthead.** Every signed-in screen opens with one bar: the wordmark, the links Library, Index, Highlights, Proposals and Log, the Look button ("Aa") and the Instance button. On the library the wordmark is the page heading; on the other screens it is a link to the library. The link of the screen on show is marked as the current page; a Topic page marks Index, and an open Item marks Library. The bar stays in place while the screen under it scrolls. Under 760px wide, and at any wider width where the links and the two buttons do not fit on one row (a larger browser font size, a wider Font), the links leave the bar and a Menu button opens one menu with the five links first and then the Instance menu's entries; the Look button and the Instance or Menu button stay on screen at every width. An Item open full screen covers the bar. The bar has the same left and right edge on every screen and in both Layouts (see Pages and widths). A page has one banner landmark, the bar.
- **Instance menu.** The Instance button, which shows no address, opens a menu with a line that names the Instance's address the owner is signed in to, the links Instance settings, Agent tokens, Backup and Import, and Sign out. Agent tokens and Backup open those sections of Settings and move focus to the section's heading. The entry of the screen on show is marked as the current page. Escape closes the menu and returns focus to the button; a press outside closes it and leaves focus where the press put it. The menu, like the Look panel, closes when the screen changes and when an Item covers the bar; it stays open when the library opens the first unread Item under it, and the Look panel and the menu are never open together.
- **Pages and widths.** Index, Highlights, Proposals, Log, Import and a Topic page open under the masthead in one column, 880px wide, with the page's name as its heading; Settings uses a 1120px column, and its form fields stop at the reading measure, as its paragraphs do. Topic overviews, Known disagreements and Import help wrap at the page help measure. A Topic page has a link back to the Index. The masthead never moves: on every screen and at every width its row spans the window, the wordmark starts one side padding (24px, 16px under 760px) from the window's left edge, and the last button ends one side padding before the right edge, less the room of a classic scrollbar. The List fills the window: its three panes have no cap, the filter pane's surface starts at the window's left edge, the reader pane ends at the right edge, and the filter pane's content starts on the wordmark's line. The filter pane is 264px wide (320px from 2560px wide, growing from 2112px) and the item list 420px (560px from 2546px wide, growing from 1909px), both before the room the Reader keeps (at least 480px), which makes the item list 336px at 1080px wide and 356px at 1100px, and 420px again from 1164px; the reader takes the rest, with its reading column centred. In the reader pane the Reader bar's controls stay within 960px, centred in the pane, and the bar's rule spans the pane. The Grid and every page sit in one frame, centred: the room of 6 cards at their 320px minimum, their gaps and the grid's start rule (1,921px with the Library Style), plus the page's side padding. The content of the Grid and of every page starts on one line. When the room left of a classic scrollbar's gutter is no wider than the frame, that line is the wordmark's, on every screen and in both Layouts; when it is wider, the content is centred in the frame and the wordmark stays at the window's edge. Each empty page and the empty library show one heading, one line and, where a place helps, one link ([DESIGN](../DESIGN.md), Empty state). A page's heading, its Back link and its first field start on that line; the page's column keeps its width and is not centred. The grid fits as many columns as the cap allows, 6 at most. The search field is at most 720px wide. A scrollbar that takes room (a classic scrollbar) moves nothing: the Grid, every page and the sign-in screens reserve its room whether or not their content scrolls, and the layout follows a change between classic and overlay scrollbars at once. The Reader's scroller reserves the room too, so the title of an Item keeps its place when the text makes the Reader scroll. In List from 760px wide the item list reserves the room too, and from 1080px wide the filter pane does, so a search or a filter that leaves few rows does not widen them. The Look panel shows a scrollbar only when its content outgrows it.
- **Settings page.** A rail at the start lists the eleven sections (Password, AI, X posts, GitHub token, Grok Bot, Threadsift bot, Reddit archive fill, Reddit account, Agent tokens, Obsidian, Backup) and marks the one in view (the first one while none has reached the reading line). Each rail row is a whole-row link to its section, 44px tall on a touch device, and a followed link moves focus to the section's heading. Each section has two columns: its heading and description at the start, its controls at the end; under 1080px the two columns stack. Under 760px the rail becomes a "Jump to section" button, pinned under the masthead, that opens the same list as a menu; Escape, a press outside, Tab out of it and a wider window close it. On a window too short for the rail, the rail scrolls. A help line, and a list of steps, wraps at about 75 characters. A command the owner copies wraps instead of scrolling sideways, has a Copy button, and draws a part in angle brackets, such as `<container>`, as a placeholder to replace. The Agent token scopes are a vertical list of checkboxes, each with a line that says what the scope allows. The X posts status (Grok Bot, grok CLI, Version, Skipped version) is a list of terms and values. The Obsidian settings are a section of this page, and `/settings/obsidian` opens Settings at that section and shows `/settings#obsidian`.
- **Layout and reader.** The browser saves the Layout. List is three panes (filters, item list, reader); Grid is a card grid. The Layout toggle, two radio buttons beside the search field, switches it. From 760px wide they read "List" and "Grid" beside their icons; under 760px they show the icons alone, with the name as a tooltip below the control on hover and focus (Escape hides it, also while the search field has focus, and the tooltip shows again on the next hover or focus). The toggle is there while the library is empty and while its first load has failed. From 1080px up, a Grid Item opens in a centred Sheet over the dimmed Grid. A button in the Reader bar expands the Sheet into a page at the same address, without adding a history entry. The page stays until the owner leaves that Item or reloads the page. Below 1080px, Grid opens the page directly. Under 760px wide, items always open full screen. In List, in every Style, the item list pane (its search area, list head and rows) is on the surface colour. On every other page the list head and the area around the search field show the page background in both Layouts.
- **List panes.** From 1080px wide, in List, two handles part the three panes: the filters from the item list, and the item list from the Reader. A handle is a separator with a name ("Resize filters pane", "Resize item list pane") and its width in pixels as its value. It takes a drag with the pointer or a finger, the arrow keys (16px a press, 64px with Shift), Home (the pane's smallest width) and End (its largest), and a double press or Enter puts the pane back at its default width. Escape during a drag puts the pane back where the drag began. A handle shows a grip of small squares at rest; while hovered it shows a darker grip and a line in the control line colour, and while focused or dragged an accent grip and line. On a touch device (`pointer: coarse`) the grip and line stay on the divider, and the touch area is 31px wide at the filters handle and 40px at the item list handle: it spans the padding of the two panes beside the divider and covers no row control or picture. The handles stay on screen at every width from 1080px up, also when a pane cannot move; only the filters handle waits while the library shows no Read state control (loading, or an empty library), because there is no width to size it against. Under 1080px there are no handles and the panes use their default widths. The app has no right-to-left layout, so the widths are measured from the left.
- **Pane widths.** The filters pane is never narrower than the Read state control on one line plus the pane's padding and edge, measured with the Style, Font, counts and zoom on screen, so the control never wraps. It grows with the counts and reserves room for a classic scrollbar. It is at most 400px wide. The item list is 300px to 640px wide. The Reader keeps at least 480px. A pane the owner never moved has the default width of the window: the filters pane 264px up to 2112px wide and 320px from 2560px, the item list 420px up to 1909px wide and 560px from 2546px, and both follow the window while it is resized. The Reader's room cuts an unmoved item list too: it is 336px at 1080px wide, 356px at 1100px and 420px from 1164px. A reset (a double press or Enter) puts a pane back at that default, not at a fixed number. A pane the owner moved keeps its width through a resize and is held between its smallest and largest width and to the room the Reader keeps, and the room is the window, so at 3840px a pane still stops at 400px and 640px and the Reader takes the rest. When the window is too narrow for the widths the owner chose, the item list gives way first, down to 300px, then the filters pane, down to its smallest width, and the Reader gives way below 480px only when both panes are at their smallest width. At 1080px the filters pane can grow to 300px, and at 1284px to 400px. At its smallest width the search field's hint ends in an ellipsis; no other field has one. The widths are saved in the browser, each pane on its own, and not as Look settings, so Reset look leaves them. A width is saved when the owner moves a handle by a key or a drag and reaches a new width, never by a press that moves nothing and never by a window limit; the window only changes what is drawn, and a saved width returns when the window widens. A change in another tab shows at once, and a stored value that is not a number, is not positive or is above the pane's largest width counts as the default.
- **Motion.** In Grid and under 760px, opening an Item grows its card into the reader, and closing it with Escape, Close or the browser's Back runs the reader back into the same card. j, k, Previous and Next keep the reader still. Under reduced motion nothing moves.
- **Look settings.** Aa in the masthead or Reader bar opens one panel. Three Style tiles show their own type and kept strip. A sample Item row and paragraph reflect each choice. Theme offers Light (default), Dark, Sepia and System. Accent offers Cobalt, Rust, Moss (default), Iris and Teal. Font offers the Library pair (Schibsted Grotesk with Commit Mono, the default), Broadsheet, Workbench and Atkinson Hyperlegible Next with Atkinson Hyperlegible Mono. Text size offers Small, Medium and Large, and Text width offers Narrow, Medium and Wide. Both default to Medium. Density offers Compact (default) and Comfortable. Card images defaults to On. Under 760px it opens as a bottom sheet.
- **Atkinson Font.** The Instance serves the two upright Latin faces when the owner chooses the pair or loads a page with the pair saved. A pick applies after both faces load. If the read fails or times out, the previous Font stays and the panel offers a retry. On a slow first load with a saved choice and an empty cache, the Reader keeps its fallback until the next page load. In Chromium, a one-second delay left the Reader title in DejaVu Sans after the files arrived. Reloading drew Atkinson Hyperlegible Next.
- **Reset look.** Reset look restores the appearance defaults. The selected Theme, Layout and List pane widths stay.
- **Card images.** Off hides the card picture only, never the reader's, and does not load the card pictures at all.
- **Style.** Library (default), Broadsheet and Workbench each select their Font and the Moss Accent. The owner can change either under any Style, and the choices survive a reload ([Styles](design/styles.md)).
- **Themes.** Light, Dark, Sepia and System. System follows the device; with no setting stored, the app draws Light.
- **Storage.** Layout, Theme and the Look settings are stored together in the browser, and a change in one tab shows at once in the other open tabs. The List's pane widths are stored in the browser on their own. Each Item's reading place is kept for the browser tab. The AI, GitHub token, Grok Bot and X API settings are stored on the server, and the keys and tokens in them are sealed under the Instance's secret key. In Settings, X posts, the owner can save, replace, verify or remove the Bearer token and edit both spend limits ([Access](architecture/access-owner-login-agent-tokens-mcp.md)).
- **Unavailable actions.** While nothing is saved, Verify and Test in the AI, GitHub token, Grok Bot, X posts and Reddit account settings, and Remove or Disconnect in the GitHub token, Grok Bot, X posts, Reddit account and Obsidian settings, are unavailable. The section shows the reason under its buttons before any press, and a screen reader reads it with the button. Start import on the Import screen is unavailable in the same way, with its reason beside the button.
- **Share from phone.** The app is an installable web app with a Web Share Target, so the Android Share menu sends a link into the same Paste as the paste box.
- While the owner is signed in, a share from the installed app saves the link at once and opens the library with that Item's paste card. A known link opens its Item in the Reader.
- A share the app cannot trust writes nothing. That means a link or form on another site, a request that lacks the browser's origin metadata, or any share while signed out. The library opens with the link in the paste box, and the owner presses Add. A signed-out share keeps its link through sign-in, a wrong password included.
- The link is the first http or https address in the shared url, text or title, in that order, without trailing punctuation.
- A share with words but no link opens the paste box with the shared words and the paste box's invalid-link error. A share with no content at all shows the notice "Paste a link first."

## Design

Every screen the app draws takes its look from the design system, and a screen added later is built from it. [Design system](../DESIGN.md) holds the values, breakpoints and component rules, and the token stylesheet is the one source for every value.

- **Settings:** the settings table (`SETTINGS`) is the one table of settings, and every other list of settings is built from it.
- **Behaviour:** the clickable prototype shows how each screen behaves.
- **Styles:** All three Styles use the same components and Theme lightness steps. Their fonts load from the Instance.
- **Accessibility:** every text and background pair is at least 4.5:1 and every mark a person needs to see a control or its state at least 3:1, in every theme with every accent and Style. Text is never under 12px. Under 480px every target is at least 44px, except the width of a link or a Highlight mark in the text of a post or comment, a code block included, which keeps the width of its text. The open row and the open Grid card are marked by an edge as well as by colour. Motion has a reduced-motion form.
- **Keyboard:** the first Tab stop in the Library is a button that moves focus to the first Item; j and k move through Items, Enter opens, m marks read or unread, n focuses the Note and c the marked entry of Contents while Contents shows (Reader keys), / focuses search, the left and right arrows step to the previous or next Item while one is open in Grid, and Escape closes the open Item.
- **Review:** the building agent checks screenshots in every theme before a screen lands ([Reviewing code](agents/reviewing-code.md)).

## Ingest flow

```text
paste box, Share target, Extension, Import, HTTP API, MCP, Grok Bot
        |
        v
POST /api/items
  {url}
  {url, content}   a Reddit thread (Extension, .json paste), or an X post with its
                   replies from a caller that fetched them
  {url, page}      any other page, from the Extension
        |
        v
classify the URL: reddit post | reddit comment | x post | github repo | article | other
        |
        v
fetch, or take the content the caller sent
  (no Provider call; a model reads an X post through the grok CLI
   or the Grok Bot's x_intake AI task, or the X API returns the post
   with no model)
        |
        v
deterministic clean
        |
        v
agent call: comment filter + Digest (JSON out), unless the caller sent a Digest
        |
        v
store; the Item shows "processing" until done
        |
        v
wiki steps: Topic page, Related Items, Log (see The library wiki)
```

## Fetchers

- On the container, a guarded fetch excludes the host’s interface addresses for a pasted link and every redirect, whether the link uses a literal address or a name ([Fetchers](architecture/fetchers.md#private-addresses)).

### X post

- The owner chooses which reader fetches X links: `auto` (the default), `grok-bot`, `grok-cli` or `x-api` (`PUT /api/settings/x`). Settings, X posts, marks the X API as paid and shows the limit per Item, the limit per UTC day and the amount counted today. Under `auto`, a usable Grok Bot webhook goes first, then the container's installed grok CLI, then the X API when a Bearer token is saved ([Fetchers](architecture/fetchers.md), X). Before a Paste, Settings shows which reader `auto` uses and why. It refreshes on return to the tab and at the start of the next UTC day. Saving limits from an outdated pair asks the owner to check the stored limits again. With only a token ready, it names the maximum cost of one Item per UTC day.
- `grok-bot`, `grok-cli` and `x-api` use that reader alone and never fall back to another. When it cannot be used, the Item is Link-only and carries a note that names the cause.
- The X API reader reads the post, its Quote chain, its Author thread and up to 40 replies through X's API with the owner's Bearer token, on both install targets. Its answer is X's own data, so it publishes without the check against X ([Fetchers](architecture/fetchers.md), X API).
- An X API read can spend the owner's X credit. X normally bills each post and user once per UTC day, and the Instance counts every request it sends. A limit for each Item on each UTC day (default 1 USD) and a limit for each UTC day (default 3 USD) bound the spend. The Item's limit holds across retries, refreshes and restarts on the same UTC day.
- Every request to X, Verify and the daily usage read included, is counted at its worst case against both limits before it is sent, and no request is sent that could pass either limit. After the answer, the count becomes what X returned. A request that was never sent and an answer X refused with a 4xx count nothing. Any other answer that cannot be counted keeps its worst case, such as a 5xx or a request with no answer ([Fetchers](architecture/fetchers.md), Spend limits and the counter).
- Before the post is read, a read that finds no room left in the day's limit waits for the next UTC day, and one that X limits waits for X's reset time, or 60 s without one. After the post is read, a limit or a refusal ends the read with what it holds, and the parts it did not read are marked not saved.
- Once a UTC day while a token is saved and the day's limit has room for it, the Instance reads X's own usage count of the day before and logs it beside its own count of posts and users. A failed answer stores no X count, and the day's read is used.
- While the constant `X_API_PROVIDER_DIGESTS` is `false` in the source, no text read through the X API reaches a Provider in any AI task. An Item whose thread came through the X API gets no Digest from the Provider, and the Related Items pick, the Topic page overview, the weekly Proposals, the catalog of Topic and Tag names a Digest carries and the Provider comparison tool leave it out of their input. The Vault mirror writes it to the owner's own repository, which is no Provider. A Digest a caller sends with the Paste still publishes, without a Provider call ([Decisions and evidence](architecture/decisions-and-evidence.md#x-developer-terms)).
- The X API settings (`/api/settings/x-api`) save the token sealed, remove it, save the two limits, and Verify the token with one balance read. Verify refuses when the day's limit has no room for that read. They answer the token state, the limits and today's spend, and never the token.
- The bot fetches the post, its thread, replies and media through its X connector and sends them back to `POST /api/ai-tasks/{id}/intake`. A bot that never answers ends the Item `failed`, with no fallback to another source.
- The Grok Bot and the grok CLI store the thread unpublished, and a verification job publishes it when the post itself matches X's public oEmbed answer for its id; a reply, follow-up or quoted post that fails the check is left out ([Fetchers](architecture/fetchers.md), The check against X).
- The Reader shows the post with its Author thread (the author's own chain of replies), its Quote chain (the posts it quotes, 5 at most) and its photos. A part that fails the check is left out, and a line says it was not saved.
- Every reader ranks replies by likes and keeps the smallest set that accounts for 80% of the likes, between 20 and 40, plus those replies' ancestors and the author thread. When a parent is missing, the Reader groups its replies under one Context stub, and a thread with fewer replies than the post reports ends with a "Further replies weren’t saved." row ([Fetchers](architecture/fetchers.md), Replies kept).
- A post X does not show ends the Item `status`, and the Reader says X does not show the post. A Link-only X Item offers Try again when its note is `cli-failed` or `x-unconfirmed`. Every note names the cause, and the other notes say what to do instead ([Fetchers](architecture/fetchers.md), Outcomes and notes).
- A refresh that fails keeps the saved thread.
- A Paste can carry the thread: `POST /api/items` with `{url, content}` for an X link takes one JSON text of the post and its replies (`XThreadSchema`), refuses a display name or profile picture URL, keeps every supplied reply, is not checked against X and stores it like a Reddit thread.
- The container checks the grok CLI before it reads X posts with it, and again whenever the binary changes: a test run, and a probe run that asks for a file write, a file read and a shell command. A CLI that lists a local tool or acts on a file is not used, whatever its version.
- Once a day the container updates the grok CLI with the CLI's own update command, checks the new version the same way, and switches to it only when it passes. X links are read with the version in use meanwhile. The X posts section of Settings shows the version in use, and a skipped newer version with the reason. The image sets `THREADSIFT_GROK_AUTO_UPDATE=true`, `false` turns the update off, and a Node target started outside the image leaves it off ([Fetchers](architecture/fetchers.md), The update).
- The Cloudflare build has no CLI and does not offer `grok-cli`, so there X needs the webhook or the X API. If the database already holds a `grok-cli` choice, the Worker keeps it: Settings shows it with a note that the grok CLI cannot run on Cloudflare, and X links end Link-only with the grok CLI note. The other choices show the same reader and spend information as on the container.

### Reddit post or comment

- A pasted Reddit link becomes a Link-only Item with its title, author and subreddit from Reddit's oEmbed endpoint.
- On Save, the Extension reads the thread's `.json` with one signed-in request from the owner's tab, fetches the replies behind each `more` stub, and sends the thread's answer and the reply answers together in one request. A reply that still fails becomes a Context stub that says it was not saved ([Fetchers](architecture/fetchers.md), Reddit). When the `.json` request fails, or its answers cannot be assembled into one thread, the Extension falls back to the Reddit extractor of Defuddle on the rendered page.
- With "Fill saved Reddit items" turned on in the Extension's settings, a Reddit tab that loads or navigates to the post or comment of a Reddit Item without a saved thread saves it the same way, and never overwrites a saved thread. While such an Item is not processing, the Reader says its thread is not saved yet and how to fill it ([Extension and Threadsift bot](architecture/extension-and-threadsift-bot.md)).
- A supplied Reddit thread or an archive fill keeps replies at every depth in the answer.
- Without the Extension, the owner can send the text of the post's `.json` page from their own browser as `content` of `POST /api/items`. The paste box has no field for it.

### Archive fill (self-hosted builds)

- A Reddit link that arrives without Extension content (Paste, Import, Share) is filled from Arctic Shift when no Reddit account is connected or the account request fails. It is on by default, and a setting turns it off.
- When Arctic Shift returns replies at the top of the tree because their parent is missing, the Reader groups them under one Context stub per missing parent. Comments that Arctic marks as deleted later are dropped. The oEmbed title wins, and the Item names the archive and its date as its source.
- A rate limit, a timeout or an outage leaves the Item Link-only ([Fetchers](architecture/fetchers.md), Archive fill).
- The fill runs once, when the link is pasted and the Item holds no thread. A later Paste of the same link does not replace a saved thread. Extension content replaces an archive fill on the next Save.

### The owner's Reddit account (self-hosted builds)

- An optional setting connects the owner's own Reddit account ([Connect a Reddit account](guides/reddit-account.md)). When connected, it is the first server source for a Reddit link without Extension content, before Arctic Shift, and it fetches the thread the way the Extension does, so a thread is complete and current. The setting shows when the session stops working and asks the owner to connect again. Its status line says what happens meanwhile to a Reddit link without Extension content, by the archive fill choice: tried from the archive, or kept Link-only.
- Every Reddit link without Extension content uses the account: the paste box, Share, Import, a batch call, an agent token's add and the MCP `add` tool alike. An Import of many links is read one thread at a time, oldest first, and each waiting link shows the wait reason `reddit-limit` in the library.
- A 429 or an exhausted request window makes the job wait, and after three limited attempts the fetch uses the archive fill.
- Design: [Fetchers](architecture/fetchers.md), Reddit. Queue: [Jobs, leases and the schedule](architecture/jobs-leases-and-the-schedule.md).

### Share links

- `redd.it/<id>` becomes `/r/all/comments/<id>/` without a request.
- A `reddit.com/r/<community>/s/<code>` link needs one redirect, which Reddit answers without a login. The Item is the post or comment it leads to, with the share link kept as an alias. A redirect that does not end on a post or comment leaves a Link-only Item under the share link, and the Extension saves the thread at its canonical URL. A short link that redirects to a share link is followed through it the same way, and a Link-only Item then stays under the short link.

### Fetcher plug-ins (container only)

- A self-hoster adds their own fetcher, at their own risk, as an ES module named in `THREADSIFT_FETCHERS`, which the container loads at start. The Cloudflare build loads none.
- A Paste of a link the plug-in claims is read by the plug-in before the built-in route, and a page the Extension sent wins over it.
- A plug-in returns page text only, and is never asked about an X or GitHub link, a Reddit link that is not a post or comment, or a Reddit post or comment whose thread is saved. A plug-in that fails, answers an invalid or oversized page or times out ends the fetch `unreadable` or `timeout`.
- A plug-in runs inside the app with the Instance's environment and files and its own network access, with no sandbox ([Fetchers](architecture/fetchers.md), Plug-ins).

### GitHub repo

- The fetch uses the GitHub REST API, anonymous or with the owner's optional token. It gives the description, topics, stars, primary language, last push, license and README. The list row shows the stars, and the Reader shows the rest in a block above the README.
- The README is kept only when it is a Markdown file. A deep link such as an issue address reads its repository. A repository with no README is `ready` with its metadata and no text.
- A repository answer that is not 2xx (not found, unavailable for legal reasons, private) is no failure. The fetch writes nothing, the Item is `ready` with what it already held (a Link-only Item when it is new), and pasting the link again fetches it again.
- **Token.** Settings holds the token, sealed on the Instance, with a link to GitHub's token page ([GitHub token](guides/github-token.md)), a Verify button and a Remove button. The token goes only to `api.github.com`. Save refuses a token that is not 1 to 4,096 characters of printable ASCII with no spaces, the same rule as the Grok Bot key and the X API Bearer token. A token GitHub rejects with 401, or that the Instance cannot open, ends the fetch with a note that tells the owner to replace or remove it in Settings; the Item keeps what it saved before.
- **Rate limit.** When GitHub answers that a limit is reached, the Item shows that it is waiting and when it retries, and the Instance sends no GitHub request for any GitHub link until then. After repeated limits the Item fails with `rate-limited` and keeps its saved content.

### Article, Other and the one hop

- **Article:** readable text extraction (Defuddle, Readability-style), or the page the Extension sent. A page is an Article when it is HTML and reads as 100 words or more; any other page is Other. A page over the reader's size cap is Other with no post text ([Fetchers](architecture/fetchers.md), Article). A fetched article page over the nesting or image limit ends `unreadable`. The container reuses a thread after it answers, including when the page is unreadable. A failed or timed-out read leaves other reads running or waiting for their turn. The Reader shows a long post text whole.
- **Other (YouTube and so on):** a Link-only Item with its title.
- **One hop:** when a Reddit post links to an article or a GitHub repository, the Digest also reads that page's text, so the Summary says what the post was about. The link is the post's target, otherwise the first link in the post text. A Reddit post whose target is missing or is not a string has no target link. The page is fetched when the Digest runs, used for that Digest only and not saved. A page that cannot be read leaves the Digest to the post and its comments.

### Media

- An Article's first 20 images are downloaded and stored with the Item; any other image stays a link to its source ([Data model outline](architecture/data-model-outline.md), Media). A Reddit page the Extension sent and an X post store their pictures the same way.
- Videos are kept as links in the text, and a YouTube or Vimeo embed becomes a link to its watch page.
- The Reader draws a stored picture of the open Item; every other image is a link. The List row and the Grid card show the first stored picture (for X, the first post photo, never a profile picture) while Card images is On.

### Duplicates

- Each Item has one identity, its normalized URL, and pasting a known URL again refreshes that Item.
- A link loses its fragment, credentials, `www.` and tracking parameters, and keeps its scheme and the case of its path, so `http` and `https` make two Items.
- An X post is its status id, so x.com and twitter.com, any handle and a media suffix give one Item, while a reply or a quote is another Item. A GitHub repository-root link ignores case, a `.git` suffix and the query, and a deep link is its own Item. A Reddit post or comment id is lower-cased, and a comment is not its post.
- YouTube watch, mobile watch and `youtu.be` links to one video share an Item. A start time and a playlist on a video link do not change it. A playlist page keeps its playlist id. YouTube and Spotify share tokens (`si`) do not change an Item.
- A short link and a Reddit share link are no identity. The Paste follows the redirects, the Item is the page it leads to, and the short link is kept as an alias. Pasting it again or pressing Try again refreshes that Item at its saved address even if the short link now points elsewhere or has died. An alias that ends at a share link names no post or comment, so the Paste resolves the short link again. The Item moves to the post or comment it leads to. When another Item already holds that post or comment, the alias moves to that Item. When the Item is no longer a failed Item under the share link, the Paste saves a new Item. A lookup of the short link in the Item list (`url`) finds the Item its alias names at that moment, before any new resolution.
- A short link that cannot be resolved is saved under the short link with the failure as its fetch result. A timeout or network error on a new Item ends `failed`, and any other failure leaves a `ready` Link-only Item. The next Paste resolves it again ([Fetchers](architecture/fetchers.md), URLs and short links).

## Comment filter

1. The script drops deleted or removed comments, comments by AutoModerator, empty replies and replies that are only "+1", "this", "same", "thanks", "thank you", "lol" or "lmao".
2. The agent keeps a remaining comment only when it adds a fact, a fix, a working link or command, first-hand experience, or a real counterargument. It drops jokes, agreement and repeats.
3. When a kept reply sits under a dropped parent, the parent stays as a one-line Context stub so the tree still reads correctly.
4. X replies follow the same rules.

- The agent makes step 2 in the same call that writes the Digest, over the eligible comments that fit the Digest's input budget ([AI tasks and Providers](architecture/ai-tasks-and-providers.md), Measured Digest input budget). A comment that does not fit is not Kept, and as a parent it shows as the same stub as a comment the agent dropped. The app drops any id the agent returns that it was not shown. A caller-sent Digest names its own Kept comments, and the agent makes no choice for it.
- Until a Digest covers the thread, the Reader shows every comment that passes step 1, as the thread, under a line that says the comments are not filtered by a Digest yet and why. The reasons are: a Digest is being made, the last Digest run failed, no Provider is saved (a Grok Bot chosen as the Provider counts as saved), a Provider is saved and the Item has no Digest yet, the stored Digest was made from earlier text and does not cover the thread, or the Item was read through the X API, so no Provider reads it and no Digest will come. When the reason is that no Provider is saved and the Item has no Digest, a link to the Settings page sits under the line.
- Once a Digest covers the thread, the Kept comments, and any comment that holds an attached Highlight, show and the line goes.
- A thread whose Digest kept none says that none of the comments added anything.
- A thread whose stored comments all fail step 1 and that no Digest covers shows the comments heading, one line that says its comments were removed, written by bots or empty, and no thread.
- A thread with no stored comment shows no comment section.
- The list row counts the comments the Reader shows ("Showing N of M" before a Digest covers the thread, "Kept N of M" after, "Saved comment" for a saved Reddit comment), and a Highlight can be kept on any comment the Reader shows. Search and the Item notes of the Export hold the Kept comments only.

## Agent output per Item

The agent returns one JSON record, the Digest, stored apart from the fetched content so it can be regenerated without fetching the Item's own link again (a Reddit post's linked page is read again for the Digest):

- a clean title
- one Topic from a Topic list that the agent keeps and grows itself
- up to 3 Tags; before creating a Tag, the agent checks the existing ones, so near-duplicates do not appear
- a 2-line Summary covering the post and what the Kept comments concluded
- Key points
- the ids of the Kept comments

Rules for the Digest:

- **Identity of Topics and Tags.** Incoming names lose default-ignorable Unicode characters. Case, width, composition and spacing never make a new Topic or Tag, and the first spelling of the cleaned name stays visible ([Data model outline](architecture/data-model-outline.md), Catalog keys). Semantic near-duplicates such as "ML" and "Machine learning" are the model's job from the supplied lists and, for the pairs the plain checks find, the Proposals' job.
- **The list.** It uses the stored Digest's clean title and Topic and keeps the fetched title separately. The Items route supplies the Summary and Tags. List rows and Grid cards show the Tags under the title. With Card images Off, a Grid card shows up to two lines of Summary below the Tags. An Item without a Digest has neither. The Reader shows the Key points. The last stored Digest stays visible during refresh or regeneration.
- **A failed run.** It shows "Digest failed" only when there is no stored Digest. A kept Digest shows "Digest update failed". Both offer Try again, in the list row and in the Reader beside the note, and a failed Item's failure note in the Reader carries it too. A failed Digest leaves fetched content readable.
- **Try again.** It queues a Digest over stored text without a new fetch, and does nothing while a Digest is already open or the Item is failed. An Item with no Digest source pastes the link again instead. An Item read through the X API has no Digest source, and the list and the Reader offer it no Try again unless its last X read failed; then Try again pastes the link again, which reads it through the chosen reader and can spend X API credit. `POST /api/items/{id}/digest` returns such an Item unchanged, with no Provider call and no X read. The owner session and agent tokens may call it ([Jobs, leases and the schedule](architecture/jobs-leases-and-the-schedule.md), Fetched Items and Digests).
- **A caller-sent Digest.** `POST /api/items` accepts one from the owner session or an agent token, and an invalid one returns 400 before storage. It sets its own Tags, publishes without a Provider call and drops with a fetch that finds no text. Try again always uses the configured Provider, and never for an Item read through the X API ([Jobs, leases and the schedule](architecture/jobs-leases-and-the-schedule.md), Caller-sent Digests).

## The library page and the Reader

- **First run.** The empty library points to Paste. With no Provider saved, AI settings is linked from the empty state or below the Item list. While no Provider is saved, the AI section explains which saved Items will get Digests and that making them uses the Provider.
- **Paste card.** A Paste shows a card under the paste box that says what is happening: reading the link, making the Digest, added (with the Digest title when one was published), already saved and refreshed, already saved with the saved copy unchanged (a refresh whose read failed or that Threadsift does not fetch, a link whose first read has not finished, or Try again on a failed Digest), or a failure note with Try again. When the Sheet opens, the Paste card stays by the paste box, above the Sheet, with its buttons before the Reader controls in the Sheet’s tab order. Escape on a card button closes the Sheet and leaves the Paste card beside the paste box. The cards of a saved Item have Open and Dismiss. They and the failure cards close themselves after 6 seconds, held while the pointer or focus is inside. Try again on a row pastes the link again for an Item with no stored text, and queues a Digest over the stored text for one with a failed Digest.
- **Search and filters.** The list head says how many Items match. When none do, one button resets the search and the filters. It reads Clear search, Clear filters or Clear search and filters, by which of them is on; the filter pane's own Clear filters link, which keeps the search, is hidden while no Item matches. The filters run in one order everywhere: Read state, Source, Topic, Tag; the Highlights page has no Read state. Above the narrow breakpoint, a Topic or Tag select in the filter bar of Grid and the Highlights page keeps one width, so a long name is clipped and never widens the bar, and the Grid filters stay on one line at the widest column with counts of up to three digits. Under it, the select fills its row. The API behind the counts is under Interfaces.
- **No match in the List.** When a search or a filter leaves no Item, the Reader pane shows its placeholder in place of the Item that was open in the list, and the keys `m`, `j`, `k`, `n`, `c` and Escape act on nothing. Pasting a link that the library holds, or opening an Item by its address, still shows that Item. Clearing the search or the filters brings the same Item back at the same address.
- **Read state.** An Item is unread until the owner marks it read, from the Reader bar, the mark on its row or the `m` key. The agent, a refresh and a Digest never change it. In the List Layout at 760px wide and over, the first load opens the first unread Item once and leaves it unread; an Item named in the address wins, and under 760px nothing opens.
- **List row and Grid card.** Each opens with the kept bar, a 3px accent line as wide as the ratio the kept strip's count reads (Kept 5 of 100 draws 5%) once a Digest covers the thread, and the kept strip: the Read state mark, the Source (left out for a Reddit Item whose community is known, because the community names it), the place and the comment count. The title follows, then the Tags and, on a Grid card with Card images Off, up to two lines of Summary. The byline shows the author (left out when the strip names it: an X post whose link names its author), the saved time, the Topic and a repository's stars. For a repository the strip shows GitHub and the language when present, and the byline shows owner/name. A List row shows the first stored picture (for X, the first post photo, never a profile picture) as a 40px thumbnail, or, with Card images On and no stored picture, a tile with the Topic's tint and the Source's mark and no text. A Grid card shows the picture above the title. The cards in one row line up their kept strips, pictures, titles, Tags, Summaries and bylines. Each line is as tall as its tallest content. With Card images On, a card without a stored picture shows a cover in the same 16:10 box. The Item list supplies the opening lines (the first paragraph for an Article), or a repository's description, language and opening README lines. A Reddit Item without post text shows the first Kept comment. Until a Digest selects a comment, or when there is no cover text, the card shows the host and pathname without the query string. Titles show up to two lines. The bylines sit at the bottom, with a shared line underneath when a card has a status message or a retry button.
- **What the Reader shows,** top to bottom:
  - the header: the kept bar, the title, then one line with the Read state mark, the kept strip (Source, place and comment count), the author and the posted and saved times, then the Topic and Tags, and for a Reddit link post the address it points at as a link that opens in a new tab, shortened by the width of the column and never by cutting the address, with no "no post text" line beside it. An X Item with an author shows the author's handle and no place, so the header shows the handle once;
  - the Summary and Key points;
  - for a GitHub repository, its block of description, stars, language, license, last push and topics;
  - the post text, under a heading that names what it holds: "Original post" for a Reddit or X post, "Saved comment" for a saved Reddit comment, "README" for a repository, "Article" for an article and "Page text" for another link;
  - the Related Items, with no heading when there are none, each with its Source, title and reason and opening that Item. A wrapped title uses the same line height as the Summary;
  - the comments, as the Comment filter describes;
  - the Highlights list;
  - the Note box.
- In the Original post of an X Item, the picture, display name and @handle link to the profile. The X logo sits at the upper right. For right-to-left text the picture sits on the right of the name.
- An Author thread reads as one body under the root byline.
- Each stored quote in a Quote chain and each shown X reply with a known author has its own byline.
- A missing display name leaves the handle. A missing or unreadable picture shows a neutral tile.
- The timestamp and "View on X" open the post in a new tab. An undated post has only "View on X". Neither link appears without a valid status id. On a touch device, white space around the post is not a link.
- **A wide Reader.** When the Reader is at least as wide as the reading column, the column gap, a 320px side column and the side padding together, the side column beside the reading column has Contents, the Highlights list and the Note box, in that order. The reading column keeps everything else in the order above. The width alone decides the two columns, so the title draws once, at its final place, while the Item loads and after a failed first read; the side column holds nothing then but keeps its width. Contents shows only when it has 2 or more entries. It lists the Item's sections: Summary, the heading of the post text, "Related items", and Comments with its shown and total counts, such as "5 of 64". Under the post text's entry it lists the post text's own headings, in the order of the text, at the 3 levels the Reader draws (Markdown levels 1 and 2 draw alike, as do levels 4 to 6). It lists every heading of the shallowest level the text holds, adds the next level only while the headings listed stay at 12 or fewer, then the next level the same way, and never lists part of a level. An entry's label is the heading's text with the source of each HTML tag removed and white space collapsed. A tag is an opening or closing tag of an HTML element, such as `<img …>`, `<a …>`, `<br/>` or `</sub>`, so a heading that the text shows as `<img …> Quickstart` is listed as "Quickstart", while `Array<T>` and `x<limit+1 && y>0` keep their text. A heading with no text left has no entry. Each deeper level is indented one more step. Choosing an entry scrolls to that section or heading and moves focus to it, without changing the address. Contents marks the entry of the last section or heading whose top has passed a line a fifth of the way down the Reader, the first entry while none has reached that line, and the last entry once the Reader is scrolled to its end. When its entries are taller than the room the side column has, Contents scrolls inside its own box and keeps the marked entry in view, so the Highlights list and the Note box stay in view. The two columns are centred together, and the reading column keeps the Text width. The side column stays in view under the Reader bar while the reading column scrolls, and scrolls on its own when it is still taller than the Reader. A screen reader and Tab reach the header and the reading column first, then the side column. A Reader too narrow for both columns shows one column in the order above, without Contents.
- **The Sheet** always shows one column: the Highlights list and the Note box follow the comments, as in a narrow Reader, and the bar keeps the Comments button of an Item that has comments to show.
- **Markdown** shows without raw HTML, and only `http`, `https`, `mailto` and in-page links work.
- A paragraph with an extreme number of Markdown parts shows its marks as plain characters, in the Reader and in a Highlight's quote alike ([Decisions and evidence](architecture/decisions-and-evidence.md), Parse time of a page).
- **A failed later read.** When a later read of the Item fails, the Reader keeps the body it has and shows the failure. It offers Try again for a failed Item or one with a retry action. An X refresh that ends `unreadable` keeps the saved body and shows the fetch note without a button beside it.
- **The bar** holds Look settings, the expand button in the Sheet, the Comments button, Mark read or unread, Open on the Item's Source and Delete, and it drops the key hint and then the button labels until it fits. The bar leaves out the Comments button while Contents shows and lists the comments, because Contents leads to the same section; an Item whose Contents has fewer than 2 entries keeps the button, and so does an Item whose Contents is not drawn yet, such as one whose text is still loading.
- **Reader keys.** `n` moves focus to the Note field, and in one column it scrolls the whole field into view once the field has grown to the size it has with focus. `c` moves focus to the marked entry of Contents while Contents shows, and does nothing otherwise. Like `j`, `k`, `m`, `/` and Escape, they do nothing while a field has focus or Control, Alt or Meta is held. Shift does not stop `m`, `n` and `c`, so `M`, `N` and `C` act the same. The key hint in the bar of the List's Reader pane names `n` always and `c` only while Contents shows.
- **Comments.** Replies nest under their parent, with an indent guide, and the Item author's comments carry an OP badge. In long threads, Load more opens the next group in place. Find in page searches the open groups. Returning to a saved place or jumping to a Highlight opens the group that holds it.
- A comment taller than 8 lines folds to its first 6 lines, and keyboard focus that lands inside a fold opens it.
- A Context stub marks a dropped parent or a parent missing from an X thread or a Reddit archive fill, and a stub that says "Further replies weren’t saved." marks replies behind a `more` stub.
- The Comments button jumps to the section and shortens to "N of M" and then to the count as the bar narrows. Pressed while the Item loads, it jumps as soon as the section is drawn, also when Contents then takes the button's place in the bar.
- **Highlights.** The owner selects one passage inside the post text or inside one comment the Reader shows, and a popover offers Keep. A selection across two bodies, or one that touches a control or a Context stub, offers nothing. When a selection does not match the stored text of that version, the Reader keeps the Item as it is and asks the owner to select the passage again or a smaller part.
- A kept passage is marked in place, in List, Grid Page, Grid Sheet and on a phone. Pressing a mark, or Enter on a focused mark (choosing a quote in the Highlights list focuses its mark), opens a popover with Remove. Where several Highlights overlap, the popover lists each Highlight under the pressed mark, in the order of the Highlights list. A row shows the quote underlined between the last 16 code points of the text stored before it and the text stored after it, up to 3 lines, with its own Remove; a quote over 40 code points shows its first 20 and last 20. The list scrolls when the rows do not fit the room the popover has. A Remove takes away that Highlight only and closes the popover. When the removal ends, focus moves to a mark that still carries one of the pressed mark's Highlights, or to the Reader title when none is left, unless the owner moved focus to another control while the removal ran. A popover opened by Enter puts focus on its first Remove. Escape closes the popover without closing the Reader and returns focus to the mark.
- The Highlights list in the Reader holds every Highlight of the Item, and choosing one scrolls to its mark and opens the fold around it. A Highlight whose passage Threadsift can no longer place, because it is gone or appears more than once, shows its quote with the note "The item’s text changed. This passage is missing or appears more than once." Each entry has its own Remove. When that removal ends, focus moves to the Remove of the next entry, or of the previous one when it was the last, or to the Reader title when none is left, unless the owner moved focus to another control while the removal ran; a failed removal leaves focus where it is.
- With no Highlight on an Item that has post text or comments, the Highlights list says "Select a passage in the text or a comment and choose Keep."; an Item with no Highlight and with neither of the two shows no Highlights list.
- **Note.** The Note box follows the Highlights list (Highlights, Notes and the Highlights page). An empty Note is one line tall with a hairline edge, and it grows to 3 lines while it has focus and while it holds unsaved text; a saved Note keeps a box of 3 lines. In a browser that sizes a field to its text, the field grows with its text. Save and the key hint show only while the text differs from the saved Note and no save is running. Text typed during a save stays, and Save shows again for it when the save ends.
- **Reading place.** Each browser tab remembers where the owner stopped in each Item, for the last 100 Items it saved a place in, and returns there on reopen, as long as the text at that place is still in the Item. A jump the owner makes before the place returns, with a Contents entry, the Comments button, `n` or `c`, keeps the Reader where the jump put it. In Chromium, focusing a Reader bar control preserves the Item's reading place in the List pane, the page and the Sheet. Expanding the Sheet keeps the current passage and unfolded comments.
- **Delete.** Delete asks "Delete this item?" with Cancel and Delete item. While the request runs both buttons and Escape do nothing, and after 20 seconds without an answer the dialog reports the failure and offers both again.

## Highlights, Notes and the Highlights page

- In the Reader, the owner selects text in the post text or a comment the Reader shows to keep it as a Highlight, and writes one free-text Note per Item. Highlights stay marked in the Reader.
- When a refresh finds several equally good matches for a Highlight, the match at its stored place wins. If none of those matches starts there, or the passage is gone, the Item keeps the Highlight and marks it as no longer found.
- Only the owner's session keeps or removes a Highlight and writes a Note. An agent token reads both with the Item and never changes them. A refresh, a new Digest or an agent never rewrites a Highlight's quote or a Note.
- A Note is plain text of up to 10,000 code points, saved with the Save button or Ctrl or Cmd with Enter.
- When the Note changed elsewhere since the owner loaded it, the save is refused and the Reader shows the newer Note beside the owner's text, with a choice to keep the owner's text or take the newer one. Text the owner typed and did not save stays in that browser for the Item in the same database. Another database at the same address does not show it, and a Restore drops it, because it gives the database a new name when it finishes.
- A second page lists every Highlight and every Item Note, newest first, each with its Item's Source, title and date and a link back to that place in the Reader. Search and the Source, Topic and Tag filters work there too.
- The page opens from the Highlights link in the masthead, and at `/highlights`. It shows 50 entries at a time with Load more. The counts beside the filters come with the first 50 entries and stay as they are while Load more adds entries. Load more pressed with the keyboard moves focus to the first new entry once it arrives, unless the owner moved focus to another control while it loaded; the Index, the Log and the Proposals page do the same.
- The line under the page heading counts Highlights and Notes apart, such as "2 highlights, 1 note", and leaves out a kind that has none.
- While a search or a filter is on, that line reads how many entries match out of all of them.
- The entry's Item title is a link that is at least one row tall, and 44px tall on a touch device.
- A Highlight is dated when it was kept and a Note when it was last saved. A Note the owner cleared has no entry.
- Search there matches only the entry's own quote or Note text, not the Item's title, Summary or Tags.

## Export, backup and restore

- The owner downloads the library as a zip with one Markdown file per Item: front matter with Source, URL, author, dates, Topic, Tags, Read state and a title alias when present, then the Summary, Key points, Highlights, Note, post text and Kept comments (not the comments the Reader shows before a Digest covers the thread), with the Item's stored images beside it. Post text and Kept comments keep their Markdown formatting. Raw HTML and Obsidian embeds appear as text, and images the Item does not store become links.
- One export exists at a time, and a ready export is kept 24 hours, then the sweep removes it.
- An export cannot start while a restore holds the library, and a restore start ends an export that is still running, so no zip holds a half-restored library. A start refused this way does not replace a ready export, and Start export says why it did not start.
- An Item refreshed while the export writes its files has one note in the zip, and every post text file and image of the version the export read last. An entry already written keeps the content of the slice that wrote it ([Export, backup and restore](architecture/export-backup-and-restore.md), Items that change during the export).
- A Digest and the AI task it names come from the same Export page. An Item or Log entry whose Topic is missing comes back without its Topic, and Backup says how many Items and how many Log entries came back without their Topic, and where to read each. For an older Restore with only a combined count, Backup says how many references the zip held to omitted Topics. When a refresh replaced an Item’s named post text file, the Restore uses the only usable post text file in that Item’s folder or counts it as missing.
- The export zip also holds every library record (everything except secrets, login data, work in flight, the X API spend counters, the owner's choice of Provider and of X reader, the Threadsift bot's install choice and its last report, and the search tables, which are derived from the records).
- A new Instance can restore from the zip after its setup code is entered, so the same zip backs up both install targets and moves a library between them ([Export, backup and restore](architecture/export-backup-and-restore.md)). The restore brings back the records, the stored images, the search rebuild and the Highlight anchors, and it has cancel, resume and a setup page step. It accepts only a zip made at the database migration the Instance runs, so a zip made before an update that brings a migration is refused, and the owner makes a new Export after such an update. Such an update during a restore ends it the same way; once the restore has written its first records, those records stay, and the library takes no new link until the owner cancels the restore.
- Before restoring any record, Restore refuses a zip with an unsafe numeric id or sequence, or a record that names a post text file or image outside its Item’s folder or with the wrong file name. Restore also refuses an X profile picture reference outside its Item or attribution on another Source. The library stays empty and the owner can Paste again.
- A cancel deletes the rows of the restored tables ([Export, backup and restore](architecture/export-backup-and-restore.md), Cancel and resume). A second restore is refused while one waits for its upload or holds the library: it runs, or it failed partway, after its check. The owner resumes or cancels that one first, and the Restore screen offers no file picker meanwhile. A restore that starts within 12 minutes of the last update of an earlier restore that got past its records waits out the remaining minutes before putting back stored images and post text files. This applies whether the earlier restore was cancelled or finished and its library was emptied. While it waits, Backup explains why and shows about how many minutes remain. When the wait ends, the restore removes any files already there before it puts back its own. A late write of the cancelled restore can then replace a file only while it is still running when the wait ends. A restore that gave up keeps its uploaded zip for a resume for 24 hours after it stopped, measured at the instance's minute tick, so up to a minute later; after that it can only be cancelled.
- While a restore holds the library, these are refused and save nothing: a Paste, keeping a Highlight, saving a Note, an Accept on the Proposals page (except removing a lost Highlight), asking for a Digest or a Topic overview again, and a batch of an Import. A Provider Verify, saving a Provider and saving the Reddit setting are refused too. So no record of the owner's takes the place of one the zip brings back. Reading, deleting, setting the Read state and Reject work meanwhile.
- Each refused press says that a restore holds the library and that pressing again works once the restore has finished or been cancelled in Backup in Settings. The text is true while the restore runs and after it has failed and waits for the owner, because a resumed restore holds the library again until it finishes. A refused press reads nothing again.
- A refused Paste shows its notice in the Paste card and keeps the link in the paste box. Try again from the list or the Paste card shows its notice in the card. A refused retry keeps Try again available there. A Try again pressed in the Reader shows its answer beside that button, whatever the failure, so it shows on the page and in the Sheet too, and the answer goes when the Reader shows another Item or closes.
- On a Topic page a refused Write overview or Try again shows its notice under the overview until the overview changes or the owner presses again. A refused Accept shows it beside the row's buttons. Verify and Save in the AI section show it in the result line, and the archive fill choice shows it under its On and Off choice.
- A refused Keep leaves the selection and its Keep panel in place and shows the notice in the Highlight's failure line. A refused Note save keeps the text in the field and shows the notice beside Save until the text is back to the saved note or is saved.
- A refused Import batch ends the run with the same reason. The batches before it are saved, and the ending line says how far the run got.

## The library wiki

The agent builds the synthesis once, when an Item arrives, and keeps it current, instead of searching raw content at question time ([Decisions and evidence](architecture/decisions-and-evidence.md), The library wiki). Each Item's Digest is its summary page; the four parts below add the rest. [The library wiki](wiki.md) and [Proposals](proposals.md) own the mechanics.

### Topic pages

- Each Topic has a page with an overview of up to 5 lines that the agent writes, and the list of its Items with their Summary lines. The overview links to cited Items in the Topic by title, including when it cites 100 or more Items.
- While a Provider is saved, each new Digest opens one small agent call that revises the overview of that Item's Topic from the overview and the new Digest, or leaves it unchanged. The overview names the Items it was built from, so it never stands in for them.
- The page is reached from the Topic in the Reader and in the filters pane. Its address holds the Topic's catalog key, so `İstanbul` and `istanbul` are one page.
- The address of a Topic that an accepted merge removed shows the Topic it was merged into, and Try again acts on the survivor.
- A failed overview shows on the page with Try again and the list of Items still shows. With no Provider saved and no stored overview, the page shows a note and the Items.
- An Item whose stored Digest is not valid JSON, or holds no Summary text, still appears in the list of its Topic page, with an empty Summary line.
- Deleting an Item or publishing a new Digest that moves it removes the Item from the old Topic's list at once. With a Provider saved, an overview run drops its citations and the lines it alone supported from the Topic page and its Vault note. When the run adds no Digest, cleanup needs no model call. When it adds a Digest, a refusal keeps the previous overview. When the last Item leaves, the overview clears at once and the Index keeps the Topic with 0 Items.
- Below the overview the page lists the pairs of its Items whose disagreement the owner accepted, under "Known disagreements", each with the agent's reason and a link to each Item, newest first, at most 20, and only while both Items carry the Digests the pair was accepted on.

### Related Items

- The Reader shows up to 5 Related Items, each with a one-line reason. The app finds candidates with the full-text search, and the agent picks the real ones ([The library wiki](wiki.md), Related Items).
- When an Item's Digest lands and a Provider is saved, one agent call picks from the other Items whose Digest title, Summary and Tags best match, and the new set replaces the old one as a whole. The post text, comments, Highlights and Notes of an Item never go to the Provider.
- A pick belongs to the Item that made it, and older Items get no pick. Deleting either Item removes the pair. A failed pick keeps the earlier set and shows no failure note.

### Index and Log

- The Index lists every Topic with its Item count and its overview line. It is reached from the Index link in the masthead, and lives at `/topics`.
- A row appears once for each Topic, ascending by its catalog key, 50 to a page with Load more, and opens the Topic page. A Topic whose Items were all deleted stays in the list with 0. The overview line is the first line of the stored overview.
- The Log lists committed library changes and files the Vault mirror skipped, newest first, and lives at `/log`, reached from the Log link in the masthead. It is 50 rows to a page with Load more.
- It records the actions listed under Log entry in [GLOSSARY](../GLOSSARY.md). A result that is discarded, stale or rolled back adds nothing.
- The Log page is a table with the columns Time, Change, Subject and Details. It groups its rows by the browser's local date, newest first, and a date has one heading and one table body even when a clock correction gives a later row an earlier time.
- A Log row shows the time of day, the change in words, its subject and its details. Digest added and Digest replaced give the Item's title, which opens the Item, and the Topic name and the Tags as details. Topic created gives the Topic name, which opens its Topic page. Overview written gives the Topic name and how many Items the overview added and removed. Related items picked gives the Item's title and the number of picks. Tag merged and Topic merged give the two names and the number of Items that carried the merged-away name. Vault file skipped and Vault file conflict give the file's path and no details.
- A Log row keeps the title, Topic and Tag names as they were when it was written. The Vault mirror's Log note keeps its own text lines.
- A failed Digest, overview or pick, the Verify task and an Item's deletion are not entries. Deleting an Item removes its `ingest`, `digest` and `related` entries and keeps the `topic` and `overview` ones.
- The Log starts empty with the Instance, and an empty Log says the date it began.
- The Index and the Log need no agent call.

### Proposals

All five kinds are built, each with its weekly check, Reject and Accept. [Proposals](proposals.md) owns how each kind works, with its limits, Accept, Reject and Pins.

- The page lists changes the agent suggests and never makes on its own: merge two Tags, merge two Topics, remove a Highlight no longer found, cover the Items a Topic's overview leaves out, and settle two Items of one Topic that disagree.
- Plain checks find the candidates, and the agent judges only those.
- The owner accepts or rejects each one, and the app applies the accepted ones. Reject is final for the pair or row it names. An accepted Tag merge, Topic merge or disagreement is kept as a Pin, so the next regeneration cannot undo it.
- Once a week, while a Provider is saved and at least one Item has a Digest, the app runs the checks for Tags, Topics and Items. A failed check shows nothing on the page.
- The line under the list head, shown above the empty state too, holds the rule every kind shares: Reject is final. Each row says what its own Accept does, above its buttons.
- **Tag and Topic merges:** Accept merges the first into the second with no confirmation and cannot be undone in this release. The row shows both Item counts. A Topic merge also deletes the merged-away Topic, and its address opens the survivor.
- **Lost Highlights:** Accept removes the Highlight and cannot be undone. Reject keeps it.
- **Overview gaps:** Accept starts the same overview run as Try again on the Topic page.
- **Disagreements:** Accept keeps the pair as a Pin, lists it under "Known disagreements" and changes neither Item. A new Digest of either Item ends the Pin.

## AI providers

- The owner picks one Provider in the AI settings, and the screen shows only the fields that Provider needs.
- "Verify" runs one small real Digest, so a model that cannot return the Digest's JSON fails at setup, not on the 200th Item. It uses the saved settings and shows a Digest or a refusal with a recovery action. It adds no Item, Topic or Tag.
- The Settings page offers OpenAI-compatible URL, OpenRouter, Anthropic, OpenAI and xAI, Workers AI on Cloudflare, and on the container Claude Code in this container and Codex in this container (both use the CLI sign-in). It also offers Grok Bot on both targets. Grok Bot takes no field: Save answers 400 until the Grok Bot section holds an address and a key this Instance can open ([HTTP interfaces](architecture/http-interfaces.md), Settings routes).
- The Grok CLI is not offered as a Provider, though the container uses it to fetch X posts, because it gives no proof of its tools before a model request ([Fetchers](architecture/fetchers.md), X).
- An OpenAI-compatible URL can be saved without an API key and then receives requests without an Authorization header. The key field explains that the key is optional and leaving it blank keeps the saved key for the same Provider and Base URL. If either changes, the old key is not sent. Save keeps a supplied API key sealed on the Instance; the screen only reports whether a key is set and whether this Instance can still open it. When it cannot, because `THREADSIFT_SECRET_KEY` changed or was lost, the screen says so and offers both ways back ([Keep the secret key](guides/self-hosting.md#keep-the-secret-key)).
- Saving a Provider opens Digest jobs for older Items with a Digest source, no Item failure marker, no stored Digest and no open Digest job. On the container the job loop wakes when the batch that opens those Digest jobs commits. OpenRouter Connect opens them only after the saved key becomes active. Saving the Provider retries a failed Digest only when its last Digest task was refused for a wrong key. Try again can retry other failed Digests. Each eligible Item with usable text can incur a model call.

| Provider | Self-hosted container | Cloudflare deploy | Hosted product (later) |
|---|---|---|---|
| OpenRouter, by key or the Connect button | yes | yes | yes |
| Anthropic, OpenAI or xAI API key | yes | yes | yes |
| Any OpenAI-compatible URL (Ollama and others) | yes | yes, at a public HTTPS address | no |
| Workers AI | no | yes | maybe |
| Claude Code or Codex signed in in this container | yes, when the app finds the CLI | no | no |
| Grok Bot (the owner's plan runs every AI task: Digests, Topic overviews, Related Items, Proposals) | yes | yes | yes |
| Sign in with ChatGPT | later | later | only after OpenAI approves it |

- Workers AI stops without a retry when an answer reaches its output limit unfinished or Cloudflare refuses the call because the daily allocation is used up. Verify shows the Provider as unavailable for a spent allocation. Temporary capacity errors still retry.
- **CLIs:** the app never reads or stores a CLI's login. The owner signs in with the CLI's own command, or starts the container with a token from `claude setup-token`, and the AI settings show the sign-in command while the CLI is signed out. Save and Verify stay off until it is signed in. The CLI runs with its tools turned off in an empty folder and a minimal environment, because every Digest call reads other people's posts, and at most 2 CLI tasks run at once on an Instance ([AI tasks and Providers](architecture/ai-tasks-and-providers.md), CLI executors). A CLI that fails to start frees its slot for the next task. The Import screen suggests an API key when a plan Provider is picked.
- **OpenRouter Connect:** the Connect button sends the owner to OpenRouter to approve a key and saves the returned key sealed, like a typed key. Once the key works, Connect opens Digests for older Items. It needs the Instance's public address (`THREADSIFT_PUBLIC_ORIGIN`); without it the button gives way to a note ([AI tasks and Providers](architecture/ai-tasks-and-providers.md), OpenRouter Connect).
- **Model field:** a Provider that needs a Model refuses a Model of only spaces, and the error stays until the owner edits the Model or Effort or picks another Provider or CLI choice.
- **Model list:** Model is a choice from the list the Provider answers, with the Provider's display name above the id where it reports one: Anthropic, OpenRouter and Codex report one, and OpenAI, xAI and a compatible URL show the id alone. Workers AI and Claude Code have no list of their own, so Threadsift offers a list kept from their documentation and says above it that the names come from the documentation, not from the Provider. A list of more than 20 models has a filter above it that matches name and id, and it shows at most 100 matches with a line that says how many match. The last choice, Other…, opens a text box for a model the list does not hold. Where no list can load, Model is the text box alone under one line that says why: the list is loading, no key is entered yet, the Provider rejected the key, the Provider could not be reached (with Try again), the list did not load (with Try again), the server lists no models, the list is empty, or the Base URL is refused. Under Custom, Claude Code and Codex offer first the model that runs when Model is empty, named when Threadsift names one (Default (uses that model)) and CLI default only when the CLI picks its own, and Effort lists the levels reported for the chosen model: Codex reports them per model, and Claude Code reports one set through `claude --help`, which Effort shows only when that help can be read. Choosing a model clears an effort it does not report. Anthropic, xAI and OpenRouter list the levels of their models too, as the next bullet says ([AI tasks and Providers](architecture/ai-tasks-and-providers.md), Model lists).
- **Effort for an API Provider:** Anthropic, xAI and OpenRouter show an Effort list under Model, with Model default first, only when the Provider's own model list reports levels for the chosen model. The list holds the reported levels and no others. OpenAI and a compatible URL report no levels, so they show no Effort, and neither does a model that reports none. Model default stores no level, and an AI task then sends the request it sends without this setting. A stored level goes with every AI task, in the parameter the Provider documents for it. Choosing another model, or typing a model name, clears a level the new model does not report. Save does not ask the Provider. When the Provider refuses the level, Verify says so in one line, and a Digest that meets the refusal fails with Try again. OpenRouter Connect stores no Effort, so the owner chooses it and presses Save after connecting ([AI tasks and Providers](architecture/ai-tasks-and-providers.md), The HTTP executor).
- **Key and Base URL:** a typed API key goes only to the Base URL that the form held when the key was typed. A list request and a Save carry the key only for that address. Changing the Base URL clears the typed key, says so, and sends no key to the new address until the owner types it again, also when the same key is typed again; an empty key field is not announced as cleared. A list shows only for the address in the field. A saved key applies while Provider and Base URL stay as saved, so choosing another model never asks for the key again. A Base URL with a query part, a fragment or a bare `?` is refused.
- **Default model:** Claude Code and Codex offer Recommended, CLI defaults and Custom for Verify and every AI task. Only Custom shows Model and Effort, and it requires at least one of them. Save refuses control characters in either field. A model alone uses its CLI default effort, and an effort alone uses the recommended model ([Choose a model and effort](guides/providers.md#choose-a-model-and-effort)). The owner's picks and the Digest comparison are in [Decisions and evidence](architecture/decisions-and-evidence.md#ai-providers).

## Grok Bot

```text
A. The owner drops a link in a Grok Bot chat
   owner      sends the link to the Grok Bot
   Grok Bot   calls POST /api/items on Threadsift, through MCP or an agent token

B. Scheduled X bookmark sync
   Grok Bot   every 3 hours reads the X bookmark list from the top
   Grok Bot   sends the post ids to Threadsift in batches
   Threadsift asks the bot for each new thread (flow C)

C. Intake webhook
   owner      pastes an X link into Threadsift
   Threadsift posts the link to the routine's webhook URL with its key, and the Grok Bot wakes
   Grok Bot   fetches the post, thread and replies (X connector) and writes the Digest
   Grok Bot   calls POST /api/ai-tasks/{id}/intake with the content, the Digest and the task's credential
   (POST /api/items takes no task id, so a callback is never an ordinary save)
```

- The first release works with Grok Bot three ways: saving a link dropped in a Grok Bot chat, a scheduled X bookmark sync routine, and an intake webhook through which Threadsift hands X links to the owner's bot.
- **Setup:** the owner connects Threadsift to Grok Bot once. On the bot's side, they give the bot Threadsift's URL and a token made in Agent tokens (only the bot keeps that token). For C, they paste the webhook routine's URL and key into the Grok Bot section of Settings, which has a Test button that sends a harmless ping.
- The section holds the address and the key and no token. The key stays on the server, sealed, and no screen or route shows it again. Save and Remove contact no one, and Test sends one ping with no library text and costs the bot one run. A new address needs a new key. The address must be a public `https` address.
- **The Threadsift bot:** a public Grok Bot template with one skill that saves links dropped in chat, searches the library, runs the X bookmark sync and answers Threadsift's webhook. Its [setup guide](../bot/setup.md) asks for Read and Add. With these scopes, sending a thread for an Item that holds content keeps the saved copy, and the bot tells the owner that replacing it needs Delete. The bot's Digest reuses the library's Topic names and, when one fits, a Tag it already has, and otherwise picks its Tags itself.
- When the Threadsift bot deletes an expired task folder, it removes the task’s lock file while holding that lock. An active task keeps its lock.
- **Bot updates:** the Instance names the bot release it expects. After the bot answers a webhook task, and when it reads the bookmark marker at the start of a sync, the bot reports its version and, while automatic install is on (the default), installs that release when it is newer than the bot's own, once the release's hash list matches the hash the Instance names and every file matches that list; its skill is saved at the owner's next Threadsift request in its chat, and again at each later request until the save works, and the bot says so once, after it saved the skill. A release whose hashes do not match installs nothing and the bot tells the owner once. The bot never moves itself back to an older release: when the Instance expects one, it installs nothing and tells the owner once, and "update threadsift" moves it back, never below bot-v14. The automatic update never changes a routine, and a release that is not published yet installs nothing and tells nothing; a release that changes a routine's text tells the owner, and "update threadsift" updates a changed routine prompt and says that a release is not published ([Extension and Threadsift bot](architecture/extension-and-threadsift-bot.md#self-update)).
- The Threadsift bot section of Settings shows the bot's version beside the expected release, when the bot last reported, the notice that an update waits, a bot that runs a newer release, a skill update that waits for the owner's next Threadsift request or a refused release, and the choice to install updates automatically or when asked. Only an agent token with the `add` scope may report the bot's install; the owner's session is refused.
- **AI tasks:** when Grok Bot is the Provider, Threadsift sends it every AI task (a Digest, a Topic overview, a Related Items pick, the weekly Proposals) through the same webhook, and the bot posts the result back. When the text, the Digests, the Tags, the Topics or the Topic page a sent task read change before the bot answers, Threadsift drops that task and sends one on the current input, instead of waiting up to the task's hour for an answer about the old input. Without Grok Bot, every model task runs on the Provider the owner picked, and the X reader choice decides who reads a fresh X link ([AI tasks and Providers](architecture/ai-tasks-and-providers.md), Grok Bot).
- **Speed:** an X link through the webhook may take longer than a direct fetch, because the bot has to wake and run. The Item shows "Waiting for Grok Bot…" until the bot answers.

## Obsidian vault mirror

- The owner opens the Obsidian section of Settings, enters a GitHub repository, an existing branch and a fine-grained token, and uses Verify to check that the branch is reachable. Verify writes no file and does not test write permission, and with the token field empty it uses the saved token. Save seals the token under the Instance's secret key and never returns it to a screen or route. Agent tokens cannot use these settings routes.
- On the container, the owner can choose Folder in Obsidian and enter the path from the [vault mount instructions](guides/self-hosting.md#mount-an-obsidian-vault). Verify reports whether the mounted folder is writable and distinguishes a missing folder from a write refusal. The mirror writes only within the `Threadsift` folder of the vault and removes only files it wrote. An owner file at a generated path pauses that subject, and the Log records it once. Cloudflare offers GitHub.
- Saving a destination queues every Item and Topic page, the Index and the Log, and library changes queue the notes they affect. Switching destinations mirrors the whole library to the new destination and leaves the old files in place.
- Each Item note keeps an Item-id path with the current title as an alias. Its front matter holds Source, URL, author, dates, Topic, Tags and Read state. The body holds wikilinks to the Topic page and Related Items, plus the Summary, Key points, Highlights, Note, post text and Kept comments. The note uses the Export’s rules for Markdown, plain-text fields and stored images. Stored images sit beside the note. A refresh adds new images and removes images the Item no longer holds.
- A Topic page note keeps a Topic-id path through a rename and holds the overview, Known disagreements and wikilinks to its Items. Overview citations link to the cited Item notes by title. A mark with no cited Item is omitted. The Index links to every Topic page and shows its Item count and overview line. The Log links to notes by UTC month, newest month first. Each month lists its entries newest first.
- A Topic merge removes the old Topic page note and rewrites the affected Item notes and their wikilinks to the surviving Topic. A Tag merge rewrites the affected Item notes. Accepting a lost Highlight, an overview gap or a disagreement updates the notes when the change is stored.
- A file above GitHub's 100 MiB limit is omitted and recorded in the Log.
- One writer drains the queue, with the same file paths and Markdown for either destination ([Vault mirror](architecture/vault-mirror.md) holds the writer, retry and Restore rules).
- The mirror is one-way: the owner reads in Obsidian and edits Highlights and Notes in Threadsift. Vault repositories on other Git hosts are not in the first release.

## Access

- **Read-only demo.** With `THREADSIFT_DEMO_MODE=true`, anyone can read the library without signing in. Every page identifies the read-only demo. The Instance refuses writes, refuses `/share`, `/mcp` and owner sign-in, hides Paste, opens the Library at the Settings and Import addresses, runs no jobs and cannot use Workers AI.
- **Sign out.** Sign out in the Instance menu ends this browser's session and opens the sign-in screen. Other browsers stay signed in. In the Password section of Settings, “Sign out of every browser” asks once, ends every session and opens the sign-in screen. The action ends the sessions that exist when it runs. A sign-in that finishes at the same time needs the password. Agent tokens keep working in both cases. If this browser’s session has already ended, sign in and press the button again.
- **Owner password.** Signed in, the owner changes the password in Settings with the current one. Every other session ends, the owner's own session gets a new id, and agent tokens keep working.
- **A lost password.** An owner who lost the password sets `PASSWORD_RESET_CODE` on the server (a container environment variable read at start, or a Worker secret), opens "Reset password" on the sign-in screen and enters the code with a new password. The code is an operator credential of at least 32 characters, works once, ends every session and keeps the agent tokens unless the owner checks “Also revoke every agent token”. A failed reset keeps every token. With no code on the server nobody can reset anything ([Access](architecture/access-owner-login-agent-tokens-mcp.md)).
- **A wrong secret.** A locked attempt answers 429 with `Retry-After`. A checked attempt with a wrong setup code, password, current password or reset code answers 403 with its own `code`: `wrong-setup-code`, `wrong-password`, `wrong-current-password` or `wrong-reset-code`.
- **Revoke all tokens.** In Settings the owner can revoke all agent tokens in one write. The confirmation shows how many tokens will lose access. If the list changes, Settings shows the new count and asks again.
- **Agent access.** Besides the HTTP API, the app serves an MCP endpoint whose tools search Items, read one Item with its Digest, Highlights and Note, and add a link. Each tool runs the same code as the matching HTTP call.

### Token scopes

Each agent token carries scopes that limit what it calls:

| Scope | What it allows |
|---|---|
| `read` | Search and read Items, Topic pages, the Index, the Log, the Proposals, the Highlights page and stored images, and list the token's own scopes (`GET /api/scopes`). |
| `add` | A Paste (with `delete` to replace stored content with caller-supplied text) and a batch of links, and the Threadsift bot's report of its install. |
| `digest` | Queue a Digest or a Topic page overview again, and send a Digest with a Paste. |
| `delete` | Delete an Item or, with `add`, replace its stored content with a supplied page or thread. |
| `reddit` | Connect and disconnect the Reddit account through `/api/reddit-account` (reading it there needs `read`). |

- The owner picks the scopes when creating the token, and a new token starts with `read` and `add`. Each scope's checkbox has its own line under the group that says what the scope allows. A call outside the token's scopes answers 403.
- An agent token needs both `add` and `delete` to send a `page` or `content` for an Item that already holds content. Without `delete` the Paste saves nothing. A new link, an Item with no content, a Paste of the link alone and a Reddit thread fill keep their usual scope requirements.

### Token budget

The Daily budget counts new Items, which can use Provider calls or X credit. Deleting an Item frees its place, so the Daily budget does not bound how many new Items a token with both `add` and `delete` can save in a day. Settings counts only the Items that token added today and that still exist. A known link, a refused host, a read and a search do not count.

- The day is a fixed UTC day. A spent token gets 429 with a `Retry-After` of the seconds until 00:00 UTC, and the MCP tool `add` returns an error result with `code: budget-spent`.
- A new token starts at 200 Items a day. The owner can set another whole number above 0, or no budget, when making the token and afterwards in Settings. A token with no budget set is unlimited.
- A batch that would cross the budget is refused whole and saves nothing. When another request of the same token saves Items while a batch runs, the batch stops at the link that would cross the budget: its 429 lists the links saved before it, they stay saved, and the import cursor stays.
- The owner's session has no budget. Settings shows each token's use and marks a spent one.

## Interfaces

`GET /api/openapi.json` describes the REST routes with their bodies and status codes. [HTTP interfaces](architecture/http-interfaces.md) holds the rules around them, and its MCP and Web Share Target sections cover `/mcp` and `/share`, which the document leaves out.

- The paste box, the Extension and agents use the same HTTP API, and every route answers a refusal the same way for every caller ([HTTP interfaces](architecture/http-interfaces.md)).
- An id in a path and each number in a cursor is a whole number in decimal digits from 1 to 9007199254740991. Any other text in an ordinary parameter answers 400, so one record has one address; the Grok Bot task routes and the image route answer differently ([HTTP interfaces](architecture/http-interfaces.md), Canonical numbers).
- Every call needs the owner's session or an agent token, except the session check, the first-run setup, the sign-in, the password reset and the three Grok Bot task routes, which take the task's own callback credential.
- The owner's session alone calls `/api/settings`, `/api/tokens`, `/api/password`, the sign-out, a Read state change, a Highlight and a Note.
- The MCP endpoint `/mcp` offers `search`, `read` and `add` to an agent token, and cannot write a Highlight, a Note or a Read state.
- The Web Share Target is a form `POST /share` that needs the owner's session.
- The Export and Restore routes answer 403 to an agent token, because a leaked token must not copy the library in one request.
- `PUT /api/bot/install` takes an agent token with `add` and answers 403 to the owner's session.

## Install and deployment

| | Container (Podman or Docker) | Cloudflare (Worker) |
|---|---|---|
| Storage | SQLite and a folder for images | D1 and R2 |
| AI Providers | every row of AI providers marked for the container | API keys, OpenRouter, an OpenAI-compatible URL at a public HTTPS address, Workers AI, Grok Bot |
| X fetching | Grok Bot webhook, the grok CLI installed by the owner, or the X API with the owner's token, as the owner chooses through `PUT /api/settings/x` | Grok Bot webhook or the X API; without either, X links are Link-only Items |
| Reddit | Extension, `.json` paste, archive fill, the owner's Reddit account, Link-only Items, own adapter if added | Extension, `.json` paste, archive fill, the owner's Reddit account, Link-only Items |
| Vault mirror | Item notes and the library wiki in a GitHub repository or mounted folder | Item notes and the library wiki in a GitHub repository |
| Deploy button | none needed | Deploys `release` to the owner's Cloudflare account and creates a GitHub copy in the owner's account. The copy is private when the owner selects **Create private Git repository**. |
| Cost to the self-hoster | their own server | Cloudflare's $5 a month Workers Paid plan; the reason is in [Cloudflare deploy button](architecture/cloudflare-deploy-button.md) |

- A self-hoster can deploy a Cloudflare Instance with the README button or run `pnpm run deploy` to deploy or update an Instance while keeping its library. If the web build or Worker bundle check fails, the command stops before it changes D1. The button's [live run on 2026-11-19](architecture/cloudflare-deploy-button.md#live-run-on-2026-11-19) verified owner setup, a working Reader, and a later release that kept the library.
- A standalone repository copied from the `release` branch checks for updates weekly or on demand once the owner [sets up the workflow and its token](guides/self-hosting.md#update-a-cloudflare-copy). A failed update opens an issue in the copy.
- The container image is published as `ghcr.io/kyanitehq/threadsift`. Each release tag publishes its version, such as `1.4.2`; a stable release also moves `1.4`, `1` and `latest`, the `release` branch and the GitHub Release's Latest mark, each unless a newer stable tag exists in its range, and a release candidate moves none of them ([CI, releases and rollback](architecture/ci-releases-and-rollback.md), Releases).
- Each release has one version, in Semantic Versioning from `v1.0.0`, with at most 9 digits per numeric component. The release command writes it into the app, the image and the Extension, and the gate fails when the image or the Extension carries another version than the app; the bot keeps its own `bot-v` numbering, and the Instance names the bot release it expects. A patch release never carries a migration, and the root changelog holds each release's notes ([CI, releases and rollback](architecture/ci-releases-and-rollback.md#versions-and-the-release-pull-request)).
- Each release attaches the Extension's Chrome zip, Firefox zip and source archive to its GitHub Release. A daily check fails, which mails the owner, when a store rejects, takes down or warns the Extension, or still shows an older version 21 days after a stable release ([CI, releases and rollback](architecture/ci-releases-and-rollback.md#store-status)).
- **README.** It shows the library in the List layout, the Reader, the Grid layout, the Highlights page and a Topic page, each as a screenshot in Light and Dark, and the same Topic page in three Styles. Every screenshot shows made-up Items in a local Instance and is framed on a backdrop built from the design tokens; [Development environment](architecture/development-environment.md#readme-screenshots) says how `node tools/readme-images/build.ts` makes them again. The README lists the container and Cloudflare install routes side by side.

## Hosted product (after the first release)

- AI comes from API keys, OpenRouter's Connect, Workers AI or the user's Grok Bot. There is no Claude plan login. Sign in with ChatGPT and an xAI plan login come only after the vendor says they are allowed.
- Reddit Items are Link-only, plus what the user's Extension sends, with no archive fill and no account option, until Reddit gives written consent for a paid service.
- X Items are Link-only Items. X has published no answer on whether a Digest must go when its post is deleted, whether a shown post needs a lookup first, or how many end users pay-per-use allows ([Decisions and evidence](architecture/decisions-and-evidence.md#x-developer-terms)).
- The price is not decided ([Decisions and evidence](architecture/decisions-and-evidence.md), The hosted product).

## Later (not in the first release)

- The hosted product (above).
- A desktop app and mobile apps.
- A listing in Grok Bot's plugin catalog, once the way a third party gets listed is known. It needs OAuth on the MCP endpoint.
- Imports from browser bookmark files and from other apps (Raindrop, Pocket, Karakeep).
- Two-way Obsidian sync.
- Digest or resurfacing: the day's new saves, and one old save worth rereading.
