# Threadsift

A reading library: the owner pastes a link to something they saved, the app fetches it, an agent keeps the useful parts and grows a small wiki of the library, and everything is read, searched and filtered on one page.

## Language

### The app

**Threadsift**:
The product: the app, its repo and, later, its hosted service.
_Avoid_: Library (as a product name), commonplace

**Instance**:
One running copy of Threadsift with one owner, self-hosted in a container or on Cloudflare.
_Avoid_: Server, deployment, workspace

**Provider**:
Where the agent's AI comes from: an API key, OpenRouter, Workers AI, a CLI signed in on the server, or Grok Bot.
_Avoid_: Model, backend, LLM

**Owner key**:
The generated credential the owner saves to sign in to one Instance. Setup, reset and a change in Settings show a pending key once. The owner activates it from the reveal. The Instance keeps only its digest.
_Avoid_: Secret key, Provider key, agent token

**Demo visitor**:
Anyone who reads an Instance that runs as a read-only demo, with no sign-in. The Instance answers a Demo visitor's reads with the public address of each Item and refuses every write. The web app leaves out the pages and controls that only the owner uses.
_Avoid_: Guest, anonymous user, viewer

### Saving

**Item**:
One saved thing in the library: a Reddit post or comment, an X post, a GitHub repo, an article, or another link.
_Avoid_: Save, bookmark, post, entry

**Source**:
Where an Item comes from: Reddit, X, GitHub, Article or Other.
_Avoid_: Platform, provider, site

**Paste**:
The act of adding one Item by pasting its link; pasting a known link again refreshes that Item.
_Avoid_: Import, capture, add-link

**Import**:
Adding many Items at once: the owner's X bookmarks, or a pasted or uploaded list of links.
_Avoid_: Bulk paste, sync, backfill

**Daily budget**:
The number of new Items one agent token may add in a UTC day. It counts the Items that token added that day and the library still holds, so deleting an Item frees its place. A link the library already holds does not count.
_Avoid_: Quota, rate limit, allowance

**Extension**:
The browser extension that saves the page in the owner's own tab, including a Reddit post with its visible comments and, as far as Reddit's request limit allows, the replies behind its `more` stubs.
_Avoid_: Clipper, add-on, plugin

**Short-link alias**:
A short link's or Reddit share link's normalized address, kept with the Item it made or reached, and the address it resolved to, so that pasting it again, or Try again, reaches that Item and fetches it from a working address.
_Avoid_: Redirect, mapping

**Link-only Item**:
An Item stored with its link and, when the source gave them, its title, author and, for a Reddit link, community, and with no fetched content (no post text, no saved thread and no repository), such as a Reddit link saved without the Extension. A Reddit Item stops being Link-only when Arctic Shift or the connected Reddit account fills its thread. An X Item becomes Link-only when the Daily check removes its post, and then keeps no author or posted date.
_Avoid_: Stub, placeholder, bookmark

**Daily check**:
The job that, once a UTC day, asks X about every X post an Item stores (its post, its stored replies, the posts it quotes and the follow-ups of its Author thread) and about each post that the Item's Digest was made from and a later read left out, removes the X content of an Item whose post X reports deleted, protected, suspended or deactivated, and reads an edited post again. **Check now** (a Settings button) asks X about the same posts with a plain lookup, which costs X credit, removes the X content of Items whose posts X no longer shows, and finds no edit. Settings shows the last result of each apart from the other. Both spend the Daily check limit, apart from the limits of the X API reader.
_Avoid_: Sweep, compliance job, sync

**Threadsift bot**:
The public Grok Bot template that saves links from chat, syncs X bookmarks and answers Threadsift's webhook for its user.
_Avoid_: Grok integration, assistant

**Bot setup**:
The page at `/bot-setup` that connects the Threadsift bot to an Instance in 4 steps: the template address, the Instance's public address and an agent token, the saved webhook, and a test task.
_Avoid_: Bot wizard, onboarding, integration page

