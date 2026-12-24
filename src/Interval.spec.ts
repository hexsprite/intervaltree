import { Interval } from './Interval'
import { IntervalTree } from './IntervalTree'

describe('interval numeric edge cases', () => {
  it('throws invalid null range for a NaN start', () => {
    expect(() => new Interval(Number.NaN, 10)).toThrow('invalid null range')
  })

  it('throws invalid null range for a NaN end', () => {
    expect(() => new Interval(0, Number.NaN)).toThrow('invalid null range')
  })

  it('accepts an Infinity end with Infinity length', () => {
    const iv = new Interval(0, Number.POSITIVE_INFINITY)
    expect(iv.length).toBe(Number.POSITIVE_INFINITY)
  })

  it('finds an [0, Infinity) interval by point and by overlap far from the origin', () => {
    // Interval fields are true #private, so toEqual([iv]) would pass
    // vacuously (no enumerable own properties) — assert on start/end instead.
    const iv = new Interval(0, Number.POSITIVE_INFINITY)
    const tree = new IntervalTree([iv])

    const byPoint = tree.searchPoint(1e12)
    expect(byPoint).toHaveLength(1)
    expect(byPoint[0].start).toBe(0)
    expect(byPoint[0].end).toBe(Number.POSITIVE_INFINITY)

    const byOverlap = tree.searchOverlap(5, 10)
    expect(byOverlap).toHaveLength(1)
    expect(byOverlap[0].start).toBe(0)
    expect(byOverlap[0].end).toBe(Number.POSITIVE_INFINITY)
  })

  it('contains fractional bounds up to but excluding the end', () => {
    const iv = new Interval(0.5, 1.5)
    expect(iv.containsPoint(1)).toBe(true)
    expect(iv.containsPoint(1.5)).toBe(false)
  })
})

describe('overlapsWith window contract', () => {
  const iv = new Interval(0, 10)

  // Symptom: overlapsWith(5, 5) was true, although an empty window shares no point with the interval.
  it('is false for an empty window', () => {
    expect(iv.overlapsWith(5, 5)).toBe(false)
  })

  it.each([[8, 2], [Number.NaN, 3], [3, Number.NaN]])('throws on the invalid window [%d, %d)', (start, end) => {
    expect(() => iv.overlapsWith(start, end)).toThrow('start must be <= end')
  })

  it('keeps half-open semantics for a nonempty window', () => {
    expect(iv.overlapsWith(9, 12)).toBe(true)
    expect(iv.overlapsWith(10, 12)).toBe(false)
    expect(iv.overlapsWith(-5, 0)).toBe(false)
  })
})
