/**
 * This oracle covers searchByLengthStartingAt and findOneByLengthStartingAt in
 * IntervalTree and ArrayIntervalCollection. It checks the returned bounds and
 * data, the first match from the original intervals, and argument handling.
 *
 * ```ts
 * const tree = IntervalTree.fromTuples([[-5, 5, 'wide'], [-2, 3, 'tight']])
 * tree.searchByLengthStartingAt(2, 0) // → [Interval(0, 3, 'tight'), Interval(0, 5, 'wide')]
 * tree.findOneByLengthStartingAt(2, 0, iv => iv.start === -5) // → Interval(0, 5, 'wide')
 * tree.findOneByLengthStartingAt(6, 0) // → undefined
 * tree.searchByLengthStartingAt(0, 0) // → throws "minLength must be > 0"
 * ```
 *
 * Clipping [-1e16, 3) at 0 leaves length 3. Subtracting the discarded prefix
 * from the already-rounded stored length can instead yield 4. A first-match
 * search can also skip a fitting interval if it rounds the required end up.
 *
 * For every valid query, the full search returns every fitting stored interval
 * with its start clipped and its data preserved, in order by returned start
 * then end. README.md, API Reference, leaves equal bounds unordered.
 * For every valid query, the first match has the earliest returned bounds
 * among fitting original intervals accepted by the filter, or is undefined.
 * README.md and IntervalCollection specify that the filter sees stored bounds.
 * For every valid query, both methods return normally, including when empty.
 * For every nonpositive minimum, both methods throw "minLength must be > 0",
 * as pinned by the argument validation tests.
 *
 * The model scans plain records and measures each returned span. It uses
 * payload identifiers to distinguish missing data, primitives and object
 * identities. The driver calls both public implementations and observes each
 * call's result or error. Constructed histories vary exact fit, clipping,
 * infinite stored bounds, ties, empty results and filters on original starts.
 *
 * Decision by Jordan Baker (GitHub hexsprite), 2026-12-03.
 * Valid queries use finite starting points and positive finite minimums.
 * Generated collections contain up to 16 distinct stored records. Coordinates
 * treat signed zeros alike. Predicate invocation order, non-finite query
 * arguments other than nonpositive minimums, and query cost are outside these
 * result laws.
 */
import type { GeneratedHistories, Observation, Verdict } from '@tanstack/oracles'
import { differs, oracleProperty, pass } from '@tanstack/oracles'
import fc from 'fast-check'
import { ArrayIntervalCollection, Interval, IntervalTree } from './index'

interface IntervalRecord {
  start: number
  end: number
  data: number
}

interface Filter {
  data: number
  startsBeforeQuery: boolean
}

interface Query {
  intervals: IntervalRecord[]
  incremental: boolean
  startingAt: number
  minLength: number
  filter: Filter | null
}

type Method = 'search' | 'findOne'
type QueryResult = { kind: 'returned', intervals: IntervalRecord[] } | { kind: 'threw', message: string }

const payloads = [undefined, null, 0, 'slot', { label: 'slot' }, { label: 'slot' }] as const
const decision = 'Decision by Jordan Baker (GitHub hexsprite), 2026-12-03'
const queryLimits = 'Finite starting point and positive finite minimum. Collections have up to 16 distinct records. Signed zeros denote the same coordinate.'
const fitLaw = 'full search returns the fitting clipped intervals'
const firstLaw = 'first match follows the returned bounds'
const returnLaw = 'valid queries return normally'
const minimumLaw = 'nonpositive minimums are rejected'
const minimumError = 'minLength must be > 0'
const bothMethods = ['search', 'findOne'] as const
const zero = (coordinate: number) => coordinate === 0 ? 0 : coordinate

function compareNumber(a: number, b: number): number {
  if (a === b)
    return 0
  return a < b ? -1 : 1
}

function compareBounds(a: IntervalRecord, b: IntervalRecord): number {
  return compareNumber(a.start, b.start) || compareNumber(a.end, b.end)
}

// The predicate is part of the query input. Its decision depends on the data
// and, when requested, whether the stored start precedes the query.
function matchesFilter(query: Query, interval: IntervalRecord): boolean {
  const filter = query.filter
  return filter === null
    || (interval.data === filter.data && (!filter.startsBeforeQuery || interval.start < query.startingAt))
}

