// Cross-implementation conformance spec for IntervalCollection.
//
// For every interface member, run the same small scenario on IntervalTree
// and ArrayIntervalCollection and check they agree on bounds and data.
// Scenarios are hand-picked to avoid intervals with identical (start, end)
// but different data — that tie order is unspecified (see modelCheck.test.ts's
// `canon` comment) and would make this spec flaky by implementation choice
// rather than by bug.
import type { IntervalCollection } from './IntervalCollection'
import { describe, expect, it } from 'vitest'
import { ArrayIntervalCollection } from './ArrayIntervalCollection'
import { Interval } from './Interval'
import { IntervalTree } from './IntervalTree'

interface Impl {
  name: string
  make: (tuples?: Array<[number, number, string?]>) => IntervalCollection<string>
}

const impls: Impl[] = [
  {
    name: 'IntervalTree',
    make: (tuples = []) => new IntervalTree<string>(tuples.map(([s, e, d]) => new Interval(s, e, d))),
  },
  {
    name: 'ArrayIntervalCollection',
    make: (tuples = []) => new ArrayIntervalCollection<string>(tuples.map(([s, e, d]) => new Interval(s, e, d))),
  },
]

// Base fixture: distinct, non-overlapping bounds — no ties.
const base: Array<[number, number, string?]> = [
  [0, 5, 'a'],
  [5, 10, 'b'],
  [12, 15, 'c'],
  [20, 30, 'd'],
]

function bounds(ivs: Interval<string>[]): Array<[number, number, string | undefined]> {
  return ivs.map(iv => [iv.start, iv.end, iv.data])
}

