# Repository layout

## The tree under src

Imports go one way, from right to left:

```text
contract < schema < kernel < core modules < core halves of the features < compose < src/http < http halves of the features < route list and app
```

`schema` holds the tables. The core modules each own state that many features use: `library-hold` closes the Library while a Restore writes and holds the identity of the database, `stored-files` owns the files of Items, `ai-tasks` holds the states of AI tasks and the writes that fail, expire, delete and clear them for any module (`ai` starts, answers and completes them), `x-verifications` the check of a thread that the Grok Bot read, `jobs` owns the job queue, `export-runs` the state of an Export run, `digest-state` the state of a Digest that Items carry and the links from an Item to its Tags, `vault-queue` the Vault notes to write again, and `log` the log entries.

`tools/core-layout.json` holds the order of the core modules and the features and, in `tableOwners`, the modules that may write each table. Another module calls a function of the owner. `check:core-layout` fails on a table without an owner. `tableReaders` lists the other modules that name a table in their own SQL, and the lint refuses one that is not listed. Call a read of the owner first; add a reader only when one statement must join the table, and remove it when its last import goes. `triggerWrites` lists the tables that database triggers write and the tables whose changes start them; a test compares the list with a migrated database. The lint also refuses raw SQL that writes, and a write whose table it cannot name. `unnamedTableWrites` lists the modules that need one, such as Restore, so check their writes by hand.

`doors` in the same file names the front doors of each core module and feature: the files that others, `compose`, `src/http` and the targets may import. Every other file is inner: within `src`, only its own core module, or the feature with its http half, imports it. When another module needs something, add it to the door that owns the subject. A new door widens the interface, so add one only for a new part of it. `check:core-layout` fails on a door that nobody uses.

Before you rewrite the inside of a module, run `pnpm run surface <module>`. It lists what must stay: the names that other code and the tests import, the routes, the kinds of job, the tables with the modules that read them and the file that defines their columns, the database triggers on them, and the names of stored files. The columns in that file, with their checks, are the stored format, so a change to them needs a migration that converts the stored rows. Keep the names that only tests import too. In `x`, `ai`, `reddit`, `backup` and several others, those tests are the ones that notice a wrong limit, wait or order, and a test rewritten together with the code no longer proves that the result is the same. [Speed](speed.md) says what must not get slower, and [Rules of the modules that share a batch](module-rules.md) which order and which checks the callers rely on.

`item` owns the content of an Item: its text, thread, media, Highlights, note, search text and the page a Paste captured. `x` decides which parts of an X post leave, and `content-withdraw.ts` in `item` holds the writes that remove them. `source` holds no state: it is the contract between `item` and the readers of Reddit, X, GitHub and web pages, and says what a reader may find.

`backup` holds Export and Restore, with what one writes and the other reads: the zip, the format, and the list of tables with their rules. `item-note` plans the Markdown file of an Item for Export and the Vault mirror.

## The tree under web/src

Each screen has its own folder, and imports go one way, from right to left:

```text
base < data < store < kit < look, paste < frame, grok-bot < the screens < app < main.tsx
```

- `base`: calls to the server, addresses, shared texts, and hooks that know no Item.
- `data`: the session, what the browser keeps for one library, and the calls and Item labels that several screens share.
- `store`: the Library store: the lists, the shelf, read marks and deletions, and the calls that fill them. `doors` in `tools/web-layout.json` names the files that a later folder may import.
- `kit`: controls that more than one screen shows.
- `look` and `paste`: the Look panel, and the paste box with its queue.
- `frame`: the page frame, the masthead, and the parts of a list that several screens share.
- `grok-bot`: the Grok Bot form, its calls and its texts, which Settings and Bot setup share.
- `app`: the root, the routes to the screens, and the screen that joins the Library list and the reader.

`tools/web-layout.json` holds the order. `layer-imports` refuses an import from a later folder, an import between two folders of one level, and a module outside the listed folders. `web/src/app/lazy-pages.tsx` loads the screens, so no folder before `app` names a screen's module. A stylesheet sits with the screen it draws, and `app.css` keeps their order.

## Where a module goes

Take the first that fits.

1. `contract`: `web/` or the Extension imports it, or a `contract`, `schema` or `kernel` module needs it and it imports only `zod` and `contract`.
2. `schema`: it declares a table, or the names that a table stores.
3. The core module that owns the state it reads or writes.
4. `kernel`: a port, a guard, or a helper that two or more modules share and none owns, and that writes no table. A read that several modules share may sit here, such as `item-title.ts`.
5. The feature that owns its term in the [glossary](../../GLOSSARY.md).
6. `compose`: it joins several features and none owns it.

When two features need each other, move the shared declaration to the lowest module that owns it, or to `kernel` or `contract`.

A route module goes in its feature's `http/`, or in `src/http/` when the gate, MCP, several features, a target, a tool or a test imports it.

A basename is unique within the core side and within the http side. `check:core-layout` refuses an import cycle, also one of types only. So a table module never imports the schema module.