// A flat scan measures the returned interval directly, using the length and
// order defined by the README. The tree and its helpers supply no expectations.
function fittingIntervals(query: Query, intervals = query.intervals): IntervalRecord[] {
  return intervals
    .map(interval => ({ ...interval, start: Math.max(interval.start, query.startingAt) }))
    .filter(interval => interval.end - interval.start >= query.minLength)
    .sort(compareBounds)
}

function allowedFirst(query: Query): IntervalRecord[] {
  const candidates = fittingIntervals(query, query.intervals.filter(interval => matchesFilter(query, interval)))
  const first = candidates[0]
  return first ? candidates.filter(interval => compareBounds(interval, first) === 0) : []
}

const record = (start: number, end: number, data = 0): IntervalRecord => ({ start, end, data })
const data = fc.integer({ min: 0, max: payloads.length - 1 })
const storedBound = fc.double({ noNaN: true })
// A stored collection has strictly increasing bounds within each record and
// deduplicates exact (start, end, data) repeats. Overlap and equal bounds with
// distinct payloads remain legal. An empty stored interval is rejected here.
const interval = fc.record({ start: storedBound, end: storedBound, data })
  .filter(({ start, end }) => start < end)
function queryArbitrary(minimum: fc.Arbitrary<number>): fc.Arbitrary<Query> {
  return fc.record({
    intervals: fc.uniqueArray(interval, {
      selector: ({ start, end, data }) => JSON.stringify([String(start), String(end), data]),
      maxLength: 16,
    }),
    incremental: fc.boolean(),
    startingAt: fc.double({ noNaN: true, noDefaultInfinity: true }),
    minLength: minimum,
    filter: fc.option(fc.record({ data, startsBeforeQuery: fc.boolean() })),
  })
}

const seed = 20261203
const validQuery = queryArbitrary(fc.double({ min: Number.MIN_VALUE, noNaN: true, noDefaultInfinity: true }))
const invalidQuery = queryArbitrary(fc.double({ max: 0, noNaN: true }))