describe.each(impls)('intervalCollection conformance: $name', ({ make }) => {
  it('size and isEmpty', () => {
    const empty = make()
    expect(empty.size).toBe(0)
    expect(empty.isEmpty).toBe(true)

    const c = make(base)
    expect(c.size).toBe(4)
    expect(c.isEmpty).toBe(false)
  })

  it('first and last', () => {
    const c = make(base)
    expect(bounds([c.first()!])).toEqual([[0, 5, 'a']])
    expect(bounds([c.last()!])).toEqual([[20, 30, 'd']])

    const empty = make()
    expect(empty.first()).toBeNull()
    expect(empty.last()).toBeNull()
  })

  it('add', () => {
    const c = make(base)
    c.add(new Interval(40, 45, 'e'))
    expect(c.size).toBe(5)
    expect(bounds(c.searchPoint(42))).toEqual([[40, 45, 'e']])
  })

  it('addInterval', () => {
    const c = make(base)
    c.addInterval(40, 45, 'e')
    expect(bounds(c.searchPoint(42))).toEqual([[40, 45, 'e']])
  })

  it('addAll', () => {
    const c = make(base)
    c.addAll([new Interval(40, 45, 'e'), new Interval(50, 55, 'f')])
    expect(c.size).toBe(6)
  })

  it('remove', () => {
    const c = make(base)
    c.remove(new Interval(5, 10, 'b'))
    expect(c.size).toBe(3)
    expect(c.searchPoint(7)).toEqual([])
  })

  it('removeAll', () => {
    const c = make(base)
    c.removeAll([new Interval(5, 10, 'b'), new Interval(12, 15, 'c')])
    expect(c.size).toBe(2)
  })

  it('removeEnveloped', () => {
    const c = make(base)
    c.removeEnveloped(4, 16)
    // [5,10] and [12,15] are enveloped by [4,16); [0,5] and [20,30] are not.
    expect(bounds(c.toSorted())).toEqual([[0, 5, 'a'], [20, 30, 'd']])
  })

  it('chop', () => {
    const c = make(base)
    c.chop(2, 7)
    // [0,5] trims to [0,2); [5,10] trims to [7,10). [12,15] and [20,30] untouched.
    expect(bounds(c.toSorted())).toEqual([[0, 2, 'a'], [7, 10, 'b'], [12, 15, 'c'], [20, 30, 'd']])
  })

  it('chopAll', () => {
    const c = make(base)
    c.chopAll([[2, 7], [13, 14]])
    expect(bounds(c.toSorted())).toEqual([[0, 2, 'a'], [7, 10, 'b'], [12, 13, 'c'], [14, 15, 'c'], [20, 30, 'd']])
  })

  it('mergeOverlaps', () => {
    const c = make([[0, 5, 'a'], [4, 10, 'b'], [20, 30, 'd']])
    c.mergeOverlaps()
    // [0,5] and [4,10] overlap and merge, keeping the earlier-starting data.
    expect(bounds(c.toSorted())).toEqual([[0, 10, 'a'], [20, 30, 'd']])
  })

  it('searchPoint', () => {
    const c = make(base)
    expect(bounds(c.searchPoint(13))).toEqual([[12, 15, 'c']])
    expect(c.searchPoint(17)).toEqual([])
  })

  it('searchOverlap', () => {
    const c = make(base)
    expect(bounds(c.searchOverlap(4, 13))).toEqual([[0, 5, 'a'], [5, 10, 'b'], [12, 15, 'c']])
    expect(c.searchOverlap(16, 18)).toEqual([])
  })

  it('searchEnveloped', () => {
    const c = make(base)
    expect(bounds(c.searchEnveloped(4, 16))).toEqual([[5, 10, 'b'], [12, 15, 'c']])
    expect(c.searchEnveloped(1, 4)).toEqual([])
  })

  it('searchByLengthStartingAt', () => {
    const c = make(base)
    // [20,30] is the only interval with >= 8 available length.
    expect(bounds(c.searchByLengthStartingAt(8, 0))).toEqual([[20, 30, 'd']])
  })

  it('findOneByLengthStartingAt', () => {
    const c = make(base)
    const found = c.findOneByLengthStartingAt(3, 0)
    expect(bounds([found!])).toEqual([[0, 5, 'a']])
    expect(c.findOneByLengthStartingAt(100, 0)).toBeUndefined()
  })

  it('contains', () => {
    const c = make(base)
    expect(c.contains(13)).toBe(true)
    expect(c.contains(17)).toBe(false)
  })

  it('overlaps', () => {
    const c = make(base)
    expect(c.overlaps(4, 13)).toBe(true)
    expect(c.overlaps(16, 18)).toBe(false)
  })

  it('clone', () => {
    const c = make(base)
    const cloned = c.clone()
    cloned.add(new Interval(40, 45, 'e'))
    expect(c.size).toBe(4)
    expect(cloned.size).toBe(5)
    expect(bounds(cloned.toSorted())).toEqual([...bounds(c.toSorted()), [40, 45, 'e']])
  })

  it('equals', () => {
    const a = make(base)
    const b = make(base)
    expect(a.equals(b)).toBe(true)
    b.add(new Interval(40, 45, 'e'))
    expect(a.equals(b)).toBe(false)
  })

  it('hash', () => {
    const a = make(base)
    const b = make(base)
    expect(a.hash()).toBe(b.hash())
    b.add(new Interval(40, 45, 'e'))
    expect(a.hash()).not.toBe(b.hash())
  })

  it('toArray and toSorted', () => {
    const c = make(base)
    expect(bounds(c.toSorted())).toEqual(base)
    expect(bounds(c.toArray())).toEqual(base)
  })

  it('toTuples', () => {
    const c = make(base)
    expect(c.toTuples()).toEqual(base)
  })

  it('toJSON', () => {
    const c = make(base)
    expect(c.toJSON()).toEqual(base)
    expect(JSON.parse(JSON.stringify(c))).toEqual(base)
  })

  it('toString', () => {
    const c = make(base)
    const str = c.toString()
    expect(str).toContain('0')
    expect(str).toContain('a')
  })

  it('forEach', () => {
    const c = make(base)
    const seen: Array<[number, number, string | undefined]> = []
    c.forEach(iv => seen.push([iv.start, iv.end, iv.data]))
    expect(seen).toEqual(base)
  })

  it('[Symbol.iterator]', () => {
    const c = make(base)
    const collected = [...c]
    expect(bounds(collected)).toEqual(base)
  })
})

