// Aligning two sequences: which items both keep, in order, and which only one of them has. The one sequence diff the
// SDK's text diffs share (lines, words), so each refinement reaches every one of them.
//
// Myers' algorithm (1986) finds, round by round, the points of the edit graph within each number of edits of its end
// (or, where that would cost more, a table of every point's distance does). Either answers "how many edits from
// here?" for any point, so a walk from the start can take, at each point, the first move of its preferred order that
// stays on a shortest path: one search, and a tie-break is an order of moves.
import {alignBudget, alignMaxDistance, alignTableCells} from '../constants.js'

/** One step of an alignment: an item both sequences keep, or one only `before` or only `after` has, by its index. */
export type AlignStep = {op: 'same'; before: number; after: number} | {op: 'removed'; before: number} | {op: 'added'; after: number}

/** How much work an alignment may do before it gives up on a shortest one (`Alignment.minimal`). */
export interface AlignLimits {
  /** Upper bound on edit distance × items compared, the work the search may do. Defaults to `alignBudget`. */
  budget?: number
  /** Upper bound on the edit distance searched. Defaults to `alignMaxDistance`. */
  maxDistance?: number
}

/**
 * Which of several equally short alignments to keep. `reading` (the default) reads from the start, keeping each item
 * as soon as it can and removing before it adds: the longest-common-subsequence order the word diffs read in.
 * `classic` keeps the alignment of Myers' own backtrack, which line diffs read in.
 */
export type AlignTies = 'reading' | 'classic'

/** How `alignSequences` searches: its limits, which of several shortest alignments it keeps, and whether it trims. */
export interface AlignOptions extends AlignLimits {
  /** Which of several equally short alignments to keep (`AlignTies`). Defaults to `reading`. */
  ties?: AlignTies
  /**
   * Keep the items both sequences start and end with first, in linear time, and search only the middle between them:
   * fast for long texts changed in one place. The budget is spent on the middle alone.
   */
  trim?: boolean
}

/** Two sequences aligned (`alignSequences`): every item's step, and whether the alignment is a shortest one. */
export interface Alignment {
  /** Every item of both sequences once, in order: `same` and `removed` steps spell `before`, `same` and `added` `after`. */
  steps: AlignStep[]
  /** False when the limits stopped the search and the changed middle reads as replaced whole: removed, then added. */
  minimal: boolean
}

/** The order a walk tries its moves in. */
type MoveOrder = readonly AlignStep['op'][]

/** A walk from the start that keeps, then removes, then adds: the order of a longest common subsequence's walk. */
const readingOrder: MoveOrder = ['same', 'removed', 'added']
/** Myers' backtrack, as a walk: from the end, adding, then removing, before keeping (test/text-diff.test.mjs). */
const classicOrder: MoveOrder = ['added', 'removed', 'same']

/**
 * One round of Myers' search: for each diagonal `k` (a point's `i - j`) of the round's parity, the least `i` on it from
 * which the end is at most the round's number of edits away, or -1 when none is. Such points run from there to the
 * diagonal's end, since a step down a diagonal never lengthens the rest of the way.
 */
interface Frontier {
  /** The first diagonal the round holds; it holds every other one from there. */
  low: number
  /** For `low` and every other diagonal after it, the least `i`, or -1. */
  least: Int32Array
}

/** The least `i` on diagonal `k` within a round's edits of the end, or `Infinity` when no point is. */
function leastOn(frontier: Frontier | undefined, k: number): number {
  const offset = k - (frontier?.low ?? k)
  if (!frontier || offset < 0 || offset % 2 !== 0) return Infinity
  const least = frontier.least[offset / 2] ?? -1
  return least < 0 ? Infinity : least
}

/** How far the points of an edit graph are from its end. */
interface Distances {
  /** The start's distance from the end: how many edits the alignment makes. */
  start: number
  /** Whether (i, j) is at most `d` edits from the end. */
  within: (d: number, i: number, j: number) => boolean
}

/**
 * Myers' search, from the end of the edit graph back towards its start: adds rounds to `rounds` (round `d` holding the
 * points at most `d` edits from the end) until one reaches the start, and says whether one did within `limit` edits.
 */
