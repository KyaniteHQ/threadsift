# Repository layout

## The tree under src

Imports go one way, from right to left:

```text
contract < kernel < core halves of the features < compose < src/http < http halves of the features < route list and app
```

`tools/core-layout.json` holds the order of the features and, in `tableOwners`, the modules that may write each table. Another module calls a function of the owner. `check:core-layout` fails on a table without an owner.

`doors` in the same file names the front doors of each feature: the modules of its core half that other features, `compose`, `src/http` and the targets may import. Every other module of the feature is inner: within `src`, only the feature and its own http half import it. When another feature needs something, add it to the door that owns the subject. A new door widens the interface of the feature, so add one only for a new part of it. `check:core-layout` fails on a door that nobody uses.

A feature that others share as a tool has its own folder: `archive` holds what Export writes and Restore reads: the zip, the format, and the list of tables with their rules, and `item-note` plans the Markdown file of an Item for Export and the Vault mirror.

## Where a module goes

Take the first that fits.

1. `contract`: `web/` or the Extension imports it, or a `contract` or `kernel` module needs it and it imports only `zod` and `contract`.
2. `kernel`: a table, a port, a guard, a part of the job queue, or a helper that two or more features share and none owns.
3. The feature that owns its term in the [glossary](../../GLOSSARY.md).
4. `compose`: it joins several features and none owns it.

When two features need each other, move the shared declaration to `kernel` or `contract`.

A route module goes in its feature's `http/`, or in `src/http/` when the gate, MCP, several features, a target, a tool or a test imports it.

A basename is unique within the core side and within the http side. A table module never imports the schema module, or the tables form an import cycle. No lint checks this.