describe('intervalTree.hash stability', () => {
  // Users may persist hashes. These literals come from the code before the
  // oracle fix; a change here is a breaking change.
  it('pins hash output for intervals without data', () => {
    const tree = new IntervalTree<string>([new Interval(1, 2)])
    expect(tree.hash()).toBe('cd7792b98a17499d7df2a5d15796f1c2cec65dd0e81f8c84332fa323a31c2026')
  })

  it('pins hash output for intervals with data', () => {
    const tree = new IntervalTree<string>([new Interval(1, 2, 'a'), new Interval(5, 9, 'b')])
    expect(tree.hash()).toBe('1c64ae7097ab0c1bdc6994e8df85403f3484b316856b1b0d151710fbed1787f5')
  })
})

// README and the hash() JSDoc document these cases. hash() digests JSON text, and equals()
// compares data with ===. Each hash literal is `printf '<json>' | shasum -a 256`.
describe.each([
  ['IntervalTree', IntervalTree],
  ['ArrayIntervalCollection', ArrayIntervalCollection],
] as const)('where hash and equals differ: %s', (_name, Collection) => {
  it('object data with the same content gives the same hash, but is not equal', () => {
    const shared = { x: 1 }
    const a = new Collection<object>([new Interval(0, 1, shared)])
    const b = new Collection<object>([new Interval(0, 1, { x: 1 })])
    expect(a.hash()).toBe('dbe4e998aec891b30d69c2c123259c16c80aceadb994d92cbd47ae71fd4da6d4')
    expect(b.hash()).toBe('dbe4e998aec891b30d69c2c123259c16c80aceadb994d92cbd47ae71fd4da6d4')
    expect(a.equals(b)).toBe(false)
    expect(a.equals(new Collection<object>([new Interval(0, 1, shared)]))).toBe(true)
  })

  it('null data and absent data give the same hash, but are not equal', () => {
    const a = new Collection<null>([new Interval(0, 1, null)])
    const b = new Collection<null>([new Interval<null>(0, 1)])
    expect(a.hash()).toBe('1edf1860a7269dd3ba79b062088d1837b6541c07b3c0a2336105b98edf5cc579')
    expect(b.hash()).toBe('1edf1860a7269dd3ba79b062088d1837b6541c07b3c0a2336105b98edf5cc579')
    expect(a.equals(b)).toBe(false)
  })

  it('insertion order shows in both when identical bounds carry different data', () => {
    const a = new Collection<string>([new Interval(0, 10, 'a'), new Interval(0, 10, 'b')])
    const b = new Collection<string>([new Interval(0, 10, 'b'), new Interval(0, 10, 'a')])
    expect(a.hash()).toBe('54f66e227847a380ec210ac5ece451f87d5dc33623fa97533bbf04733708dba4')
    expect(b.hash()).toBe('61e258679afe8b1a839d73d6657f62c0fe2fd231bcdc5c2b760c30e2f86f392c')
    expect(a.equals(b)).toBe(false)
  })

  it('a JSON round trip keeps the hash of object data, but not equality', () => {
    const a = new Collection<object>([new Interval(0, 1, { x: 1 })])
    const b = IntervalTree.fromJSON<object>(JSON.stringify(a))
    expect(b.toTuples()).toEqual([[0, 1, { x: 1 }]])
    expect(b.hash()).toBe('dbe4e998aec891b30d69c2c123259c16c80aceadb994d92cbd47ae71fd4da6d4')
    expect(b.equals(a)).toBe(false)
  })

  it('a JSON round trip joins intervals that differ only in null and absent data', () => {
    const a = new Collection<null>([new Interval(0, 1, null), new Interval<null>(0, 1)])
    expect(a.size).toBe(2)
    expect(IntervalTree.fromJSON(JSON.stringify(a)).toTuples()).toEqual([[0, 1]])
  })
})