function search(a: Int32Array, b: Int32Array, limit: number, rounds: Frontier[]): boolean {
  const n = a.length
  const m = b.length
  const end = n - m
  for (let round = rounds.length; round <= limit; round++) {
    // The diagonals a round reaches share its parity and lie within the graph, from -m to n.
    const low = Math.max(end - round, -m + ((end - round + m) & 1))
    const high = Math.min(end + round, n - ((n - end - round) & 1))
    const least = new Int32Array(Math.max(0, (high - low) / 2 + 1)).fill(-1)
    const previous = rounds[round - 1]
    for (let k = low; k <= high; k += 2) {
      // A point (i, j) needs 0 <= i <= n and 0 <= j = i - k <= m.
      const first = Math.max(0, k)
      const last = Math.min(n, m + k)
      let i = round === 0 ? n : leastOn(rounds[round - 2], k)
      // A removal from (i, j) steps to (i + 1, j), on diagonal k + 1; an addition to (i, j + 1), on k - 1.
      const removal = Math.max(leastOn(previous, k + 1) - 1, first)
      if (removal + 1 <= n && removal - k <= m) i = Math.min(i, removal)
      const addition = Math.max(leastOn(previous, k - 1), first)
      if (addition - k + 1 <= m && addition <= n) i = Math.min(i, addition)
      if (i > last) continue
      while (i > 0 && i - k > 0 && a[i - 1] === b[i - k - 1]) i--
      least[(k - low) / 2] = i
    }
    rounds.push({low, least})
    if (leastOn(rounds[round], 0) === 0) return true
  }
  return false
}

/** The distances a search that reached the start found. */
const searchedDistances = (rounds: readonly Frontier[]): Distances => ({
  start: rounds.length - 1,
  within: (d, i, j) => d >= 0 && leastOn(rounds[d], i - j) <= i,
})

/** Every point's distance from the end, in a table: how many items the sequences from it on keep in common. */
function tableDistances(a: Int32Array, b: Int32Array): Distances {
  const n = a.length
  const m = b.length
  const width = m + 1
  const common = new Uint32Array((n + 1) * width)
  const at = (i: number, j: number) => common[i * width + j] ?? 0
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) common[i * width + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
  }
  const distance = (i: number, j: number) => n - i + (m - j) - 2 * at(i, j)
  return {start: distance(0, 0), within: (d, i, j) => distance(i, j) <= d}
}

/**
 * How far each point of the edit graph of `a` and `b`, neither empty, is from its end, or `undefined` when its start is
 * more than `limit` edits away. Myers' search costs about `n + m` a round, the table of every point `n × m` in all: it
 * searches while that is cheaper, then fills the table when it is no larger than `alignTableCells`, else searches on.
 */
function distances(a: Int32Array, b: Int32Array, limit: number): Distances | undefined {
  const cells = a.length * b.length
  const cheaper = Math.min(limit, Math.floor(cells / (a.length + b.length)))
  const rounds: Frontier[] = []
  if (search(a, b, cheaper, rounds)) return searchedDistances(rounds)
  if (cheaper === limit) return undefined
  if (cells <= alignTableCells) {
    const table = tableDistances(a, b)
    return table.start <= limit ? table : undefined
  }
  return search(a, b, limit, rounds) ? searchedDistances(rounds) : undefined
}

/**
 * The steps along a shortest path from the start of the edit graph to its end, at each point taking the first move of
 * `order` that stays on one.
 */
function walk(a: Int32Array, b: Int32Array, far: Distances, order: MoveOrder): AlignStep[] {
  const n = a.length
  const m = b.length
  const steps: AlignStep[] = []
  let i = 0
  let j = 0
  let left = far.start
  const stays: Record<AlignStep['op'], () => boolean> = {
    same: () => i < n && j < m && a[i] === b[j],
    removed: () => i < n && far.within(left - 1, i + 1, j),
    added: () => j < m && far.within(left - 1, i, j + 1),
  }
  while (i < n || j < m) {
    const op = order.find(move => stays[move]())
    if (op === 'same') steps.push({op, before: i++, after: j++})
    else if (op === 'removed') steps.push({op, before: i++})
    else if (op === 'added') steps.push({op, after: j++})
    else throw new Error('alignSequences: no move stays on a shortest path')
    if (op !== 'same') left--
  }
  return steps
}

