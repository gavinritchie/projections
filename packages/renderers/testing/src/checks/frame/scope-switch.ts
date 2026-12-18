// The check that a switch between the Changes scope and All moves the picture from one view to the other, rather than
// drawing the new view at once: every item both views draw in view passes through frames between where it was and
// where it goes.
import {changeContext, presentComparison, scopeRows} from '@githubnext/projections-renderer-sdk/presentation'
import type {FilterPayload} from '@githubnext/projections-renderer-sdk/protocol'
import {Skip, limit, primaryMode, until, type Checks} from '../support.js'
import type {CheckDriver} from '../catalog.js'
import type {MotionFrame} from '../../types.js'
import {motionBetween, motionBetweenFrames, motionFrame, motionLeastMovePx, motionWatchMs, namedItems} from '../../constants.js'

const changesOnly: FilterPayload = {query: '', changesOnly: true, ids: null, scope: null}
const everything: FilterPayload = {query: '', changesOnly: false, ids: null, scope: null}

type Box = readonly [number, number, number, number]

/** An item that jumped: its key and how far it went, CSS px. */
export interface Jump {
  /** The item, by its recording key (`MotionFrame.items`). */
  item: string
  /** How far its corner moved, CSS px. */
  px: number
}

const inView = (box: Box, viewport: {width: number; height: number}) =>
  box[0] + box[2] > 0 && box[0] < viewport.width && box[1] + box[3] > 0 && box[1] < viewport.height

/**
 * The items a recorded view change (`frames`, its first drawn before the change and its last once it rests) moves
 * without moving through the frames between: each both ends draw, in `viewport` at either end, whose corner moves at
 * least `motionLeastMovePx`, and that fewer than `motionBetweenFrames` frames draw part-way along its longer axis
 * (`motionBetween` of the way), or that a frame draws where it goes before a later one draws it back where it was.
 * Farthest first.
 */
export function jumpedItems(frames: readonly MotionFrame[], viewport: {width: number; height: number}): Jump[] {
  const first = frames[0]?.items ?? {}
  const last = frames.at(-1)?.items ?? {}
  const jumps: Jump[] = []
  for (const [item, was] of Object.entries(first)) {
    const now = last[item]
    if (!now || !(inView(was, viewport) || inView(now, viewport))) continue
    const [dx, dy] = [now[0] - was[0], now[1] - was[1]]
    const px = Math.hypot(dx, dy)
    if (Math.max(Math.abs(dx), Math.abs(dy)) < motionLeastMovePx) continue
    const axis = Math.abs(dx) >= Math.abs(dy) ? 0 : 1
    const shares = frames.flatMap(frame => {
      const box = frame.items[item]
      return box ? [(box[axis] - was[axis]) / (now[axis] - was[axis])] : []
    })
    const between = shares.filter(share => share > motionBetween.from && share < motionBetween.to).length
    // Drawn where it goes, then back where it was: the new view shown at rest for a frame before the move draws it.
    const arrived = shares.findIndex(share => share >= motionBetween.to)
    const flashes = arrived >= 0 && shares.slice(arrived).some(share => share <= motionBetween.from)
    if (between < motionBetweenFrames || flashes) jumps.push({item, px: Math.round(px)})
  }
  return jumps.toSorted((a, b) => b.px - a.px)
}

/** Records one switch to `filter`: the frames from the one before it until the new view has rested. */
async function recordSwitch(driver: CheckDriver & {filter: NonNullable<CheckDriver['filter']>}, filter: FilterPayload) {
  await driver.measure('motionStart')
  await driver.filter(filter)
  // A scope laid out in the background is drawn busy until it arrives; the change starts then.
  await until(async () => !(await driver.measure<{waiting: boolean}>('frameState')).waiting, driver)
  await driver.sleep(motionWatchMs)
  return driver.measure<{frames: MotionFrame[]; viewport: {width: number; height: number}}>('motionRead')
}

export const scopeSwitchChecks: Pick<Checks, 'scope-switch'> = {
  async 'scope-switch'(driver, subject, {modes}) {
    if (subject.mode !== 'comparison') throw new Skip('A single extraction has no Changes scope.')
    const {filter} = driver
    if (!filter) throw new Skip("The driver can't send the host's scope after a presentation opens.")
    const presented = presentComparison(subject.before, subject.after, subject.comparison)
    const {changes} = changeContext(scopeRows(presented), {before: subject.before, after: subject.after})
    if (!changes.size) throw new Skip('The comparison has no changes, so the Changes scope and All draw the same.')
    const loaded = await driver.load(subject, {progress: 1, ...motionFrame, ...primaryMode(subject, modes), filter: changesOnly})
    if (!loaded.capabilities?.changesScope) {
      throw new Skip('The renderer ignores the Changes scope (no `changesScope`), so switching it changes nothing.')
    }
    await driver.measure('settle')
    const failures: string[] = []
    for (const [where, to] of [
      ['from the Changes scope to All', everything],
      ['from All to the Changes scope', changesOnly],
    ] as const) {
      const {frames, viewport} = await recordSwitch({...driver, filter}, to)
      const jumps = jumpedItems(frames, viewport)
      if (!jumps.length) continue
      const items = jumps
        .slice(0, namedItems)
        .map(({item, px}) => `${item} (${px} px)`)
        .join(', ')
      failures.push(
        `Switching ${where}, ${jumps.length} ${jumps.length === 1 ? 'item jumps' : 'items jump'} to the new view's place in one frame rather than moving there: ${items}${jumps.length > namedItems ? ', …' : ''}. ` +
          "Lists folded with the kit (useFolds, DataTable, useMassFolds) glide on their own; a picture the renderer lays out itself moves with the kit's useScopeMorph or useViewMorph, and one that draws the new scope after the switch's render holds the glide until then with useScopeLanding.",
      )
      if (failures.length >= limit) break
    }
    return failures
  },
}