// Exact fits and missed fits exercise the threshold. Infinite endpoints
// exercise the measurement, while ties and predicates exercise selection.
// The generated base still varies insertion style for each constructed case.
const validHistories: GeneratedHistories<Query> = {
  arbitrary: validQuery,
  runs: 100,
  fixedSeeds: [seed],
  states: ['empty collection', 'exact fit', 'no fit', 'infinite start', 'infinite end', 'clipped ties', 'filter on stored start'],
  constructed: [
    { name: 'empty collection', enters: ['empty collection'], build: base => ({ ...base, intervals: [] }) },
    {
      name: 'exact fit after clipping',
      enters: ['exact fit'],
      build: base => ({ ...base, intervals: [record(-1e16, 1)], startingAt: 0, minLength: 1, filter: null }),
    },
    {
      name: 'threshold above the clipped length',
      enters: ['no fit'],
      build: base => ({ ...base, intervals: [record(-1e16, 3)], startingAt: 0, minLength: 4, filter: null }),
    },
    {
      name: 'threshold one representable value above the length',
      enters: ['no fit'],
      build: base => ({ ...base, intervals: [record(-2, 1)], startingAt: 0, minLength: 1 + Number.EPSILON, filter: null }),
    },
    {
      name: 'first exact fit precedes a later match',
      enters: ['exact fit'],
      build: base => ({
        ...base,
        intervals: [record(-0.2, 0.1), record(1, 2), record(3, 4)],
        startingAt: -0.2,
        minLength: 0.1 - (-0.2),
        filter: null,
      }),
    },
    {
      name: 'exact fit starting at the query beats an earlier stored interval',
      enters: ['exact fit'],
      build: base => ({
        ...base,
        intervals: [record(-4, 5, 4), record(0, 3, 5), record(2, 7, 1)],
        startingAt: 0,
        minLength: 3,
        filter: null,
      }),
    },
    {
      name: 'exact fit at the query start in the later branch',
      enters: ['exact fit'],
      build: base => ({
        ...base,
        intervals: [record(-5, 8, 1), record(-2, 7, 4), record(0, 4, 5)],
        startingAt: 0,
        minLength: 4,
        filter: null,
      }),
    },
    {
      name: 'matching lengths in both branches',
      enters: ['exact fit'],
      build: base => ({
        ...base,
        intervals: [record(0, 2, 4), record(3, 6, 1), record(8, 10, 5)],
        startingAt: 0,
        minLength: 2,
        filter: null,
      }),
    },
    {
      name: 'query starts at the only interval end',
      enters: ['no fit'],
      build: base => ({ ...base, intervals: [record(-2, 0)], startingAt: 0, minLength: 1, filter: null }),
    },
    {
      name: 'a branch ending at the query start contributes no match',
      enters: ['exact fit'],
      build: base => ({
        ...base,
        intervals: [record(-5, 0), record(-3, 3), record(-2, 0), record(-1, 0)],
        startingAt: 0,
        minLength: 3,
        filter: null,
      }),
    },
    {
      name: 'finite query into an interval with infinite start',
      enters: ['infinite start', 'exact fit'],
      build: base => ({ ...base, intervals: [record(-Infinity, 1)], startingAt: 0, minLength: 1, filter: null }),
    },
    {
      name: 'finite query into an interval with infinite end',
      enters: ['infinite end'],
      build: base => ({ ...base, intervals: [record(0, Infinity)], startingAt: 1, minLength: 1, filter: null }),
    },
    {
      name: 'clipped ties keep distinct stored records',
      enters: ['clipped ties'],
      build: base => ({
        ...base,
        intervals: [record(-5, 4, 4), record(-4, 4, 4), record(-3, 4, 5), record(-8, 8, 1)],
        startingAt: 0,
        minLength: 2,
        filter: null,
      }),
    },
    {
      name: 'filter uses the stored start',
      enters: ['filter on stored start'],
      build: base => ({
        ...base,
        intervals: [record(-5, 5, 1), record(-2, 3, 4), record(6, 10, 1)],
        startingAt: 0,
        minLength: 2,
        filter: { data: 1, startsBeforeQuery: true },
      }),
    },
    {
      name: 'touching intervals cannot fill a single slot',
      enters: ['no fit'],
      build: base => ({ ...base, intervals: [record(0, 2), record(2, 4)], startingAt: 0, minLength: 3, filter: null }),
    },
  ],
}

function reached(query: Query): string[] {
  const matches = fittingIntervals(query)
  const states: string[] = []
  if (query.intervals.length === 0)
    states.push('empty collection')
  if (matches.some(interval => interval.end - interval.start === query.minLength))
    states.push('exact fit')
  if (query.intervals.length > 0 && matches.length === 0)
    states.push('no fit')
  if (query.intervals.some(interval => interval.start === -Infinity))
    states.push('infinite start')
  if (query.intervals.some(interval => interval.end === Infinity))
    states.push('infinite end')
  if (matches.some((interval, i) => i > 0 && compareBounds(matches[i - 1], interval) === 0))
    states.push('clipped ties')
  if (query.filter?.startsBeforeQuery && allowedFirst(query).length > 0)
    states.push('filter on stored start')
  return states
}

const invalidHistories: GeneratedHistories<Query> = {
  arbitrary: invalidQuery,
  runs: 100,
  fixedSeeds: [seed],
  states: ['zero minimum', 'negative minimum'],
  constructed: [
    { name: 'zero minimum on an empty collection', enters: ['zero minimum'], build: base => ({ ...base, intervals: [], minLength: 0 }) },
    { name: 'negative minimum on a nonempty collection', enters: ['negative minimum'], build: base => ({ ...base, intervals: [record(0, 1)], minLength: -1 }) },
  ],
}

const collections = { IntervalTree, ArrayIntervalCollection }
type Observe = (checkpoint: string, value: QueryResult) => void

function snapshot(interval: Interval<unknown>): IntervalRecord {
  // Preserve numeric coordinates and data identity in a plain observation.
  return record(zero(interval.start), zero(interval.end), payloads.findIndex(data => Object.is(data, interval.data)))
}