describe('arrayIntervalCollection matches IntervalTree', () => {
  // Symptom: equals() was true but hash() differed, because the oracle hashed
  // [s, e] tuples while the tree hashes [s, e, null].
  it.each([
    ['no data', [new Interval<string>(1, 2)]],
    ['data', [new Interval<string>(1, 2, 'a'), new Interval<string>(5, 9, 'b')]],
  ])('hashes equal collections identically (%s)', (_label, ivs) => {
    const tree = new IntervalTree<string>(ivs)
    const oracle = new ArrayIntervalCollection<string>(ivs)
    expect(tree.equals(oracle)).toBe(true)
    expect(oracle.hash()).toBe(tree.hash())
  })

  // Ties (same start) and overlaps: the base fixture has neither.
  describe('on a tied and overlapping fixture', () => {
    const tied: Array<[number, number, string]> = [
      [0, 10, 'a'],
      [0, 4, 'b'],
      [3, 8, 'c'],
      [3, 12, 'd'],
      [9, 15, 'e'],
      [20, 25, 'f'],
    ]
    const mk = () => [
      new IntervalTree<string>(tied.map(([s, e, d]) => new Interval(s, e, d))),
      new ArrayIntervalCollection<string>(tied.map(([s, e, d]) => new Interval(s, e, d))),
    ] as const
    const key = (ivs: Interval<string>[]) => bounds(ivs).map(t => t.join(',')).sort()

    it('compares equal in both directions with the same hash', () => {
      const [tree, oracle] = mk()
      expect(tree.equals(oracle)).toBe(true)
      expect(oracle.equals(tree)).toBe(true)
      expect(tree.hash()).toBe(oracle.hash())
    })

    it('agrees on searches', () => {
      const [tree, oracle] = mk()
      for (const p of [0, 3, 4, 9, 12, 19, 20])
        expect(key(tree.searchPoint(p))).toEqual(key(oracle.searchPoint(p)))
      for (const [s, e] of [[0, 3], [3, 4], [4, 9], [12, 20], [8, 21]]) {
        expect(key(tree.searchOverlap(s, e))).toEqual(key(oracle.searchOverlap(s, e)))
        expect(key(tree.searchEnveloped(s, e))).toEqual(key(oracle.searchEnveloped(s, e)))
        expect(tree.overlaps(s, e)).toBe(oracle.overlaps(s, e))
      }
    })

    it('agrees after chopAll with overlapping ranges', () => {
      const [tree, oracle] = mk()
      const ranges: Array<[number, number]> = [[1, 5], [4, 9], [8, 13], [2, 3], [21, 22]]
      tree.chopAll(ranges)
      oracle.chopAll(ranges)
      expect(key(tree.toArray())).toEqual(key(oracle.toArray()))
    })
  })

  // Symptom: the oracle kept duplicates the tree ignores, so sizes differed.
  it('ignores duplicate intervals passed to the constructor', () => {
    const iv = new Interval(1, 2, 'a')
    expect(new IntervalTree([iv, iv]).size).toBe(1)
    expect(new ArrayIntervalCollection([iv, iv]).size).toBe(1)
  })

  // Symptom: add() on the oracle mutated the caller's array.
  it('does not alias the constructor argument', () => {
    const input = [new Interval(1, 2, 'a')]
    const oracle = new ArrayIntervalCollection(input)
    oracle.add(new Interval(5, 6, 'b'))
    expect(input).toHaveLength(1)
  })

  // Symptom: mutating the array from toArray() corrupted the oracle.
  it('returns a fresh array from toArray', () => {
    const oracle = new ArrayIntervalCollection([new Interval(1, 2, 'a')])
    oracle.toArray().push(new Interval(5, 6, 'b'))
    expect(oracle.size).toBe(1)
  })
})

