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
Where the agent's AI comes from: Claude Code or Codex signed in on the server, or Grok Bot.
_Avoid_: Model, backend, LLM

**Owner key**:
The generated credential the owner signs in with. The Instance keeps only its digest.
_Avoid_: Secret key, agent token

**Passkey**:
What a device or password manager keeps so that the owner can sign in with a fingerprint, a face or a PIN instead of the Owner key. The Instance keeps only the public half.
_Avoid_: Biometric login, security key, WebAuthn credential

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

**Waiting link**:
A link that is not in the library, because it did not open. When its website did not answer, Threadsift tries it again by itself for a limited time.
_Avoid_: Broken link, failed Item, pending link

**Import**:
Adding many Items at once: the owner's X bookmarks, or the links of a pasted text or a chosen file.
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

**Pasted text**:
The text of a Reddit post that the owner copies into its Item by hand.
_Avoid_: Paste, supplied content, manual text

**Daily check**:
The daily job that asks X about the stored X posts, all of them or as many as its limit pays for that day, removes what X no longer shows and reads edited posts again. **Check now** is the button that asks at once and finds no edit.
_Avoid_: Sweep, compliance job, sync

**Threadsift bot**:
The public Grok Bot template that saves links and answers Threadsift's webhook.
_Avoid_: Grok integration, assistant

**Bot setup**:
The page at `/bot-setup` that connects the Threadsift bot to an Instance.
_Avoid_: Bot wizard, onboarding, integration page

**Digest**:
The agent's output for one Item, stored apart from the fetched content: clean title, Topic, Tags, Key points and the lines From the comments. A part with nothing to say is empty. A caller may send one with a Paste.
_Avoid_: Analysis, enrichment, AI output

**AI task**:
One piece of agent work on the library, such as a Digest or a pick of Related Items.
_Avoid_: Job, prompt, request, AI call

### Sorting

**Topic**:
The one broad subject of an Item, from a list the agent keeps and grows.
_Avoid_: Category, folder

**Tag**:
One of up to 3 short labels a Digest, a Tidying or a Correction sets on an Item.
_Avoid_: Label, keyword

**Tidying**:
A run in which the agent files Items under fewer and clearer Topics and Tags, at most once a day. An Item that had Tags keeps at least one. The library shows what it changed, with **Undo**, for a limited time or until the owner dismisses it.
_Avoid_: Cleanup, merge, Proposals, reorganisation

**Correction**:
A change to the titles, Topics or Tags of up to 50 Items that a program with an agent token makes in one call. The library shows it like a Tidying, under the token's name, or as **You** when the owner makes the call.
_Avoid_: Edit, patch

### Related Items

**Related Item**:
Another Item the agent linked to this one, with a one-line reason.
_Avoid_: Similar item, backlink, recommendation

### Reading

**Key points**:
Up to 5 sentences that say what the post itself says, above its original text.
_Avoid_: Summary, highlights, takeaways

**From the comments**:
Up to 3 sentences under the Key points, each saying what one Kept comment adds.
_Avoid_: Comment summary, top comments

**Reading language**:
The language of the titles, Topics, Tags, Key points and lines From the comments that the agent writes. The original text stays in its own.
_Avoid_: Locale, translation, interface language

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

**Made picture**:
The picture that Codex makes from the title and Tags of an Item that has none. A picture of the Item's own takes its place.
_Avoid_: AI image, illustration, Cover

**Author thread**:
The chain of replies an X post's author wrote to their own post.
_Avoid_: Thread (alone, it also means the replies), self-replies, author chain

**Quote chain**:
The post an X post quotes, the post that one quotes, and so on, 5 at most.
_Avoid_: Quote thread, quoted tweet, embed

**Opened**:
The state of an Item from the first time the owner opens its page, for good. Until then the Item is **New**.
_Avoid_: Read, Unread, Started, Done, Read state

**View**:
Which Items the library lists: All, where it opens, or To read (the New ones). A search on the page goes through all Items.
_Avoid_: Tab, Read filter

### Keeping

**Highlight**:
A passage of an Item's post text or of one comment that the owner selected to keep. It stays when a refresh changes the text, marked as no longer found. The owner can write one short note on it, always called "the note on a Highlight", which goes when the Highlight goes.
_Avoid_: Clip, quote, annotation, bookmark

**Note**:
The owner's one free-text note on an Item.
_Avoid_: Comment, annotation, memo

**Highlights page**:
The page that lists every Highlight and every Note across the library. Its search also finds a Highlight by the note on it, which stands under the quote.
_Avoid_: Clippings, journal, notebook

**Export**:
The zip of the whole library that the owner starts and downloads, or that a Daily copy puts in the bucket.
_Avoid_: Dump, archive

**Daily copy**:
The Export that Threadsift makes by itself once a day and keeps in the owner's bucket.
_Avoid_: Automatic backup, snapshot, sync

**Backup**:
The setting where the owner starts an Export or a Restore and sees the Daily copy, never the zip. `backup` in the code names the module that holds Export, the Daily copy and Restore, and the list of tables an Export holds.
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
