# Threadsift

A reading library. Use these exact terms in code, docs and interface text. Limits and timings are in the code.

## Language

### The app

**Threadsift**:
The product: the app, its repo and, later, its hosted service.
_Avoid_: Library (as a product name), commonplace

**Instance**:
One running copy with one owner, in a container or on Cloudflare.
_Avoid_: Server, deployment, workspace

**Provider**:
Where the agent's AI comes from: an API key, OpenRouter, Workers AI, a CLI signed in on the server, or Grok Bot.
_Avoid_: Model, backend, LLM

**Owner key**:
The generated credential the owner signs in with. The Instance keeps only its digest.
_Avoid_: Secret key, Provider key, agent token

**Demo visitor**:
Anyone who reads an Instance that runs as a read-only demo, with no sign-in.
_Avoid_: Guest, anonymous user, viewer

### Saving

**Item**:
One saved thing: a Reddit post or comment, an X post, a GitHub repo, an article, or another link.
_Avoid_: Save, bookmark, post, entry

**Source**:
Where an Item comes from: Reddit, X, GitHub, Article or Other.
_Avoid_: Platform, provider, site

**Paste**:
Adding one Item by its link, or refreshing the Item that already holds the link.
_Avoid_: Import, capture, add-link

**Import**:
Adding many Items at once: the owner's X bookmarks, or a list of links.
_Avoid_: Bulk paste, sync, backfill

**Daily budget**:
The number of new Items one agent token may add in a UTC day.
_Avoid_: Quota, rate limit, allowance

**Extension**:
The browser extension that saves the page in the owner's own tab.
_Avoid_: Clipper, add-on, plugin

**Short-link alias**:
A short link or Reddit share link kept with the Item it reached and the address it resolved to.
_Avoid_: Redirect, mapping

**Link-only Item**:
An Item with no fetched content, only its link and details such as a title.
_Avoid_: Stub, placeholder, bookmark

**Daily check**:
The daily job that asks X about every stored X post, removes what X no longer shows and reads edited posts again. **Check now** is the button that asks at once and finds no edit.
_Avoid_: Sweep, compliance job, sync

**Threadsift bot**:
The public Grok Bot template that saves links and answers Threadsift's webhook.
_Avoid_: Grok integration, assistant

**Bot setup**:
The page at `/bot-setup` that connects the Threadsift bot to an Instance.
_Avoid_: Bot wizard, onboarding, integration page

**Digest**:
The agent's output for one Item, stored apart from the fetched content: clean title, Topic, Tags, Summary, Key points and the ids of Kept comments. A caller may send one with a Paste.
_Avoid_: Analysis, enrichment, AI output

**AI task**:
One piece of agent work on the library, such as a Digest, a Topic page overview or a pick of Related Items.
_Avoid_: Job, prompt, request, AI call

### Sorting

**Topic**:
The one broad subject of an Item, from a list the agent keeps and grows.
_Avoid_: Category, folder

**Tag**:
One of up to 3 short labels a Digest sets on an Item.
_Avoid_: Label, keyword

### The library wiki

**Topic page**:
The page for one Topic: the agent's overview, the Known disagreements (accepted pairs of Items that disagree) and the Items.
_Avoid_: Category page, wiki page

**Related Item**:
Another Item the agent linked to this one, with a one-line reason.
_Avoid_: Similar item, backlink, recommendation

**Index**:
The page that lists every Topic with its overview line.
_Avoid_: Home, dashboard, catalogue

**Log**:
The list of committed library changes and of files the Vault mirror skipped, newest first.
_Avoid_: History, activity feed, audit trail

**Log entry**:
One line of the Log, with the names as they were when the change committed.
_Avoid_: Event, Audit record

**Proposal**:
A change the agent suggests in the weekly check, which the owner accepts or rejects.
_Avoid_: Suggestion, lint, fix

**Declined pair**:
Two Tags, or two Topics, that an older build's check did not judge to be the same. Export and Restore carry the pair, and no check reads or adds one. The owner never sees it.
_Avoid_: Declined Proposal, rejected pair, verdict

