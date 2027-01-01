# Upstream

Source: https://github.com/cursor/plugins, folder `pstack/skills/typescript-best-practices/`

Commit: `bb68f2365eceafa0cb2d253112f675acf5f144cc`

`LICENSE` (MIT) is `pstack/LICENSE` at that commit.

Local changes:

- `SKILL.md` drops `disable-model-invocation`, so Claude loads the skill on its own for `.ts` files.
- The pointers to pstack's type-system and boundary principle skills point at the matching sections of the vendored `ub-mode` skill.
- The rows and the "Do" examples follow this repository's lint (`oxlint.config.ts`) and its rule that outside data is parsed where it enters:
  - every `as` except `as const` is refused, so `as` leaves the narrowing hierarchy;
  - outside data is parsed with a schema, so `typeof` leaves the narrowing hierarchy and the `unknown` example parses with a schema instead;
  - no function takes an `unknown` parameter, so the schema examples parse inline where the data enters;
  - arrays, tuples and parameter types gain `readonly`, arrays are written `Array<T>` and `ReadonlyArray<T>`, and a Readonly parameters row is added;
  - a picked array element gets a fallback, and the default arm of a statement switch is `satisfies never`;
  - comments after code move into the prose below each example, and a placeholder body becomes a call, because this repository writes no prose comments;
  - `Shape` becomes `Figure`, `_exhaustive` becomes `exhaustive`, and `z.string().uuid()` becomes `z.uuid()`, because lint refuses a leading underscore and a deprecated call.
- The time-range example no longer claims a negative duration cannot be written; it says the boundary schema refuses one.
- The Structured telemetry row is removed, because no logger is chosen yet and no lint rule bans `console`.
- The Real tests row follows [Testing](../../../docs/testing.md) for production dependencies and test observers.

Update by diffing the upstream folder between the commit above and a newer one, applying what fits on top of the local changes, and moving the commit forward.
