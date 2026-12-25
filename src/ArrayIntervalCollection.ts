import type { IntervalCollection } from './IntervalCollection'
import type { IntervalTuple } from './types'
import { assert } from './assert'
import { Interval } from './Interval'
import { clipStart, compareIntervals } from './order'
import { sha256 } from './sha256'

/**
 * Reference implementation of IntervalCollection: every operation is a
 * straight array scan, O(n) per call. It exists to be obviously correct, not
 * fast — used as the oracle model in property-based tests, and suitable for
 * tests, tiny sets, or as the executable spec for a new implementation to
 * check itself against.
 */
export class ArrayIntervalCollection<T = unknown> implements IntervalCollection<T> {
  private intervals: Interval<T>[] = []

  // Goes through add() so duplicates drop, and copies so the caller's array stays untouched.
  constructor(intervals: Interval<T>[] = []) {
    this.addAll(intervals)
  }

  clone(): ArrayIntervalCollection<T> {
    return new ArrayIntervalCollection(this.intervals)
  }

  addAll(intervals: Interval<T>[]): void {
    intervals.forEach(iv => this.add(iv))
  }

  removeAll(intervals: Interval<T>[]): void {
    intervals.forEach(iv => this.remove(iv))
  }

  findOneByLengthStartingAt(
    minLength: number,
    startingAt: number,
    filterFn?: (iv: Interval<T>) => boolean,
  ): Interval<T> | undefined {
    assert(minLength > 0, 'minLength must be > 0')
    // Rank clipped results, but apply the predicate to each stored interval.
    return this.toSorted()
      .filter(iv => iv.availableLength(startingAt) >= minLength && (!filterFn || filterFn(iv)))
      .map(iv => clipStart(iv, startingAt))
      .sort(compareIntervals)[0]
  }

  toArray(): Interval<T>[] {
    return this.toSorted()
  }

  toSorted(): Interval<T>[] {
    return this.intervals.toSorted(compareIntervals)
  }

  get size(): number {
    return this.intervals.length
  }

  get isEmpty(): boolean {
    return this.intervals.length === 0
  }

  add(interval: Interval<T>): void {
    if (this.intervals.some(iv => iv.equals(interval)))
      return

    this.intervals.push(interval)
  }

  addInterval(start: number, end: number, data?: T): void {
    this.add(new Interval(start, end, data))
  }

  /**
   * Removes [start, end) from every interval and splits those that span it.
   * An empty range (`start === end`) is a no-op.
   * @throws If `start > end` or either bound is NaN.
   */
  chop(start: number, end: number): void {
    assert(start <= end, 'start must be <= end')
    if (start === end)
      return

    const newIntervals = this.intervals
      .map((i) => {
        if (i.start >= end || i.end <= start)
          return i

        if (i.start >= start && i.end <= end)
          return []

        if (i.start < start && i.end > end)
          return [new Interval<T>(i.start, start, i.data), new Interval<T>(end, i.end, i.data)]

        if (i.start < start)
          return new Interval<T>(i.start, start, i.data)

        // chop start (i.end > end must be true here)
        return new Interval<T>(end, i.end, i.data)
      })
      .flat()

    this.intervals = []
    this.addAll(newIntervals)
  }

  /**
   * Naive batch chop: just chop() once per range. O(ranges * n) — fine for an oracle.
   * Validates every range first, so a thrown error leaves the collection unchanged.
   * @throws If any range has `start > end`, a NaN bound, or a nonnumeric bound.
   */
  chopAll(ranges: Array<[number, number]>): void {
    for (const [start, end] of ranges) {
      assert(typeof start === 'number' && typeof end === 'number', 'chopAll bounds must be numbers')
      assert(start <= end, 'start must be <= end')
    }
    for (const [start, end] of ranges)
      this.chop(start, end)
  }

  searchPoint(point: number): Interval<T>[] {
    return this.toSorted().filter(iv => iv.containsPoint(point))
  }

  // Each query checks the window itself, because an empty collection never calls overlapsWith.
  searchOverlap(start: number, end: number): Interval<T>[] {
    assert(start <= end, 'start must be <= end')
    return this.toSorted().filter(iv => iv.overlapsWith(start, end))
  }

  /**
   * Intervals fully contained within [start, end]: iv.start >= start && iv.end <= end.
   * @throws If `start > end` or either bound is NaN.
   */
  searchEnveloped(start: number, end: number): Interval<T>[] {
    assert(start <= end, 'start must be <= end')
    return this.toSorted().filter(iv => iv.start >= start && iv.end <= end)
  }

  contains(point: number): boolean {
    return this.intervals.some(iv => iv.containsPoint(point))
  }

