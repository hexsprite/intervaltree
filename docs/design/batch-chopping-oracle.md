# Batch-chopping oracle

The oracle checks [batch chopping](../../README.md#batch-chopping).
A cut removes the covered part of an interval with NaN data and preserves the
data on its surviving fragments. Adding empty cuts to the same batch preserves
the result's equality and hash, including when two fragments have identical
bounds. A rejected batch leaves the tree intact.
[Oracle file](../../src/batch-chopping.oracle.test.ts)

## Evidence

Eight of the 37 fragment and padding checks failed against the unchanged
production code at `e4e625a`. The rollback oracle also found three failures
before the batch gained numeric type validation. After the fixes, all 45 batch
checks and 165 length-query checks pass with seed `20261204`.

| Starting intervals and cuts | Before | After |
| --- | --- | --- |
| `[0, 10)` with NaN data, cut `[3, 7)` | The original and both fragments remain. `contains(5)` is true. | Only `[0, 3)` and `[7, 10)` remain, both with NaN data. `contains(5)` is false. |
| `[0, 10)` and `[7, 10)` with distinct data, cut `[3, 7)` with and without three empty cuts | The tied fragments appear in different orders. `equals()` returns false and the hashes differ. | Both calls return equal results with matching hashes. |
| `[0, 10)`, cut `[2, 4)` followed by a string bound and two empty cuts | With the new cutoff alone, the string can throw after partial edits. | The batch rejects before changing the tree. |

The gap check rejected the three defects when reintroduced separately.
Removing the stored-instance comparison in `Node._remove` broke the fragment
law. Counting every range toward the cutoff in `IntervalTree.chopAll` broke
the padding law. Skipping the numeric type check broke the rollback law.
The original 3,375-case padding grid went from 100 hash and equality differences
to zero against the built package.

Run both oracles with `pnpm test:oracles`. Check the baseline result as well
as the gap report, since a completed run can report failing tests.

## Model and limits

Cut endpoints divide the source interval into cells. Joining adjacent
uncovered cells predicts the fragments and whether a chosen point remains
searchable. Constructed cases exercise one to three cuts, the sweep with and
without merged inputs, infinite endpoints, full removal, and all-empty cuts.
The rejection histories put an inverted range, NaN, or a string bound after
a valid first cut. The starting tree is the expected state after each throw.

The padding model compares the two public calls with the same starting
records and the same nonempty cuts. It exercises padding across the cutoff,
padding an existing sweep, and an empty batch. Distinct numeric payloads
let it check ties without defining equality between separately created NaN
records.

## Remaining gaps on changed lines

The changed-lines run judged 24 mutations, including the three authored
regressions. The oracle rejected 15 and reported nine gaps.

| Count | Behavior that remains unjudged |
| ---: | --- |
| 2 | Dropping the early return can do extra work on all-empty batches while yielding the same records. The result laws set no work budget. |
| 3 | Always choosing one batch path or moving the cutoff can change the tie order for both padded and unpadded calls. The padding law compares the two results for the same nonempty batch. |
| 4 | Changes to value matching in `Node._remove` survive the batch oracle when chopping hands it stored instances. The existing `TreeCore` removal spec checks a newly constructed interval with the same start, end, and data, plus mismatches of each field. |

The `--ordinary` gap run confirmed the existing removal test rejects all
four value-matching changes. It still reports them as oracle gaps.
[TreeCore removal spec](../../src/TreeCore.spec.ts)

The broader seven-file run included the sweep and the query oracle. It
recorded 354 law rejections, 481 gaps including 17 crashes, and 315 unowned
changes. The table above covers the nine gaps on lines changed by this fix.
