# Repository layout

This page holds the placement rules and their reasons. `git ls-files` lists what exists.

## Top-level folders

The deploy button builds from the repository root, because a monorepo subdirectory "becomes the new repo root" and must hold its own dependencies ([Deploy buttons](https://developers.cloudflare.com/workers/platform/deploy-buttons/)). So the root is the Worker project. The Node version file at the root says 26, so Workers Builds does not use its default, 24.

The docs call the two halves of a feature the core half and the http half.

## The tree under `src`

Imports go up this list and never down:

```text
contract < kernel < core halves of the features (in `order`) < compose < src/http < http halves of the features < the route list and the app
lowest                                                                                                           highest
```

No file of `src/core/` or of a core half imports `hono` or `@hono/*`, so a route's Hono types stay in an http half.

A basename is unique within the core side (`src/core/` and the core halves) and within the http side (`src/http/` and the http halves), so the docs name a module by its bare name. Two basenames, `bearer` and `access-contract`, exist on both sides, so the docs give their folder.

## Where a module goes

Take the first answer that fits.

1. `contract`, when `web/` or the Extension imports the module, or a `kernel` module does and the module imports only `zod` and other `contract` modules.
2. `kernel`, when the module is a table or the schema, a port or a helper of a port, a guard, a part of the job queue, a reader or writer of a stored record that two or more features import, or a helper that two or more features import and no feature owns. A module that a `kernel` module imports also sits here, because `kernel` imports only `contract` and `kernel`.
3. The feature that owns the module's term in the [glossary](../../GLOSSARY.md), when one feature does. The stale-Vault-notes declaration is in `kernel`, because writers in many features declare their stale notes in it, and the features before `vault` in `order` could not import it from `vault`.
4. `compose`, when the module joins several features and no feature owns it.

Four `contract` modules are read by neither `web/`, the Extension nor `kernel`, and sit there for another reason:

- The Item list cursor, which `item`, `wiki` and `src/http` read. It could sit in `item` at the cost of one entry, and it stays in `contract` so the interface of `item` does not widen.
- The shown status, which `src/http` and two other `contract` modules read. A `contract` module imports no module outside `contract`, so it must sit there.
- The X intake contract, which `ai`, `bot`, `x` and tests read.
- The Zod reasons helper, which `ai`, `x`, `src/http` and another `contract` module read.

`ai` comes before `x` in `order`, so the last two cannot sit in `x`. The text projection module sits in `contract` because the web bundle holds it, so it needs no exception.

When two features need each other, one gives a declaration to `kernel` or `contract`, or they become one feature.

A table module imports the table modules it references and the constants modules that hold its enums. It never imports the schema module that re-exports every table, so the table modules form no import cycle. No lint rule checks this.

## Where a route module goes

A route module goes in `src/features/<feature>/http/` when it serves the terms of one feature and imports only route modules of that feature. The owner is the feature whose term the route path names.

A route module goes in `src/http/` in these cases, because only an http half's own modules, the route list and the app import an http half:

- The gate, the MCP endpoint or the routes of two features read it.
- It serves several features.
- A target, a tool, a smoke check or a test imports it.

## Entries

The entries of a feature are its interface: the modules of its core half that code outside the feature may import. When a caller moves off an entry and the module's name leaves the list, the feature gets deeper (depth is the behaviour a caller reaches for each unit of interface it learns). The diff of the layout file shows each widening and each narrowing of an interface.

Before you add an entry, check whether an existing entry can serve the caller.