  overlaps(start: number, end: number): boolean {
    assert(start <= end, 'start must be <= end')
    return this.intervals.some(iv => iv.overlapsWith(start, end))
  }

  searchByLengthStartingAt(minLength: number, startingAt: number): Interval<T>[] {
    assert(minLength > 0, 'minLength must be > 0')
    return this.intervals
      .filter(iv => iv.availableLength(startingAt) >= minLength)
      .map(iv => clipStart(iv, startingAt))
      .sort(compareIntervals)
  }

  first(): Interval<T> | null {
    return this.toSorted()[0] ?? null
  }

  last(): Interval<T> | null {
    return this.toSorted().at(-1) ?? null
  }

  hash(): string {
    // Same canonical form as IntervalTree.hash(), via toJSON(): absent data
    // serializes as null. Stored hashes depend on this exact output.
    return sha256(JSON.stringify(this))
  }

  mergeOverlaps(): void {
    if (this.intervals.length <= 1)
      return
    const sorted = this.toSorted()
    const merged: Interval<T>[] = [sorted[0]]
    for (let i = 1; i < sorted.length; i++) {
      const current = sorted[i]
      const last = merged[merged.length - 1]
      if (current.start <= last.end) {
        merged[merged.length - 1] = new Interval(
          last.start,
          Math.max(last.end, current.end),
          last.data,
        )
      }
      else {
        merged.push(current)
      }
    }
    this.intervals = merged
  }

  /** Removes at most one entry: the first that is this instance, or that equals it. */
  remove(interval: Interval<T>): void {
    // NaN data never equals itself, so equals() alone misses a stored instance that carries it.
    const index = this.intervals.findIndex(iv => iv === interval || iv.equals(interval))
    if (index !== -1)
      this.intervals.splice(index, 1)
  }

  /**
   * Removes intervals fully contained within [start, end]. Naive counterpart to chop's trimming.
   * @throws If `start > end` or either bound is NaN.
   */
  removeEnveloped(start: number, end: number): void {
    assert(start <= end, 'start must be <= end')
    this.intervals = this.intervals.filter(iv => !(iv.start >= start && iv.end <= end))
  }

  /** Returns a new collection with all intervals from both collections. */
  union(other: ArrayIntervalCollection<T>): ArrayIntervalCollection<T> {
    const result = new ArrayIntervalCollection<T>()
    for (const iv of [...this.intervals, ...other.intervals])
      result.add(iv)
    return result
  }

  /** Returns a new collection with all overlapping or adjacent ranges merged. */
  rangeUnion(other: ArrayIntervalCollection<T>): ArrayIntervalCollection<T> {
    const result = this.union(other)
    result.mergeOverlaps()
    return result
  }

  /** Returns a new collection containing only the overlapping regions between intervals in both collections. */
  intersection(other: ArrayIntervalCollection<T>): ArrayIntervalCollection<T> {
    const result = new ArrayIntervalCollection<T>()
    for (const a of this.intervals) {
      for (const b of other.intervals) {
        if (a.start < b.end && b.start < a.end)
          result.add(new Interval<T>(Math.max(a.start, b.start), Math.min(a.end, b.end), a.data))
      }
    }
    return result
  }

  /** Returns a new collection with regions from this collection that don't overlap with the other. */
  difference(other: ArrayIntervalCollection<T>): ArrayIntervalCollection<T> {
    const result = this.clone()
    for (const iv of other.intervals)
      result.chop(iv.start, iv.end)
    return result
  }

  /**
   * True when this collection and another represent the same set of
   * (start, end, data) intervals in sorted order. Mirrors
   * IntervalTree.equals(): insertion-order sensitive when identical bounds
   * carry different data.
   */
  equals(other: IntervalCollection<T>): boolean {
    const a = this.toSorted()
    const b = other.toSorted()
    if (a.length !== b.length)
      return false
    return a.every((iv, i) => iv.start === b[i].start && iv.end === b[i].end && iv.data === b[i].data)
  }

  toTuples(): IntervalTuple<T>[] {
    return this.toSorted().map(iv => iv.toTuple())
  }

  toJSON(): Array<[number, number, T | undefined]> {
    return this.toSorted().map(iv => [iv.start, iv.end, iv.data])
  }

  public toString() {
    return `ArrayIntervalCollection([ ${this.toSorted()
      .map(iv => iv.toString())
      .join(', ')} ])`
  }

  forEach(callback: (interval: Interval<T>, index: number) => void): void {
    this.toSorted().forEach(callback)
  }

  [Symbol.iterator](): Iterator<Interval<T>> {
    return this.toSorted()[Symbol.iterator]()
  }
}