**Proposals page**:
The page, at `/proposals`, where the owner reads and decides the open Proposals.
_Avoid_: Suggestions page, Inbox

**Pin**:
An accepted correction that a later regeneration cannot undo.
_Avoid_: Override, lock

### Reading

**Summary**:
Two lines covering the Item and what its Kept comments concluded.
_Avoid_: Description, excerpt, TL;DR

**Key points**:
The short list of points under the Summary.
_Avoid_: Highlights, takeaways

**Kept comment**:
A comment the agent kept because it adds something, such as a fact, a fix, experience or a counterargument.
_Avoid_: Top comment, filtered comment

**Context stub**:
One line in a comment tree that stands in for comments not shown or not saved.
_Avoid_: Placeholder, removed comment

**Reader**:
The page that shows one Item in full.
_Avoid_: Detail view, article view, Sheet, Reader pane

**Contents**:
The list of an Item's sections and headings beside the text of a wide Reader.
_Avoid_: Table of contents, TOC, outline, section nav

**Kept strip**:
The line of an Item with its origin and, for a thread, the count of its comments and of those shown or kept.
_Avoid_: Meta line, badge, header

**Cover**:
What stands in the place of a missing picture: a few of the Item's own words, or the mark of its Source, on the colour of its Topic.
_Avoid_: Placeholder, generated image, thumbnail

**Author thread**:
The chain of replies an X post's author wrote to their own post.
_Avoid_: Thread (alone, it also means the replies), self-replies, author chain

**Quote chain**:
The post an X post quotes, the post that one quotes, and so on, 5 at most.
_Avoid_: Quote thread, quoted tweet, embed

**Reading progress**:
How far down the Reader the owner stopped in an Item, in percent, kept on the Instance.
_Avoid_: Read state, Progress bar, Completion

**Read**:
The state of an Item the owner is done with. An Item that is not Read is **Started** while it has a Reading progress, and **Unread** without one.
_Avoid_: Done, Finished, Read state, Read to the end

**View**:
Which Items the library lists by how far the owner read them: To read (every Item that is not Read), Started or All.
_Avoid_: Tab, Read filter

**Shelf**:
The Items the Instance picks to stand above the library: the one to continue, the newest of today and one older Item, which **Another** replaces.
_Avoid_: Today page, Recommendations, Carousel, Inbox

### Keeping

**Highlight**:
A passage of an Item's post text or of one comment that the owner selected to keep. It stays when a refresh changes the text, marked as no longer found.
_Avoid_: Clip, quote, annotation, bookmark

**Note**:
The owner's one free-text note on an Item.
_Avoid_: Comment, annotation, memo

**Highlights page**:
The page that lists every Highlight and Note across the library.
_Avoid_: Clippings, journal, notebook

**Vault mirror**:
The Markdown copy of the library in the owner's Obsidian vault, updated by Threadsift and never read back.
_Avoid_: Sync, Obsidian export

**Export**:
The zip of the whole library that the owner starts and downloads.
_Avoid_: Dump, archive

**Backup**:
The setting where the owner starts an Export or a Restore, never the zip. `backup` in the code names the module that holds both, and the list of tables an Export holds.
_Avoid_: Export setting, Backups page

**Restore**:
The upload of an Export into an Instance whose library is empty, which brings every record back with its id.
_Avoid_: Import (of a zip), recovery, migration

### Settings

**Setting**:
One entry of the list on the Settings page, such as AI Provider, X posts or Backup.
_Avoid_: Section, tab, preference pane

**Sort order**:
How the library orders its Items: Newest saved, Oldest saved or Newest posted. Each browser keeps its own.
_Avoid_: Sort by, Ordering

**Look settings**:
The settings that change only appearance: Style, Text size, Text width and Card images. Browsers share them and Theme through the Instance, except Text size.
_Avoid_: Preferences, theme settings

**Style**:
One of four ways to draw the pages: Marker (the default), Desk, Field or Gallery.
_Avoid_: Skin, preset

**Reset look**:
The action that restores the default Look settings and leaves Sort order and Theme.
_Avoid_: Reset settings, restore defaults
