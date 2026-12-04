# Length-query oracle

The oracle checks `searchByLengthStartingAt` and `findOneByLengthStartingAt`
on both `IntervalTree` and `ArrayIntervalCollection`. A flat scan clips the
start, measures the remaining length, and orders the results by returned
bounds. The first-match check applies the predicate to the stored record and
accepts any eligible payload at the earliest tied bounds. The other two laws
cover normal returns on valid queries and rejection of nonpositive minimums.
[Oracle file](../../src/length-queries.oracle.test.ts) ·
[Public contract](../../README.md#api-reference)

## Evidence

The setup was verified on Node 20.20.2 with `@tanstack/oracles` and
`@tanstack/eslint-plugin-oracles` 0.0.1.

Run the oracle and gap check with `pnpm test:oracles`. It uses seed
`20261203` and prints the baseline test result and report path. An exit code
of zero means the check ran to completion. Read the baseline line separately.
Run the project lint after the gap check removes its temporary work directory.

The initial oracle failed 18 of 120 checks on the production sources from
`8caad30`. The same 120 checks passed after the fix. Additional exact-fit
histories raised the passing count to 165 and reduced the gap count from
24 to 20. The original grid of 21,968 boundary-focused queries reproduced
none of the three failures after the fix.

| Stored intervals and query | Before the fix | After the fix |
| --- | --- | --- |
| `[-1e16, 1)`, minimum `1` from `0` | Both collections missed the interval | Both return `[0, 1)` |
| `[-1e16, 3)`, minimum `4` from `0` | Both full searches returned length `3` | Both full searches return an empty array |
| `[-0.2, 0.1)`, `[1, 2)`, `[3, 4)`, minimum `0.1 - (-0.2)` from `-0.2` | First-match returned `[1, 2)` | First-match returns `[-0.2, 0.1)` |

Reintroducing either original expression as a separate authored mutation
failed the intended law. The full-search law rejected
`this.end - this.start - Math.max(0, startingAt - this.start)` in
`Interval.availableLength`. The first-match law rejected
`this.maxEnd < startingAt + minLength` as the tree's pruning condition.
[Remaining-length calculation](../../src/Interval.ts) ·
[Tree pruning](../../src/TreeCore.ts)

The full report evaluated 131 changes in owned code, including those two
authored mutations. It recorded 111 law rejections and 20 gaps, including
two crashes during fixture setup. Another 974 changes were in unowned
functions in the same source files.

## Remaining gaps

The IDs below refer to the gap check for this revision. Run a single case
with `pnpm test:oracles --only TreeCore.ts:M280`, substituting its ID from
the current report.

| Count | Changes | Observed boundary and next step |
| ---: | --- | --- |
| 7 | `TreeCore.ts:M280`, `M281`, `M287`, `M324`, `M325`, `M339` and `order.ts:M6` | Removing pruning or allocating a replacement for an unclipped interval increases work. Returned bounds and payloads still satisfy the laws. A work budget or a return-identity guarantee would require its own approved law. |
| 4 | `TreeCore.ts:M326`, `M333`, `M340`, `M351` | These comparisons differ when an interval or subtree ends at the requested start. The remaining span at that boundary is zero, so every positive minimum still yields the same result. A traversal-cost law could judge this difference. |
| 2 | `TreeCore.ts:M306`, `M320` | A tie can select another eligible payload at identical returned bounds. In a built-bundle probe, changing either comparison returned different data at `[0, 4)`. Canonical ordering explicitly permits both results. |
| 7 | `Interval.ts:M1`–`M4` and `assert.ts:M4`–`M6` | The static call graph follows clipping into the public constructor. Five changes concern invalid bounds or runtime types. Two changes throw while creating valid fixtures before the query runs. An interval-construction oracle would judge those inputs and errors at the constructor boundary. |

Valid query histories cover finite starting points and positive finite
minimums, including tiny floating-point values, against up to 16 distinct
records with finite or infinite stored endpoints. Nonpositive minimums have
their own rejection histories. Predicate invocation order, non-finite query
arguments beyond nonpositive minimums, and query cost are limits of these
result laws.

## Review notes

- The oracle records the approved authority, independent model, legal grammar,
  both public drivers, result checkpoints, and four calibrations
  (ORC-001 through ORC-007).
- Histories exclude empty stored spans. Constructed cases cover clipping,
  exact fits and the next representable minimum, empty results, infinite
  endpoints, tied results, filters on stored bounds, and invalid minimums
  (ORC-009, ORC-013, ORC-015, ORC-016).
- The driver observes call errors as data. The before and after runs, individual
  mutation replays, and gap list record which differences the laws reject
  (ORC-010 and ORC-012).
- The model is a pure query on records, so the stateful-model and provider
  handoff checks have no premise here (ORC-008 and ORC-014). The independent
  flat scan directly addresses the shared arithmetic fault (ORC-011).
