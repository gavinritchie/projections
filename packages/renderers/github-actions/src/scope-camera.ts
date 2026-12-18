// The view across a switch between the Changes scope and All: the stage keeps the scale it drew, and the drawing stays
// where it was on screen, while the cards move to the new layout (`morphLayout`).
import {useLayoutEffect, useRef, useState, type RefObject} from 'react'
import {glideFrames, viewChangeDuration, type HeldScale} from '@githubnext/projections-renderer-kit'
import {viewChangeAnimationId} from '@githubnext/projections-renderer-sdk/presentation'
import {cameraLeastMovePx} from './constants.js'

/**
 * The drawn scale to hold while a new scope's layout lands (`StageZoomOptions.hold`): the scale drawn as the switch
 * began, held again as each new fit is measured, until the new layout is drawn and nothing moves (`moving`). Without a
 * switch, undefined, so the view opens as it always has.
 */
export function useHeldScale(
  switching: boolean,
  scopeKey: string,
  drawnScale: number,
  fit: number,
  moving: boolean,
): HeldScale | undefined {
  const [held, setHeld] = useState<{scope: string; scale: number}>()
  if (switching && held?.scope !== scopeKey && drawnScale > 0) setHeld({scope: scopeKey, scale: drawnScale})
  if (held && !switching && !moving && held.scope === scopeKey) setHeld(undefined)
  return held && {key: `${held.scope} ${switching ? 'laying out' : 'laid out'} ${fit}`, scale: held.scale, below: true}
}

/**
 * Keeps the drawing where it was on screen across a scope switch: where the canvas was as the switch began
 * (`switching`), and once the new scope's layout is drawn (`laidScope` changes), the scroll moved so the canvas is there
 * again, and what the scroll can't take (the stage's padding moved it further than it scrolls) glided away from there
 * on the view change clock. The cards start their move where the old layout put them (`morphLayout`), so with the scale
 * held (`useHeldScale`) every card both layouts draw starts where the person saw it. `keep` tells the stage the view
 * was placed (`StageZoom.keep`).
 */
export function useKeptView(
  scroller: RefObject<HTMLElement | null>,
  canvas: RefObject<HTMLElement | null>,
  switching: boolean,
  laidScope: string,
  keep: () => void,
): void {
  const before = useRef<DOMRect>(undefined)
  const landed = useRef(laidScope)
  useLayoutEffect(() => {
    if (switching && canvas.current && !before.current) before.current = canvas.current.getBoundingClientRect()
  }, [switching, canvas])
  useLayoutEffect(() => {
    if (landed.current === laidScope) return
    landed.current = laidScope
    const was = before.current
    before.current = undefined
    const element = scroller.current
    const drawing = canvas.current
    if (!was || !element || !drawing) return
    const now = drawing.getBoundingClientRect()
    element.scrollBy({left: now.left - was.left, top: now.top - was.top, behavior: 'instant'})
    keep()
    const after = drawing.getBoundingClientRect()
    const content = drawing.parentElement
    const offset = {x: was.left - after.left, y: was.top - after.top}
    if (!content || Math.max(Math.abs(offset.x), Math.abs(offset.y)) < cameraLeastMovePx) return
    const duration = viewChangeDuration(Math.hypot(offset.x, offset.y))
    const frames = glideFrames({key: content, offset, arrives: false, opens: false}, duration)
    content.animate(
      frames.map(({offset: at, x, y}) => ({offset: at, transform: `translate(${x}px, ${y}px)`})),
      {duration, id: viewChangeAnimationId, composite: 'add'},
    )
  })
}
