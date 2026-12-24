import type { IntervalTuple } from './types'
import { assert, assertEqual } from './assert'

export class Interval<T = unknown> {
  #start: number
  #end: number
  #data: T | undefined

  public constructor(start: number, end: number, data?: T) {
    assertEqual(typeof start, 'number', `start not number: ${start}`)
    assertEqual(typeof end, 'number', `end not number: ${end}`)
    assert(start < end, 'invalid null range')

    this.#start = start
    this.#end = end
    this.#data = data
  }

  get start(): number {
    return this.#start
  }

  get end(): number {
    return this.#end
  }

  get data(): T | undefined {
    return this.#data
  }

  get length(): number {
    return this.end - this.start
  }

  public static fromLength(length: number) {
    return new Interval(0, length)
  }

  equals(interval: Interval<T>): boolean {
    return (
      this.start === interval.start
      && this.end === interval.end
      && this.data === interval.data
    )
  }

  toTuple(): IntervalTuple<T> {
    return [
      this.start,
      this.end,
      ...(this.data !== undefined ? [this.data] : []),
    ] as IntervalTuple<T>
  }

  public toString() {
    return `Interval(${this.start}, ${this.end}, length=${this.length}${this.data !== undefined ? `, data=${this.data}` : ''})`
  }

  /** Half-open containment check: start <= point < end. */
  public containsPoint(point: number): boolean {
    return this.start <= point && point < this.end
  }

  /**
   * Whether this interval shares a point with [start, end). An empty window shares none.
   * @throws If `start > end` or either bound is NaN.
   */
  overlapsWith(start: number, end: number): boolean {
    assert(start <= end, 'start must be <= end')
    return start < end && this.start < end && this.end > start
  }

  /** Available length from `startingAt` onwards within this interval. */
  availableLength(startingAt: number): number {
    return this.end - Math.max(this.start, startingAt)
  }
}