function observeQuery(checkpoint: string, observe: Observe, call: () => Interval<unknown>[]): void {
  let result: QueryResult
  try {
    result = { kind: 'returned', intervals: call().map(snapshot) }
  }
  catch (error) {
    result = { kind: 'threw', message: error instanceof Error ? error.message : String(error) }
  }
  observe(checkpoint, result)
}

// Construction uses the same public entry points as callers. Each observation
// is owed immediately when its query returns or throws.
function drive(methods: readonly Method[]) {
  return (query: Query, observe: Observe): void => {
    const stored = query.intervals.map(iv => new Interval(iv.start, iv.end, payloads[iv.data]))
    for (const [name, Collection] of Object.entries(collections)) {
      const collection = new Collection(query.incremental ? [] : stored)
      if (query.incremental) {
        for (const interval of stored)
          collection.add(interval)
      }
      const filter = query.filter === null ? undefined : (iv: Interval<unknown>) => matchesFilter(query, snapshot(iv))
      for (const method of methods) {
        observeQuery(`${name}.${method}`, observe, () => {
          if (method === 'search')
            return collection.searchByLengthStartingAt(query.minLength, query.startingAt)
          const first = collection.findOneByLengthStartingAt(query.minLength, query.startingAt, filter)
          return first === undefined ? [] : [first]
        })
      }
    }
  }
}

function checkQueries(
  trace: readonly Observation[],
  methods: readonly Method[],
  compare: (checkpoint: string, result: QueryResult | undefined) => Verdict | undefined,
): Verdict {
  for (const name of Object.keys(collections)) {
    for (const method of methods) {
      const checkpoint = `${name}.${method}`
      const result = trace.find(entry => entry.checkpoint === checkpoint)?.value as QueryResult | undefined
      const verdict = compare(checkpoint, result)
      if (verdict)
        return verdict
    }
  }
  return pass
}

const bounds = (interval: IntervalRecord) => [zero(interval.start), zero(interval.end)]
function recordsByData(intervals: IntervalRecord[]): number[][] {
  return intervals
    .toSorted((a, b) => compareBounds(a, b) || a.data - b.data)
    .map(interval => [...bounds(interval), interval.data])
}

// Compare bounds in their returned order. Compare payloads separately as a
// multiset so results with equal bounds can arrive in either order.
function checkSearch(checkpoint: string, result: QueryResult | undefined, expected: IntervalRecord[]): Verdict | undefined {
  if (result?.kind !== 'returned')
    return differs(checkpoint, fitLaw, result, { kind: 'returned', intervals: expected })
  return differs(checkpoint, fitLaw, result.intervals.map(bounds), expected.map(bounds))
    ?? differs(checkpoint, fitLaw, recordsByData(result.intervals), recordsByData(expected))
}

function checkFirst(checkpoint: string, result: QueryResult | undefined, allowed: IntervalRecord[]): Verdict | undefined {
  if (result?.kind !== 'returned' || allowed.length === 0)
    return differs(checkpoint, firstLaw, result, { kind: 'returned', intervals: allowed.slice(0, 1) })
  const selected = recordsByData(result.intervals)
  if (allowed.some(interval => differs(checkpoint, firstLaw, selected, recordsByData([interval])) === undefined))
    return undefined
  return differs(checkpoint, firstLaw, selected, recordsByData([allowed[0]]))
}

const cleanHistory = { constructed: 'filter uses the stored start' } as const
const emptyResult = { kind: 'returned', intervals: [] } as const
function replaceResult(checkpoint: string, value: unknown) {
  return (trace: readonly Observation[]) => trace.map(observation =>
    observation.checkpoint === checkpoint ? { checkpoint, value } : observation)
}

oracleProperty({
  id: 'length queries full search',
  law: {
    statement: 'For every valid query, full search returns all fitting intervals clipped to the query start, with their data and ordered by returned start then end.',
    authority: `README.md, API Reference and Interval length. src/IntervalTree.ts, searchByLengthStartingAt. ${decision}.`,
    limits: queryLimits,
  },
  owns: ['src/IntervalTree.ts#IntervalTree.searchByLengthStartingAt', 'src/ArrayIntervalCollection.ts#ArrayIntervalCollection.searchByLengthStartingAt'],
  histories: validHistories,
  reached,
  model: query => fittingIntervals(query),
  driver: drive(['search']),
  check: (_query, trace, expected) => checkQueries(trace, ['search'], (checkpoint, result) => checkSearch(checkpoint, result, expected)),
  calibrations: [{
    name: 'drops fitting intervals',
    law: fitLaw,
    history: cleanHistory,
    corrupt: replaceResult('IntervalTree.search', emptyResult),
  }],
})

