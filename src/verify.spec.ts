import { describe, expect, it } from 'vitest'
import { Interval } from './Interval'
import { IntervalTree } from './IntervalTree'

function buildTree(): IntervalTree {
  const tree = new IntervalTree()
  for (let i = 0; i < 20; i++)
    tree.add(new Interval(i, i + 3))
  return tree
}

/** The one place that knows where IntervalTree keeps its internals. These tests corrupt them on purpose. */
function internals(tree: IntervalTree) {
  const t = tree as any
  return {
    get root(): any { return t.core.root },
    setSize(size: number): void { t.core._size = size },
    markMerged(): void { t.merged = true },
  }
}

describe('verify() detects corruption', () => {
  it('passes on an intact tree', () => {
    expect(() => buildTree().verify()).not.toThrow()
  })

  // Symptom: verify() recomputed the height before comparing, so a stale height passed and was silently repaired.
  it('rejects a stale height and leaves it unrepaired', () => {
    const tree = buildTree()
    const node = internals(tree).root._left
    const real = node.height
    node.height = real + 5
    expect(() => tree.verify()).toThrow(/height/)
    expect(node.height).toBe(real + 5)
  })

  // Symptom: a corrupt minStart passed verify(), and searchPoint(1) returned 0 hits instead of 2.
  it('rejects a wrong minStart', () => {
    const tree = buildTree()
    internals(tree).root._left.minStart = 999
    expect(() => tree.verify()).toThrow(/minStart/)
  })

  it('rejects a wrong maxEnd', () => {
    const tree = buildTree()
    internals(tree).root._left.maxEnd = -1
    expect(() => tree.verify()).toThrow(/maxEnd/)
  })

  it('rejects a wrong maxLength', () => {
    const tree = buildTree()
    internals(tree).root._right.maxLength = 1000
    expect(() => tree.verify()).toThrow(/maxLength/i)
  })

  it('rejects children on the wrong sides', () => {
    const tree = buildTree()
    const root = internals(tree).root
    ;[root._left, root._right] = [root._right, root._left]
    expect(() => tree.verify()).toThrow(/out of order/)
  })

  it('rejects same-start values not sorted by end', () => {
    const tree = new IntervalTree()
    tree.add(new Interval(5, 10))
    tree.add(new Interval(5, 8))
    internals(tree).root.values.reverse()
    expect(() => tree.verify()).toThrow(/sorted by end/)
  })

  // Symptom: `_size = 42` passed verify(), so size() lied.
  it('rejects a size that differs from the interval count', () => {
    const tree = buildTree()
    internals(tree).setSize(42)
    expect(() => tree.verify()).toThrow(/size/i)
  })

  // Symptom: chopAll and difference fast paths build trees assuming no overlaps, so a lying clean flag corrupts them.
  it('rejects a clean tree that holds overlapping intervals', () => {
    const tree = buildTree()
    internals(tree).markMerged()
    expect(() => tree.verify()).toThrow(/clean|overlap/i)
  })

  // Symptom: the clean check allowed prev.end === next.start, but mergeOverlaps merges touching intervals.
  it('rejects a clean tree that holds a touching pair', () => {
    const tree = new IntervalTree()
    tree.add(new Interval(0, 5))
    tree.add(new Interval(5, 10))
    internals(tree).markMerged()
    expect(() => tree.verify()).toThrow(/clean|touching|overlap/i)
  })

  it('accepts a clean tree after mergeOverlaps', () => {
    const tree = buildTree()
    tree.mergeOverlaps()
    expect(() => tree.verify()).not.toThrow()
  })
})

describe('verify() with infinite bounds', () => {
  const NEG = Number.NEGATIVE_INFINITY
  const POS = Number.POSITIVE_INFINITY

  // Symptom: verify() threw "start must lie in (-Infinity, Infinity)" on this valid tree, a regression in 2.1.0.
  // The specs run with INTERVALTREE_DEBUG=1, so every mutation threw as well.
  it.each([
    ['one interval', [[NEG, 5]]],
    ['both bounds infinite', [[NEG, POS]]],
    ['several intervals at -Infinity', [[NEG, 5], [NEG, 9], [NEG, POS]]],
    ['-Infinity left of finite starts', [[NEG, 5], [0, 3], [7, POS], [9, 12]]],
  ] as Array<[string, Array<[number, number]>]>)('accepts a -Infinity start: %s', (_label, tuples) => {
    expect(() => IntervalTree.fromTuples(tuples).verify()).not.toThrow()
  })

  it('accepts a -Infinity start through add, chop, and remove', () => {
    const tree = new IntervalTree()
    for (let i = 0; i < 8; i++)
      tree.addInterval(i, i + 1)
    tree.addInterval(NEG, 5)
    tree.verify()
    tree.chop(2, 100)
    tree.verify()
    expect(tree.toTuples()).toEqual([[NEG, 2], [0, 1], [1, 2]])
    tree.remove(new Interval(NEG, 2))
    tree.verify()
    expect(tree.toTuples()).toEqual([[0, 1], [1, 2]])
  })

  // Symptom this guards against: accepting -Infinity anywhere would let these corrupt trees pass.
  it.each([
    ['right of a finite start', [[0, 5]]],
    ['twice', [[NEG, 5]]],
  ] as Array<[string, Array<[number, number]>]>)('still rejects a -Infinity start that appears %s', (_label, tuples) => {
    const tree = IntervalTree.fromTuples(tuples)
    internals(tree).root._right = internals(IntervalTree.fromTuples([[NEG, 5]])).root
    expect(() => tree.verify()).toThrow(/out of order/)
  })

  // Here the lower limit comes from the root, two levels up, and the node's own parent sets only the upper limit.
  it.each([
    ['-Infinity', NEG],
    ['a finite start', 5],
  ])('rejects %s in the left child of a right child when the root starts later', (_label, start) => {
    const tree = IntervalTree.fromTuples([[10, 11], [20, 21], [30, 31]])
    const { root } = internals(tree)
    expect([root.start, root._right.start, root._right._left]).toEqual([20, 30, null])
    root._right._left = internals(IntervalTree.fromTuples([[start, 6]])).root
    expect(() => tree.verify()).toThrow(/out of order/)
  })
})
