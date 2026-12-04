/**
 * This oracle owns `IntervalTree.chopAll`. It checks the
 * remaining records and a point query after chopping an interval that
 * carries NaN, equality and hashes after adding empty cuts, and the tree
 * contents after a batch rejects.
 *
 * ```ts
 * const tree = IntervalTree.fromTuples([[0, 10, Number.NaN]])
 * tree.chopAll([[3, 7]]) // → [0, 3) and [7, 10), both with NaN data
 * tree.contains(5) // → false
 *
 * const short = IntervalTree.fromTuples([[0, 10, 'spanning'], [7, 10, 'existing']])
 * const padded = short.clone()
 * short.chopAll([[3, 7]])
 * padded.chopAll([[3, 7], [15, 15], [15, 15], [15, 15]])
 * short.equals(padded) // → true
 * short.hash() === padded.hash() // → true
 *
 * IntervalTree.fromTuples([[0, 10]]).chopAll([[2, 4], [8, 2]]) // → throws before making either cut
 * ```
 *
 * A cut can turn a spanning record into a neighbor with identical bounds.
 * The empty cuts still owe the same observable result. README.md specifies
 * half-open subtraction and says an empty cut removes nothing.
 *
 * For every valid batch on a single record with NaN data, chopping leaves
 * the uncovered parts of the record and preserves their payload. The
 * reference divides the record at the cut endpoints, then joins adjacent
 * uncovered cells. The driver records the fragments, size, and a point query.
 *
 * For every valid batch in the padding histories, an identical starting
 * tree receives the same nonempty cuts with extra empty cuts. Both calls
 * complete and the result trees agree under equals() and hash(). The model
 * predicts this relation without prescribing the order of tied fragments.
 *
 * A batch with an invalid bound must throw before any cut takes effect.
 * The rejection cases put a valid cut first, followed by an inverted
 * range or a nonnumeric bound. The model expects the starting record
 * and the driver observes it after the call throws.
 *
 * The fragment histories use one source record, so deduplication of
 * different NaN records is outside the model. The padding histories use
 * distinct numeric payloads so equality is reflexive for each record.
 * Both laws treat signed zeros as the same coordinate.
 */
import type { GeneratedHistories, Observation } from '@tanstack/oracles'
import { differs, oracleProperty, pass } from '@tanstack/oracles'
import fc from 'fast-check'
import { IntervalTree } from './IntervalTree'

type Range = [number, number]

interface FragmentHistory {
  interval: Range
  cuts: Range[]
  point: number
  merged: boolean
}

interface PaddingHistory {
  intervals: Range[]
  cuts: Range[]
  emptyAt: number[]
}

const seed = 20261204
const point = fc.oneof(
  { weight: 6, arbitrary: fc.integer({ min: -20, max: 20 }) },
  { weight: 2, arbitrary: fc.double({ min: -1e12, max: 1e12, noNaN: true, noDefaultInfinity: true }) },
  { weight: 1, arbitrary: fc.constantFrom(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, -0) },
)
const interval: fc.Arbitrary<Range> = fc.tuple(point, point).filter(([start, end]) => start < end)
const cut: fc.Arbitrary<Range> = fc.tuple(point, point).filter(([start, end]) => start <= end)

function coordinate(value: number) {
  return value === 0 ? 0 : value
}

// Each cell has a constant coverage status. A change in that status
// identifies the endpoint of a surviving fragment.
function fragments([start, end]: Range, cuts: Range[]): Range[] {
  const interior = cuts.flat().filter(bound => start < bound && bound < end)
  const edges = [...new Set([start, ...interior, end])].sort((a, b) => a - b)
  const keep = edges.slice(0, -1).map(left => !cuts.some(([from, to]) => from <= left && left < to))
  const starts = edges.filter((_, index) => keep[index] && !keep[index - 1])
  const ends = edges.filter((_, index) => keep[index - 1] && !keep[index])
  return starts.map((left, index) => [left, ends[index]])
}

function fragmentModel(history: FragmentHistory) {
  const records = fragments(history.interval, history.cuts)
  return {
    records: records.map(([start, end]) => [coordinate(start), coordinate(end), Number.NaN]),
    size: records.length,
    contains: records.some(([start, end]) => start <= history.point && history.point < end),
  }
}