**Digest**:
The agent's output for one Item, stored apart from the fetched content: clean title, Topic, Tags, Summary, Key points and the ids of Kept comments. A caller may send one with a Paste; it waits for the fetched text and publishes without a Provider call.
_Avoid_: Analysis, enrichment, AI output

**AI task**:
One piece of agent work on the library: a Digest, a Topic page overview, a pick of Related Items, the weekly Proposals, or the Grok Bot's read of an X link.
_Avoid_: Job, prompt, request, AI call

### Sorting

**Topic**:
The one broad subject of an Item, from a list the agent keeps and grows. An incoming name loses default-ignorable Unicode characters and unassigned code points. Topics keep the first spelling of that name, and `catalogKey` defines their identity.
_Avoid_: Category, folder

**Tag**:
One of up to 3 short labels a Digest sets on an Item; the UI has no direct Tag editor, and an accepted merge of two Tags changes them too. Tags follow the same naming and key rules as Topics.
_Avoid_: Label, keyword

### The library wiki

**Topic page**:
The page for one Topic: the agent's short overview, built from that Topic's Items, the Known disagreements (the accepted pairs of its Items that disagree, with the agent's reason), and the list of those Items. Its address is the Topic's key.
_Avoid_: Category page, wiki page

**Related Item**:
Another Item the agent linked to this one, with a one-line reason.
_Avoid_: Similar item, backlink, recommendation

**Index**:
The page that lists every Topic with its Item count and overview line.
_Avoid_: Home, dashboard, catalogue

**Log**:
The list of committed library changes and files the Vault mirror skipped, newest first, from the day the Instance began it.
_Avoid_: History, activity feed, audit trail

**Log entry**:
One line of the Log. `LOG_ACTIONS` lists the kinds, such as an `ingest` (a Digest for an Item that holds none), a `digest` (one that replaces another) and a `vault-file-conflict` (an unowned file at a Folder mode path). It keeps the title and names as they were when the change committed. When the Daily check removes an Item's Digest, it deletes the Item's Log entries too; a dropped reply that was not a Kept comment leaves both.
_Avoid_: Event, Audit record

**Proposal**:
A change the agent suggests on the weekly Proposals page: merging two Tags, merging two Topics, removing a Highlight that is no longer found, writing again the overview of a Topic that leaves Items out, or two Items of one Topic whose Summaries disagree. The owner accepts or rejects a Proposal of every kind, and the Instance keeps a decided Proposal as accepted or rejected.
_Avoid_: Suggestion, lint, fix

**Declined pair**:
Two Tags, or two Topics, that a weekly check sent to the agent and the agent did not judge to be the same. The Instance keeps the pair so that no later check sends it again. It is no Proposal, and the owner never sees it.
_Avoid_: Declined Proposal, rejected pair, verdict

**Proposals page**:
The page, at `/proposals`, that lists the open Proposals of the weekly check and the one being applied, each with the agent's reason, and lets the owner accept or reject each.
_Avoid_: Suggestions page, Inbox

**Pin**:
An accepted correction kept so that a later regeneration cannot undo it. A Pin of a Tag merge or a Topic merge records the merged-away key and the one it went into, so no later Digest creates the merged-away Tag or Topic again, and a Topic's old address opens the Topic it went into. A Pin of a disagreement names two Items that disagree and holds only while both Items carry the Digests it was accepted on.
_Avoid_: Override, lock

### Reading

**Summary**:
Two lines covering the Item and what its Kept comments concluded.
_Avoid_: Description, excerpt, TL;DR

**Key points**:
The short list of points under the Summary.
_Avoid_: Highlights, takeaways

**Kept comment**:
A comment the agent kept because it adds a fact, a fix, a working link or command, first-hand experience or a real counterargument.
_Avoid_: Top comment, filtered comment

**Context stub**:
One line in a comment tree that stands in for comments not shown: a dropped parent or a parent missing from an X thread or a Reddit archive fill, so the replies under it still read correctly, or replies that were not saved. The second kind is a Reddit `more` stub, or the last line of an X thread whose post reports more replies than the thread and its Author thread hold, whose read left replies out, or whose post reports no count; it says they were not saved.
_Avoid_: Placeholder, removed comment

**Reader**:
The view that shows one Item in full. It holds the header, Summary, Key points, post text, Related Items and comments. Once a Digest covers the thread, the comments are the Kept comments and any comment that holds an attached Highlight. Until then they are every comment that passes the first step of the comment filter. It also holds the link a Reddit link post points at and the owner's Highlights and Note. When it is wide enough, it holds Contents too. Its back control leads to the page where the reading started, or to the Library.
_Avoid_: Detail view, article view

**Contents**:
The list of an Item's sections and of the post text's own headings in the side column of a wide Reader, shown when it has 2 or more entries: each entry leads to its section or heading, and the entry being read is marked.
_Avoid_: Table of contents, TOC, outline, section nav

**Kept strip**:
The monospaced text that opens a List row and a Grid card and starts the line under the Reader's title: it names where the Item came from and, for a thread, gives the total comment count followed by the number shown before a Digest or the number kept once a Digest covers the thread.
_Avoid_: Meta line, badge, header

**Cover**:
What a Grid card shows when it has no picture to show: text from the Item, a mark for its Source and a tint from its Topic. In a List row the same Item shows a tile with only the mark and the tint. [Covers](DESIGN.md#covers) says which text it takes and in which faces.
_Avoid_: Placeholder, generated image, thumbnail

**Author thread**:
The posts an X post's author wrote as a chain of replies to their own post. The Reader shows them as part of the post text, in order, once each is checked against X (a Paste's own text is not checked); a follow-up that fails the check is left out and the post text says a part was not saved.
_Avoid_: Thread (alone, it also means the replies), self-replies, author chain

**Quote chain**:
The posts an X post quotes: the post it quotes, the post that one quotes, and so on, 5 at most. The Reader shows each as part of the post text under the post that quotes it, with its author, time and link. It shows a quoted post once it is checked against X (a Paste's own text is not checked). A line that says quoted posts were not saved replaces a quoted post that fails the check, with the ones after it, and a quoted post that X shows but the read did not return.
_Avoid_: Quote thread, quoted tweet, embed

**Today page**:
The page at `/today`, linked from the masthead, that only the owner opens. It lists the Items saved since 00:00 UTC of the current day, newest first, and one older Item to read again. When the Instance picks the older Item, it was saved before that day, has fetched content (a Link-only Item is never picked) and is not Read, and it is not the older Item of the previous UTC day. The Instance keeps the day's pick, even once it is Read, until the owner replaces it with Another on the Shelf.
_Avoid_: Daily digest, Inbox, Feed

**Reading progress**:
How far down the Reader the owner scrolled in an Item, a whole percent from 1 to 99, or 100 only when the Reader is at its end (within 1 CSS px), kept on the Instance and drawn as a thin line along the bottom edge of the Item's List row or Grid card. Scrolling back to the top clears it, and so does the mark that makes a Read Item Unread. The Reader's reading place stays in the browser tab; the progress is shared by every browser.
_Avoid_: Read state, Progress bar, Completion

**Read**:
The state, kept on the Instance for each Item, that says the owner is done with it. An Item becomes Read when its Reading progress reaches 100, when the owner opens it in the Reader and it fits on one screen, or when the owner marks it as read, which works on every Item. Scrolling back does not undo it. When the owner marks a Read Item as unread, it loses its Reading progress and is Unread. Other text in place of the text the Item held makes it Unread too. A refresh that finds the same text, and the first content of an Item that held none, change nothing. When the Daily check removes the whole X content of an Item, a Read Item stays Read without its Reading progress, and any other becomes Unread. An Item that is not Read is **Started** while it has a Reading progress, and **Unread** without one.
_Avoid_: Done, Finished, Read state, Read to the end

**View**:
Which Items the library lists by how far the owner read them: To read (every Item that is not Read), Started or All. Search, the filters and the Sort order apply inside the View.
_Avoid_: Tab, Read filter

**Shelf**:
The Items that the Instance picks for the owner to stand above the library: the Item to continue, the 3 newest Items saved since 00:00 UTC, and the older Item of the day, the same one that the Today page shows. The Item to continue is the one last read in this browser while it is Started, else the newest saved Started Item. **Another** replaces the older Item with the next eligible one. Pressed again and again, it reaches every eligible Item before it repeats one. A Demo visitor gets no Shelf.
_Avoid_: Recommendations, Carousel, Inbox

### Keeping

**Highlight**:
A passage of an Item's post text or of one comment the Reader shows that the owner selected to keep; it stays when a refresh changes the text, marked as no longer found. A Proposal can suggest removing one that is no longer found, and only the owner removes a single Highlight, with Accept or with Remove in the Reader. Apart from the owner, only the Daily check removes Highlights: those that sit in the X content it withdraws, and, when the gone post is the Item's post, a quoted post or a follow-up, each one on the post text that was already no longer found.
_Avoid_: Clip, quote, annotation, bookmark

**Note**:
The owner's one free-text note on an Item.
_Avoid_: Comment, annotation, memo

**Highlights page**:
The page that lists every Highlight and Note across the library, newest first, each linked back to its place in the Reader.
_Avoid_: Clippings, journal, notebook

**Vault mirror**:
The Markdown copy of every Item, Topic page, the Index and the Log in a folder of the owner's Obsidian vault, updated by Threadsift and never read back.
_Avoid_: Sync, Obsidian export

**Export**:
The zip of the whole library that the owner starts and downloads: the manifest `threadsift.json`, every library record as JSON Lines files, and the Markdown note of each Item with its stored images and post text file beside it. The Instance builds it in slices, one export at a time, and keeps a ready one for 24 hours.
_Avoid_: Dump, archive

**Backup**:
The setting where the owner starts an Export, follows it, downloads the zip and deletes it, and where the owner starts a Restore. It names the screen, never the zip; `backup` in the code names the list of tables the Export holds.
_Avoid_: Export setting, Backups page

**Restore**:
The owner's upload of an Export zip into an Instance whose library is empty, and the run that brings every library record back with its id. The zip holds no Provider keys, owner key or agent tokens. The destination Instance has its own owner key. A Restore preserves the destination Instance's Theme and shared Look settings. It is not an Import, which adds links.
_Avoid_: Import (of a zip), recovery, migration

### Settings

**Setting**:
One entry of the list on the Settings page, such as AI Provider, X posts or Backup. Each has its own address under `/settings`, and the page shows one at a time. The list marks a setting only when it needs the owner, such as one whose saved key cannot be opened.
_Avoid_: Section, tab, preference pane

**Layout**:
How the library lists Items: List (filters, Item list and Reader as three panes) or Grid (a card grid). The owner switches Layout beside the search field.
_Avoid_: View mode

**Sort order**:
How the library orders the Items it lists: Newest saved (the default), Oldest saved or Newest posted, which puts an Item with no posted date last. The owner chooses it at the end of the list head, and each browser keeps its own.
_Avoid_: Sort by, Ordering

**Sheet**:
The Reader that opens over the Grid from 1080px wide. Its expand button opens the same Item as a full page. Below 1080px, Grid opens the page directly.
_Avoid_: Reader style, Open items as, Open mode, modal

**Look settings**:
The settings that change only appearance: Style, Text size, Text width and Card images. The shared Look settings are Style, Text width and Card images. The Instance also shares Theme. Each browser keeps its own Text size, Layout and Sort order.
_Avoid_: Preferences, theme settings

**Style**:
One of six ways to draw the pages: Marker (the default), Desk, Ink, Field, Gallery or Reading room. A Style sets the type, colours, corners, lines and shadows, and its colours follow the Theme.
_Avoid_: Skin, preset

**Reset look**:
The action that restores the shared Look defaults and resets Text size in the current browser. Other signed-in browsers read the defaults on their next load. It preserves Layout, Sort order and Theme.
_Avoid_: Reset settings, restore defaults