describe('chop and chopAll range contract', () => {
  const far: Array<[number, number]> = [[200, 201], [300, 301], [400, 401]]
  const fixture: Array<[number, number, string?]> = [[0, 10, 'a'], [100, 110, 'b']]

  for (const impl of impls) {
    describe(impl.name, () => {
      // Symptom: the sweep path accepted ranges that chop() rejected, and split intervals on empty ranges.
      it('treats empty ranges as a no-op', () => {
        const c = impl.make(fixture)
        c.chop(5, 5)
        c.chopAll([[5, 5]])
        c.chopAll([[5, 5], ...far])
        expect(bounds(c.toArray())).toEqual([[0, 10, 'a'], [100, 110, 'b']])
      })

      it('throws on inverted ranges and leaves the collection unchanged', () => {
        const c = impl.make(fixture)
        expect(() => c.chop(8, 2)).toThrow()
        expect(() => c.chopAll([[8, 2], ...far])).toThrow()
        expect(() => c.chopAll([[1, 2], [8, 2]])).toThrow()
        expect(() => c.chopAll([[1, 2], [Number.NaN, 3], ...far])).toThrow()
        expect(bounds(c.toArray())).toEqual([[0, 10, 'a'], [100, 110, 'b']])
      })
    })
  }
})

// The array oracle drifted from the tree in these three places. Every expectation is a literal value.
describe.each([
  ['IntervalTree', IntervalTree],
  ['ArrayIntervalCollection', ArrayIntervalCollection],
] as const)('stored instances, bad batches, and labels: %s', (name, Collection) => {
  // Symptom: NaN never equals itself, so ArrayIntervalCollection.remove kept the interval.
  it('removes a stored instance that carries NaN data', () => {
    const iv = new Interval(0, 10, Number.NaN)
    const c = new Collection<number>([iv, new Interval(20, 30, 1)])
    c.remove(iv)
    expect(c.toTuples()).toEqual([[20, 30, 1]])
    c.remove(iv)
    expect(c.size).toBe(1)
  })

  it('removes one entry per call when the same NaN instance is stored twice', () => {
    const iv = new Interval(0, 10, Number.NaN)
    const c = new Collection<number>([iv, iv])
    expect(c.size).toBe(2)
    c.remove(iv)
    expect(c.size).toBe(1)
    c.remove(iv)
    expect(c.size).toBe(0)
  })

  it('keeps an interval with NaN data that is a different instance', () => {
    const c = new Collection<number>([new Interval(0, 10, Number.NaN)])
    c.remove(new Interval(0, 10, Number.NaN))
    expect(c.size).toBe(1)
  })

  // Symptom: ArrayIntervalCollection.chopAll cut [1, 2), then threw on "6", and stayed at [[0, 1], [2, 10]].
  it.each([
    ['after a valid range', [[1, 2], [4, '6']]],
    ['before a valid range', [['4', 6], [1, 2]]],
    ['in a long batch', [[1, 2], [3, 4], [5, 6], [7, 8], [8, '9']]],
    ['in an empty range', [['2', '2']]],
    ['as null', [[1, 2], [null, 5]]],
  ])('chopAll rejects a nonnumeric bound %s and changes nothing', (_label, ranges) => {
    const c = new Collection<string>([new Interval(0, 10, 'a')])
    // Untyped JavaScript callers can pass anything.
    expect(() => c.chopAll(ranges as Array<[number, number]>)).toThrow('chopAll bounds must be numbers')
    expect(c.toTuples()).toEqual([[0, 10, 'a']])
  })

  // Symptom: ArrayIntervalCollection printed "IntervalTree([ ... ])", so logs named the wrong class.
  it('names its own class in toString', () => {
    const c = new Collection<string>([new Interval(0, 10), new Interval(20, 30, 'a')])
    expect(c.toString()).toBe(`${name}([ Interval(0, 10, length=10), Interval(20, 30, length=10, data=a) ])`)
  })
})