const fragmentHistories: GeneratedHistories<FragmentHistory> = {
  arbitrary: fc.record({ interval, cuts: fc.array(cut, { maxLength: 8 }), point, merged: fc.boolean() }),
  fixedSeeds: [seed],
  runs: 100,
  states: ['individual cuts', 'sweep', 'merged sweep', 'infinite bounds', 'whole interval removed', 'no-op'],
  constructed: [
    {
      name: 'a cut through a NaN record',
      enters: ['individual cuts'],
      build: () => ({ interval: [0, 10], cuts: [[3, 7]], point: 5, merged: false }),
    },
    {
      name: 'four cuts through a NaN record',
      enters: ['sweep'],
      build: () => ({ interval: [0, 10], cuts: [[1, 2], [3, 4], [5, 6], [7, 8]], point: 5.5, merged: false }),
    },
    {
      name: 'four cuts through an unbounded merged record',
      enters: ['sweep', 'merged sweep', 'infinite bounds'],
      build: () => ({
        interval: [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY],
        cuts: [[Number.NEGATIVE_INFINITY, -8], [-4, -3], [2, 3], [5, 6]],
        point: Number.NEGATIVE_INFINITY,
        merged: true,
      }),
    },
    {
      name: 'a cut removes the entire record',
      enters: ['individual cuts', 'whole interval removed'],
      build: () => ({ interval: [0, 10], cuts: [[-1, 10]], point: 0, merged: false }),
    },
    {
      name: 'only empty cuts leave a NaN record intact',
      enters: ['no-op'],
      build: () => ({ interval: [0, 10], cuts: [[0, 0], [3, 3], [7, 7], [10, 10]], point: 5, merged: false }),
    },
  ],
}

function fragmentReach(history: FragmentHistory) {
  const count = history.cuts.filter(([start, end]) => start < end).length
  const states = [count >= 4 ? 'sweep' : count > 0 ? 'individual cuts' : 'no-op']
  if (history.merged && count >= 4)
    states.push('merged sweep')
  if (!history.interval.every(Number.isFinite))
    states.push('infinite bounds')
  if (fragments(history.interval, history.cuts).length === 0)
    states.push('whole interval removed')
  return states
}

function replaceObservation(trace: readonly Observation[], checkpoint: string, value: unknown) {
  return trace.map(item => item.checkpoint === checkpoint ? { checkpoint, value } : item)
}

const fragmentLaw = 'chopping preserves the surviving fragments with NaN data'

oracleProperty({
  id: 'batch chopping a record with NaN data',
  law: {
    statement: 'For every valid batch on a single interval with NaN data, the result contains exactly the surviving fragments with their original data.',
    authority: 'README.md, Chopping and Batch Chopping. A cut removes the specified section from each interval.',
    limits: 'One source record with NaN data. The histories have at most eight cuts with numeric bounds in order. Signed zeros denote the same coordinate.',
  },
  owns: ['src/IntervalTree.ts#IntervalTree.chopAll'],
  histories: fragmentHistories,
  reached: fragmentReach,
  model: fragmentModel,
  driver(history, observe) {
    const [start, end] = history.interval
    const tree = IntervalTree.fromTuples([[start, end, Number.NaN]])
    if (history.merged)
      tree.mergeOverlaps()
    try {
      tree.chopAll(structuredClone(history.cuts))
      observe('after chop', {
        records: tree.toArray().map(iv => [coordinate(iv.start), coordinate(iv.end), iv.data]),
        size: tree.size,
        contains: tree.contains(history.point),
      })
    }
    catch (error) {
      observe('after chop', error)
    }
  },
  check: (_history, trace, expected) => differs('after chop', fragmentLaw, trace[0]?.value, expected) ?? pass,
  calibrations: [{
    name: 'leaves a removed point searchable',
    law: fragmentLaw,
    history: { constructed: 'four cuts through a NaN record' },
    corrupt: (trace, history) => replaceObservation(trace, 'after chop', { ...fragmentModel(history), contains: true }),
  }],
})

const paddingHistories: GeneratedHistories<PaddingHistory> = {
  arbitrary: fc.record({
    intervals: fc.array(interval, { maxLength: 6 }),
    cuts: fc.array(interval, { maxLength: 8 }),
    emptyAt: fc.array(point, { minLength: 1, maxLength: 5 }),
  }),
  fixedSeeds: [seed],
  runs: 100,
  states: ['padded past three ranges', 'four nonempty cuts', 'only empty cuts', 'tied fragments'],
  constructed: [
    {
      name: 'padding preserves the order of a new tied fragment',
      enters: ['padded past three ranges', 'tied fragments'],
      build: () => ({ intervals: [[0, 10], [7, 10]], cuts: [[3, 7]], emptyAt: [15, 4, 10] }),
    },
    {
      name: 'padding a sweep that produces tied fragments',
      enters: ['four nonempty cuts', 'tied fragments'],
      build: () => ({
        intervals: [[0, 15], [12, 15]],
        cuts: [[2, 3], [5, 6], [8, 9], [11, 12]],
        emptyAt: [11, 8],
      }),
    },
    {
      name: 'padding an empty batch on an existing tie',
      enters: ['only empty cuts', 'tied fragments'],
      build: () => ({ intervals: [[0, 10], [0, 10]], cuts: [], emptyAt: [1, 2, 3, 4] }),
    },
  ],
}

