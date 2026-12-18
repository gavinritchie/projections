// A switch between the Changes scope and All, moved: the cards from where the old scope's layout put them to where the
// new one does, the arrows' routes with them, and what only the new layout draws fading in, on the kit's view change
// clock (`useViewMorph`).
import {arrivalPresence, morphRoute, type GraphLayout} from '@githubnext/projections-renderer-kit'

/** A layout moving to another: the layout drawn, and how present each card and arrow only it draws is (0 to 1). */
export interface MovingLayout {
  layout: GraphLayout
  arriving: ReadonlyMap<string, number>
}

/** A layout at rest: everything it draws fully present. */
export const restingLayout = (layout: GraphLayout): MovingLayout => ({layout, arriving: new Map()})

const mixed = (a: number, b: number, mix: number) => a + (b - a) * mix

/**
 * The frame `mix` (0 to 1) of the way from `from` to `to`: a card both draw moves between its centres, an arrow both
 * draw morphs its route (`morphRoute`), and a card or arrow only `to` draws stands where `to` puts it, fading in
 * (`arrivalPresence`). The rest of `to` (its size, its groups) is drawn at once.
 */
export function morphLayout(from: MovingLayout, to: MovingLayout, mix: number): MovingLayout {
  const was = from.layout,
    now = to.layout
  const arriving = new Map<string, number>()
  const points = new Map(
    [...now.points].map(([id, point]) => {
      const old = was.points.get(id)
      if (!old) arriving.set(id, arrivalPresence(mix, false))
      return [id, old ? {x: mixed(old.x, point.x, mix), y: mixed(old.y, point.y, mix)} : point]
    }),
  )
  const routes = new Map(
    [...now.routes].map(([key, route]) => {
      const old = was.routes.get(key)
      if (!old) arriving.set(key, arrivalPresence(mix, false))
      return [key, old ? morphRoute(old, route, mix) : route]
    }),
  )
  return {layout: {...now, points, routes}, arriving}
}

/** How far the farthest card both layouts draw moves from one to the other, layout units. */
export function layoutTravel(from: MovingLayout, to: MovingLayout): number {
  let farthest = 0
  for (const [id, point] of to.layout.points) {
    const old = from.layout.points.get(id)
    if (old) farthest = Math.max(farthest, Math.hypot(point.x - old.x, point.y - old.y))
  }
  return farthest
}
