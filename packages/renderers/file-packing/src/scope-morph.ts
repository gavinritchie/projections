// A switch between the Changes scope and All, moved: each circle from where the old scope's packing put it to where the
// new one does, the view with them, and the circles only the new packing draws fading in, on the kit's view change
// clock (`useScopeMorph`).
import {arrivalPresence} from '@githubnext/projections-renderer-kit'
import {settle, type Circle} from './transition.js'

/** What a packing draws: its circles and the part of the plane in view, with how large it is drawn. */
export interface PackingView {
  /** The circles, parents before children. */
  circles: Circle[]
  /** The part of the plane in view (its `viewBox`), and how large it is drawn. */
  view: {x: number; y: number; width: number; height: number; scale: number}
}

const mixed = (a: number, b: number, mix: number) => a + (b - a) * mix

/**
 * The frame `mix` (0 to 1) of the way from `from` to `to`: a circle both draw moves and resizes between them, one only
 * `to` draws opens its room where it goes and fades in (`arrivalPresence`), and the view moves between theirs. Between
 * the two, siblings are kept apart and inside their folders (`settle`, as between revisions): two packings each free of
 * overlaps can pass circles through each other on the way, and a circle can stand outside a folder still growing.
 */
export function morphPacking(from: PackingView, to: PackingView, mix: number): PackingView {
  const was = new Map(from.circles.map(circle => [circle.id, circle]))
  const circles = to.circles.map(circle => {
    const old = was.get(circle.id)
    if (!old) return {...circle, r: circle.r * mix, opacity: circle.opacity * arrivalPresence(mix, false)}
    return {
      ...circle,
      x: mixed(old.x, circle.x, mix),
      y: mixed(old.y, circle.y, mix),
      r: mixed(old.r, circle.r, mix),
      opacity: mixed(old.opacity, circle.opacity, mix),
    }
  })
  if (mix > 0 && mix < 1) settle(circles)
  const [a, b] = [from.view, to.view]
  const view = {
    x: mixed(a.x, b.x, mix),
    y: mixed(a.y, b.y, mix),
    width: mixed(a.width, b.width, mix),
    height: mixed(a.height, b.height, mix),
    scale: mixed(a.scale, b.scale, mix),
  }
  return {circles, view}
}

/** How far the farthest circle both packings draw moves from one to the other, in the plane's units at its scale. */
export function packingTravel(from: PackingView, to: PackingView): number {
  const was = new Map(from.circles.map(circle => [circle.id, circle]))
  let farthest = 0
  for (const circle of to.circles) {
    const old = was.get(circle.id)
    if (old) farthest = Math.max(farthest, Math.hypot(circle.x - old.x, circle.y - old.y))
  }
  return farthest * to.view.scale
}