function paddingReach(history: PaddingHistory) {
  const states: string[] = []
  if (history.cuts.length === 0)
    states.push('only empty cuts')
  else if (history.cuts.length >= 4)
    states.push('four nonempty cuts')
  else if (history.cuts.length + history.emptyAt.length >= 4)
    states.push('padded past three ranges')

  const survivors = history.intervals.flatMap(iv => fragments(iv, history.cuts))
  if (new Set(survivors.map(bounds => bounds.join(','))).size < survivors.length)
    states.push('tied fragments')
  return states
}

const paddingLaw = 'empty cuts preserve equality and hash'

oracleProperty({
  id: 'batch chopping with extra empty cuts',
  law: {
    statement: 'For every valid batch, inserting empty ranges into the same batch on an identical starting tree preserves the result under equals() and hash().',
    authority: 'README.md, Batch Chopping. Empty ranges are no-ops. Equality, Serialization, and Hashing describes hashes as fingerprints for change detection.',
    limits: 'Bounded histories with distinct numeric payloads and equal starting trees. The relation does not prescribe tie order across other histories.',
  },
  owns: ['src/IntervalTree.ts#IntervalTree.chopAll'],
  histories: paddingHistories,
  reached: paddingReach,
  model: () => true,
  driver(history, observe) {
    const tree = IntervalTree.fromTuples(history.intervals.map(([start, end], data) => [start, end, data]))
    const padded = tree.clone()
    const emptyCuts = history.emptyAt.map((bound): Range => [bound, bound])
    const paddedCuts = [emptyCuts[0], ...structuredClone(history.cuts), ...emptyCuts.slice(1)]
    try {
      tree.chopAll(structuredClone(history.cuts))
      padded.chopAll(paddedCuts)
      observe('equality after chopping', tree.equals(padded))
      observe('original hash', tree.hash())
      observe('padded hash', padded.hash())
    }
    catch (error) {
      observe('batch error', error)
    }
  },
  check(_history, trace, expected) {
    const equal = trace.find(item => item.checkpoint === 'equality after chopping')?.value
    const original = trace.find(item => item.checkpoint === 'original hash')?.value
    const padded = trace.find(item => item.checkpoint === 'padded hash')?.value
    const error = trace.find(item => item.checkpoint === 'batch error')?.value
    return differs('batch completion', paddingLaw, error, undefined)
      ?? differs('hash after chopping', paddingLaw, typeof original === 'string' && original === padded, expected)
      ?? differs('equality after chopping', paddingLaw, equal, expected)
      ?? pass
  },
  calibrations: [
    {
      name: 'changes the hash after adding empty cuts',
      law: paddingLaw,
      history: { constructed: 'padding a sweep that produces tied fragments' },
      corrupt: trace => replaceObservation(trace, 'padded hash', 'different hash'),
    },
    {
      name: 'reports unequal results after adding empty cuts',
      law: paddingLaw,
      history: { constructed: 'padding a sweep that produces tied fragments' },
      corrupt: trace => replaceObservation(trace, 'equality after chopping', false),
    },
  ],
})

const rejectedBatches: [number | string, number | string][][] = [
  [[2, 4], [8, 2]],
  [[2, 4], [Number.NaN, 6]],
  [[2, 4], ['5', 6]],
  [[2, 4], [5, '6']],
  [[2, 4], ['5', 6], [15, 15], [16, 16]],
  [[2, 4], [5, '6'], [10, 11], [12, 13]],
]

const rollbackLaw = 'a rejected batch leaves the starting records intact'

oracleProperty({
  id: 'batch chopping rejects before changing the tree',
  law: {
    statement: 'For every batch containing an invalid range, the call throws before applying any cut.',
    authority: 'README.md, Batch Chopping. The batch checks every range before applying changes. The public signature requires numeric bounds.',
    limits: 'These histories include inverted bounds, NaN bounds, and strings passed by an untyped caller. They observe records and rejection after a valid first cut.',
  },
  owns: ['src/IntervalTree.ts#IntervalTree.chopAll'],
  histories: { enumerated: rejectedBatches },
  model: () => ({ throws: true, records: [[0, 10]] }),
  driver(cuts, observe) {
    const tree = IntervalTree.fromTuples([[0, 10]])
    let throws = false
    try {
      // JavaScript callers can pass values outside the declared tuple type.
      tree.chopAll(structuredClone(cuts) as Range[])
    }
    catch {
      throws = true
    }
    observe('after invalid batch', { throws, records: tree.toTuples() })
  },
  check: (_history, trace, expected) => differs('after invalid batch', rollbackLaw, trace[0]?.value, expected) ?? pass,
  calibrations: [{
    name: 'applies the valid first cut before throwing',
    law: rollbackLaw,
    history: { enumerated: 0 },
    corrupt: trace => replaceObservation(trace, 'after invalid batch', { throws: true, records: [[0, 2], [4, 10]] }),
  }],
})