describe('overlap window contract', () => {
  // Touching at 5, spanning 5, and unbounded, so a wrong match has somewhere to come from.
  const fixture: Array<[number, number, string?]> = [[0, 10, 'a'], [0, 5, 'b'], [5, 10, 'c'], [100, Number.POSITIVE_INFINITY, 'd']]
  const emptyWindows: Array<[number, number]> = [[5, 5], [0, 0], [10, 10], [50, 50], [200, 200]]
  const invalidWindows: Array<[number, number]> = [[8, 2], [Number.NaN, 3], [3, Number.NaN], [Number.NaN, Number.NaN]]

  // The tree and the oracle once shared a wrong formula, so the model check
  // could not see it. Every expectation here is a literal value.
  for (const impl of impls) {
    describe(impl.name, () => {
      // Symptom: searchOverlap(5, 5) returned [0, 10), although an empty window shares no point with it.
      it.each(emptyWindows)('matches nothing in the empty window [%d, %d)', (start, end) => {
        const c = impl.make(fixture)
        expect(bounds(c.searchOverlap(start, end))).toEqual([])
        expect(c.overlaps(start, end)).toBe(false)
      })

      // Symptom: searchOverlap(8, 2) returned [0, 10) instead of rejecting the window.
      it.each(invalidWindows)('throws on the invalid window [%d, %d)', (start, end) => {
        const c = impl.make(fixture)
        expect(() => c.searchOverlap(start, end)).toThrow('start must be <= end')
        expect(() => c.overlaps(start, end)).toThrow('start must be <= end')
      })

      it('throws on an invalid window even when the collection is empty', () => {
        const c = impl.make()
        expect(() => c.searchOverlap(8, 2)).toThrow('start must be <= end')
        expect(() => c.overlaps(8, 2)).toThrow('start must be <= end')
      })

      it('still matches the smallest nonempty window and an unbounded one', () => {
        const c = impl.make(fixture)
        expect(bounds(c.searchOverlap(5, 5 + Number.EPSILON * 4))).toEqual([[0, 10, 'a'], [5, 10, 'c']])
        expect(c.overlaps(5, 5 + Number.EPSILON * 4)).toBe(true)
        expect(c.searchOverlap(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY)).toHaveLength(4)
        expect(c.overlaps(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY)).toBe(true)
      })
    })
  }
})

describe('enveloped window contract', () => {
  // Ends at 5, starts at 5, spans 5, and unbounded, so a wrong match has somewhere to come from.
  const fixture: Array<[number, number, string?]> = [[-20, 1, 'e'], [0, 5, 'b'], [0, 10, 'a'], [5, 10, 'c'], [100, Number.POSITIVE_INFINITY, 'd']]
  const emptyWindows: Array<[number, number]> = [[5, 5], [0, 0], [10, 10], [50, 50], [200, 200]]
  const invalidWindows: Array<[number, number]> = [[8, 2], [Number.NaN, 3], [3, Number.NaN], [Number.NaN, Number.NaN]]

  // Every expectation here is a literal value: the tree and the oracle once shared a wrong window formula.
  for (const impl of impls) {
    describe(impl.name, () => {
      // Symptom: searchEnveloped(8, 2) returned [], while searchOverlap(8, 2) threw.
      it.each(invalidWindows)('throws on the invalid window [%d, %d] and leaves the collection unchanged', (start, end) => {
        const c = impl.make(fixture)
        expect(() => c.searchEnveloped(start, end)).toThrow('start must be <= end')
        expect(() => c.removeEnveloped(start, end)).toThrow('start must be <= end')
        expect(bounds(c.toArray())).toEqual(fixture)
      })

      it('throws on an invalid window even when the collection is empty', () => {
        const c = impl.make()
        expect(() => c.searchEnveloped(8, 2)).toThrow('start must be <= end')
        expect(() => c.removeEnveloped(8, 2)).toThrow('start must be <= end')
      })

      it.each(emptyWindows)('matches and removes nothing in the empty window [%d, %d]', (start, end) => {
        const c = impl.make(fixture)
        expect(bounds(c.searchEnveloped(start, end))).toEqual([])
        c.removeEnveloped(start, end)
        expect(bounds(c.toArray())).toEqual(fixture)
      })

      it('still matches a window equal to an interval and an unbounded one', () => {
        const c = impl.make(fixture)
        expect(bounds(c.searchEnveloped(5, 10))).toEqual([[5, 10, 'c']])
        expect(bounds(c.searchEnveloped(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY))).toEqual(fixture)
        c.removeEnveloped(5, 10)
        expect(bounds(c.toArray())).toEqual([[-20, 1, 'e'], [0, 5, 'b'], [0, 10, 'a'], [100, Number.POSITIVE_INFINITY, 'd']])
        c.removeEnveloped(Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY)
        expect(c.size).toBe(0)
      })
    })
  }
})
