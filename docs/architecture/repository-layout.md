# Repository layout

## The tree under src

Imports go one way, from right to left:

```text
contract < schema < kernel < core modules < core halves of the features < compose < src/http < http halves of the features < route list and app
```

`schema` holds the tables. The core modules each own state that many features use: `library-hold` closes the Library while a Restore writes and holds the identity of the database, `stored-files` owns the files of Items, `ai-tasks` holds the states of AI tasks and the writes that fail, expire, delete and clear them for any module (`ai` starts, answers and completes them), `x-verifications` the check of a thread that the Grok Bot read, `jobs` owns the job queue, `waiting-links` the links that did not open and their tries, `export-runs` the state of an Export run, and `digest-state` the state of a Digest that Items carry, the links from an Item to its Tags, and the `tidyings` and `tidied_items` rows of a Tidying, whose run it opens.

`tools/checks/table-owners.json` names in `tableOwners` the modules that may write each table. Another module calls a function of the owner. `check:stored-state` fails on a table that is not in the list. The lint refuses raw SQL that writes, and a write whose table it cannot name. `unnamedTableWrites` lists the modules that need one, such as Restore, so check their writes by hand.

Before you rewrite the inside of a module, list what must stay: the names that other code and the tests import, the routes, the kinds of job, the tables with the modules that read them, the database triggers on them, and the names of stored files. The file that defines the columns of a table, with their checks, is the stored format, so a change to it needs a migration that converts the stored rows. Keep the names that only tests import too. In `x`, `ai`, `backup` and several others, those tests are the ones that notice a wrong limit, wait or order, and a test rewritten together with the code no longer proves that the result is the same. [Speed](speed.md) says what must not get slower, and [Rules of the modules that share a batch](module-rules.md) which order and which checks the callers rely on.

`item` owns the content of an Item: its text, thread, media, Highlights, note, search text and the page a Paste captured. `x` decides which parts of an X post leave, and `content-withdraw.ts` in `item` holds the writes that remove them. `source` holds no state: it is the contract between `item` and the readers of Reddit, X, GitHub and web pages, and says what a reader may find.

`backup` holds Export, the Daily copy and Restore, with what one writes and the other reads: the zip, the format, and the list of tables with their rules. `item-note` plans the Markdown file of an Item for Export.

## The tree under web/src

Each screen has its own folder, and imports go one way, from right to left:

```text
base < data < store < kit < look, paste < frame, grok-bot < the screens < app < main.tsx
```

- `base`: calls to the server, addresses, shared texts, and hooks that know no Item.
- `data`: the session, what the browser keeps for one library, and the calls and Item labels that several screens share.
- `store`: the Library store: the lists, which Items were opened, the deletions, and the calls that fill them.
- `kit`: controls that more than one screen shows.
- `look` and `paste`: the Look panel, and the paste box with its queue and the batches of many links.
- `frame`: the page frame, the masthead, and the parts of a list that several screens share.
- `grok-bot`: the Grok Bot form, its calls and its texts, which Settings and Bot setup share.
- `app`: the root, the routes to the screens, and the screen that joins the Library list and the reader.

No folder imports from a later one, and two folders of one level do not import each other. `web/src/app/lazy-pages.tsx` loads the screens, so no folder before `app` names a screen's module. A stylesheet sits with the screen it draws, and `app.css` keeps their order.

## Where a module goes

Take the first that fits.

1. `contract`: `web/` or the Extension imports it, or a `contract`, `schema` or `kernel` module needs it and it imports only `zod` and `contract`.
2. `schema`: it declares a table, or the names that a table stores.
3. The core module that owns the state it reads or writes.
4. `kernel`: a port, a guard, or a helper that two or more modules share and none owns, and that writes no table. A read that several modules share may sit here, such as `item-title.ts`.
5. The feature that owns its term in the [glossary](../../GLOSSARY.md).
6. `compose`: it joins several features and none owns it.

When two features need each other, move the shared declaration to the lowest module that owns it, or to `kernel` or `contract`.

A route module goes in its feature's `http/`, or in `src/http/` when the gate, several features, a target, a tool or a test imports it.

A basename is unique within the core side and within the http side. A table module never imports the schema module, because that would be an import cycle.
