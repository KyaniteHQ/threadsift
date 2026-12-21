# State machines

## Before accepting work

The repository is under a development freeze. Only work that establishes, tests, reviews or restores lifecycle compliance may proceed. Defer unrelated changes, including dependency updates. No baseline or exemptions. Remediation can land in independently verified steps that leave the affected transitions safe.

The remediation coordinator maintains the lifecycle inventory in the audit evidence directory outside the checkout. Start with the audit's machine register and file ledger. If unavailable, rebuild them from the tracked tree before claiming coverage. Record each lifecycle's owner, enforcement, proof and open findings. Keep the current inventory available to reviewers across sessions.

Lift the freeze in a dedicated PR. Reconcile all tracked paths with the lifecycle inventory, including scripts, infrastructure, tests and prototypes. Require independent confirmation that every lifecycle has an owner and evidence, every finding has a verified disposition and no invariant remains unproved. Record the reviewed revision, coverage and verdict in the PR and remove the freeze here and in [the entry instructions](../../AGENTS.md). Until that PR merges, the freeze stands.

## Before editing

A lifecycle exists when past events change what can happen next. A draft that survives a request qualifies. A value computed from the current input alone does not.

Run all six stages of `find-implicit-state-machines` for every lifecycle change. Use the following requirements to check the result. Keep the analysis in scratch. Give reviewers access to it and summarize the affected owners, invariants, applicable design approval and evidence in the PR. A two-state control can take two rows. Include healthy paths.

1. State the invariants and their sources. Search for every caller and writer, including helpers, triggers, callbacks, timers, cleanup and recovery. Trace the whole machine and connected machines that share state, ownership or resources. Stop at an independently enforced contract only after showing why the change cannot invalidate it.
2. Record current and proposed transitions. For each event give the starting states, guard, effect, intermediate and resulting states, and writer location. Include clock events, excluded writers with reasons, forbidden combinations and the exit or recovery from each nonterminal state. Check what survives a restart and what older versions can have stored.
3. Try to break each invariant. At each wait or partial write, ask what another actor can replace, cancel or complete. Identify the last point where the owner can still refuse the effect. Map each invariant to permanent enforcement and a way to verify it.

Changes involving persistence, deletion, replacement, cleanup of shared resources, concurrency, leases, background work, recovery, cross-system coordination or irreversible effects require independent design approval **before implementation**. Give the reviewer the task and source first. Have them trace the boundary independently, compare their list of machines and writers with yours and challenge the proposed transitions. Resolve omissions and record approval in scratch. Reopen this step if the boundary or design changes.

## Implementation

Make each lifecycle explicit. A boolean suffices for two states. Use a union for exclusive variants and keep independent processes separate. Reject illegal combinations at the authoritative boundary when types cannot exclude them. Follow [State, writes and failures](changing-code.md#state-writes-and-failures).

Guard the effect itself. An earlier read can become stale before a write, a retry or a cleanup. For example, a deletion that checked a file name before Restore can remove a replacement at that name. Bind deletion to the original object generation or serialize replacement with deletion. Keep validated input immutable through use, or verify its identity at consumption.

Fix defects within the affected transition boundary. Split out prerequisites when useful. Block delivery on any loss, corruption or missing recovery in that boundary. Record unrelated findings separately under the repository issue rules.

## Before delivery

Apply [Testing](../testing.md#state-transitions). For every invariant show where the type, constraint, transition owner or other mechanism enforces it and why the evidence covers every relevant path. A passing suite alone cannot establish this. When external behavior is uncertain, handle every outcome the contract permits. Redesign or stop the affected change if proof is missing.

The independent reviewer in [Review](changing-code.md#review) must search the final code for omitted machines, writers and dependencies before comparing with the analysis, even for low-risk changes. Challenge the guards, exits and evidence on each affected target. Require the reviewer to identify gaps or record approval against the reviewed change. Recheck any changed transition or proof after fixes.

Run the normal gate. Automated checks cover only mechanically decidable rules. Review changes to ownership declarations against the actual writers. Review indirect writes, raw SQL, Restore, adapters and effects outside the database even when lint passes. Keep reusable guarantees in code, constraints and regression tests. Keep the inventory and review evidence with the task.