/** A step of the reversed sequences at its place in the sequences themselves, `n` and `m` long. */
function mirrored(step: AlignStep, n: number, m: number): AlignStep {
  if (step.op === 'same') return {op: 'same', before: n - 1 - step.before, after: m - 1 - step.after}
  if (step.op === 'removed') return {op: 'removed', before: n - 1 - step.before}
  return {op: 'added', after: m - 1 - step.after}
}

/** A shortest alignment of two sequences of ids, in the tie-break's order, or `undefined` past `limit` edits. */
function align(a: Int32Array, b: Int32Array, limit: number, ties: AlignTies): AlignStep[] | undefined {
  if (ties === 'reading') {
    const far = distances(a, b, limit)
    return far && walk(a, b, far, readingOrder)
  }
  // The classic order is a walk from the end: the walk of the reversed sequences, turned back round.
  const reversedA = a.toReversed()
  const reversedB = b.toReversed()
  const far = distances(reversedA, reversedB, limit)
  return far && walk(reversedA, reversedB, far, classicOrder).map(step => mirrored(step, a.length, b.length)).toReversed()
}

/** A step of a middle at its place in the whole sequences, `start` items in. */
function shifted(step: AlignStep, start: number): AlignStep {
  if (step.op === 'same') return {op: 'same', before: step.before + start, after: step.after + start}
  if (step.op === 'removed') return {op: 'removed', before: step.before + start}
  return {op: 'added', after: step.after + start}
}

/**
 * Aligns two sequences: the items both keep, in order, and the ones only `before` or only `after` has, by index, in
 * reading order. Items are equal when `key` gives them the same string (by default, the item as a string). The
 * alignment is a shortest one (Myers' algorithm, in memory the square of the edit distance), the tie-break choosing
 * among several (`ties`), unless the limits stop the search: then the changed middle reads as removed whole, then
 * added whole, and `minimal` is false.
 */
export function alignSequences<T>(
  before: readonly T[],
  after: readonly T[],
  key: (item: T) => string = String,
  options: AlignOptions = {},
): Alignment {
  const ids = new Map<string, number>()
  const encode = (items: readonly T[]) =>
    Int32Array.from(items, item => {
      const text = key(item)
      let id = ids.get(text)
      if (id === undefined) ids.set(text, (id = ids.size))
      return id
    })
  const a = encode(before)
  const b = encode(after)
  let start = 0
  let endA = a.length
  let endB = b.length
  if (options.trim) {
    while (start < endA && start < endB && a[start] === b[start]) start++
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
      endA--
      endB--
    }
  }
  const middleA = a.subarray(start, endA)
  const middleB = b.subarray(start, endB)
  // With one side of the middle empty, there is only one alignment: the other side's items, removed or added.
  const searched = middleA.length > 0 && middleB.length > 0
  const span = middleA.length + middleB.length
  const limit = Math.min(options.maxDistance ?? alignMaxDistance, Math.floor((options.budget ?? alignBudget) / Math.max(1, span)), span)
  const middle = searched ? align(middleA, middleB, limit, options.ties ?? 'reading') : undefined
  const steps: AlignStep[] = []
  for (let index = 0; index < start; index++) steps.push({op: 'same', before: index, after: index})
  if (middle) {
    for (const step of middle) steps.push(shifted(step, start))
  } else {
    for (let index = start; index < endA; index++) steps.push({op: 'removed', before: index})
    for (let index = start; index < endB; index++) steps.push({op: 'added', after: index})
  }
  for (let index = 0; index < a.length - endA; index++) steps.push({op: 'same', before: endA + index, after: endB + index})
  return {steps, minimal: middle !== undefined || !searched}
}

/**
 * Steps with each run of changes (the steps between two `same` ones) reordered to its removals, then its additions:
 * the conventional reading order of a line diff.
 */
export function removalsFirst(steps: readonly AlignStep[]): AlignStep[] {
  const result: AlignStep[] = []
  let removed: AlignStep[] = []
  let added: AlignStep[] = []
  const flush = () => {
    result.push(...removed, ...added)
    removed = []
    added = []
  }
  for (const step of steps) {
    if (step.op === 'removed') removed.push(step)
    else if (step.op === 'added') added.push(step)
    else {
      flush()
      result.push(step)
    }
  }
  flush()
  return result
}