oracleProperty({
  id: 'length queries first match',
  law: {
    statement: 'For every valid query, the first match has the earliest qualifying returned bounds after filtering the original intervals, or is undefined.',
    authority: `README.md, API Reference. src/IntervalCollection.ts, findOneByLengthStartingAt. ${decision}.`,
    limits: `${queryLimits} A pure filter decides membership. Its invocation order and frequency and the choice among tied eligible records are free.`,
  },
  owns: ['src/IntervalTree.ts#IntervalTree.findOneByLengthStartingAt', 'src/ArrayIntervalCollection.ts#ArrayIntervalCollection.findOneByLengthStartingAt'],
  histories: validHistories,
  reached,
  model: allowedFirst,
  driver: drive(['findOne']),
  check: (_query, trace, allowed) => checkQueries(trace, ['findOne'], (checkpoint, result) => checkFirst(checkpoint, result, allowed)),
  calibrations: [{
    name: 'discards an eligible first match',
    law: firstLaw,
    history: cleanHistory,
    corrupt: replaceResult('IntervalTree.findOne', emptyResult),
  }],
})

oracleProperty({
  id: 'length queries valid arguments',
  law: {
    statement: 'For every valid length query, both methods return normally, including when no interval fits.',
    authority: `src/IntervalTree.spec.ts, empty and no-match length query tests. ${decision}.`,
    limits: queryLimits,
  },
  owns: [
    'src/IntervalTree.ts#IntervalTree.searchByLengthStartingAt',
    'src/IntervalTree.ts#IntervalTree.findOneByLengthStartingAt',
    'src/ArrayIntervalCollection.ts#ArrayIntervalCollection.searchByLengthStartingAt',
    'src/ArrayIntervalCollection.ts#ArrayIntervalCollection.findOneByLengthStartingAt',
  ],
  histories: validHistories,
  reached,
  model: () => 'returned',
  driver: drive(bothMethods),
  check: (_query, trace, expected) => checkQueries(trace, bothMethods, (checkpoint, result) => differs(checkpoint, returnLaw, result?.kind, expected)),
  calibrations: [{
    name: 'throws on a valid search',
    law: returnLaw,
    history: cleanHistory,
    corrupt: replaceResult('IntervalTree.search', { kind: 'threw', message: 'invalid null range' }),
  }],
})

oracleProperty({
  id: 'length queries nonpositive minimum',
  law: {
    statement: 'For every nonpositive minimum, both methods throw minLength must be > 0.',
    authority: `src/order.spec.ts, canonical queries. src/IntervalTree.spec.ts, argument validation. ${decision}.`,
    limits: 'Finite starting points. NaN and positive infinity query arguments have separate behavior.',
  },
  owns: [
    'src/IntervalTree.ts#IntervalTree.searchByLengthStartingAt',
    'src/IntervalTree.ts#IntervalTree.findOneByLengthStartingAt',
    'src/ArrayIntervalCollection.ts#ArrayIntervalCollection.searchByLengthStartingAt',
    'src/ArrayIntervalCollection.ts#ArrayIntervalCollection.findOneByLengthStartingAt',
  ],
  histories: invalidHistories,
  reached: query => [query.minLength === 0 ? 'zero minimum' : 'negative minimum'],
  model: () => ({ kind: 'threw', message: minimumError }),
  driver: drive(bothMethods),
  check: (_query, trace, expected) => checkQueries(trace, bothMethods, (checkpoint, result) => differs(checkpoint, minimumLaw, result, expected)),
  calibrations: [{
    name: 'accepts a zero minimum',
    law: minimumLaw,
    history: { constructed: 'zero minimum on an empty collection' },
    corrupt: replaceResult('IntervalTree.search', emptyResult),
  }],
})
