// The view across a switch between the Changes scope and All: the stage keeps the scale it drew, and a card the person
// was looking at stays where it was on screen while the rest move to the new layout around it (`morphLayout`).
import {useCallback, useLayoutEffect, useRef, useState, type RefObject} from 'react'
import type {HeldScale} from '@githubnext/projections-renderer-kit'
import {cameraHoldMs, cameraLeastMovePx} from './constants.js'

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

/** Each card's box on screen, by its job's row ID. */
function cardBoxes(canvas: HTMLElement): Map<string, DOMRect> {
  const boxes = new Map<string, DOMRect>()
  for (const node of canvas.querySelectorAll<HTMLElement>('[data-gha-node]')) {
    const id = node.dataset.ghaNode
    if (id !== undefined && getComputedStyle(node).visibility !== 'hidden') boxes.set(id, node.getBoundingClientRect())
  }
  return boxes
}

/** How much of a box shows in the view, CSS px². */
const shownArea = (box: DOMRect, view: DOMRect) =>
  Math.max(0, Math.min(box.right, view.right) - Math.max(box.left, view.left)) *
  Math.max(0, Math.min(box.bottom, view.bottom) - Math.max(box.top, view.top))

/** Where `drawing` is laid out in `stage`'s view, CSS px: its offset less the scroll, so no transform moves it. */
function placedIn(drawing: HTMLElement, stage: HTMLElement): {x: number; y: number} {
  return {x: drawing.offsetLeft - stage.scrollLeft, y: drawing.offsetTop - stage.scrollTop}
}

/** The drawing as the switch began: each card's box and the canvas's, on screen. */
interface Seen {
  cards: Map<string, DOMRect>
  canvas: DOMRect
}

/** How far the drawing is offset from where the stage lays it out, CSS px, as a scope switch lands. */
export interface CameraOffset {
  x: number
  y: number
}

/**
 * Keeps a card the person was looking at where it was on screen across a scope switch, as the graph canvas does, while
 * the rest move around it. As the switch begins (`switching`) it notes where every card and the canvas are; once the
 * new scope's layout is drawn (`laidScope` changes), it scrolls so the card both layouts draw that showed most of
 * itself in the view is where the new layout puts it under where it was. The cards start their move where the old layout
 * put them (`morphLayout`), so the drawing is drawn `offset` away from where the stage lays it out, by how far the
 * scroll moved the canvas: draw it at `offset` times `1 - mix` of the cards' own move (`ViewMorphing.mix`), so the kept
 * card stays put on the cards' own clock, and add the offset to how far they travel (`travel`), which times the move.
 * While the drawing is offset (`morphing`, until at most `cameraHoldMs`), later commits whose fit or padding move it in
 * the stage are scrolled back. Under reduced motion it only scrolls. `keep` tells the stage the view was placed.
 */
export function useKeptView(
  scroller: RefObject<HTMLElement | null>,
  canvas: RefObject<HTMLElement | null>,
  view: {switching: boolean; laidScope: string; morphing: boolean; reducedMotion: boolean},
  keep: () => void,
): {offset: CameraOffset | undefined; travel: () => number} {
  const {switching, laidScope, morphing, reducedMotion} = view
  const before = useRef<Seen>(undefined)
  const landed = useRef(laidScope)
  const [offset, setOffset] = useState<CameraOffset>()
  // Until the cards' move ends: where the drawing is laid out in the stage, and when the switch landed.
  const held = useRef<{x: number; y: number; at: number; moved: boolean}>(undefined)
  const travelled = useRef(0)
  useLayoutEffect(() => {
    if (switching && canvas.current && !before.current) {
      before.current = {cards: cardBoxes(canvas.current), canvas: canvas.current.getBoundingClientRect()}
    }
    // A switch taken back before it landed (`useLaidOutScope`) lands nowhere: what it noted is the next one's to note.
    if (!switching && landed.current === laidScope) before.current = undefined
  }, [switching, laidScope, canvas])
  useLayoutEffect(() => {
    const hold = held.current
    const element = scroller.current
    const drawing = canvas.current
    if (!hold || !element || !drawing) return
    hold.moved ||= morphing
    // Its offset is drawn only while the cards move, so it needn't be cleared here: the next landing replaces it.
    if ((hold.moved && !morphing) || performance.now() - hold.at > cameraHoldMs) {
      held.current = undefined
      travelled.current = 0
      return
    }
    const at = placedIn(drawing, element)
    if (Math.max(Math.abs(at.x - hold.x), Math.abs(at.y - hold.y)) < cameraLeastMovePx) return
    element.scrollBy({left: at.x - hold.x, top: at.y - hold.y, behavior: 'instant'})
    keep()
  })
  useLayoutEffect(() => {
    if (landed.current === laidScope) return
    landed.current = laidScope
    const was = before.current
    before.current = undefined
    setOffset(undefined)
    travelled.current = 0
    const element = scroller.current
    const drawing = canvas.current
    if (!was || !element || !drawing) return
    // Drawn now at rest in the new layout: the cards' own move starts in a later effect.
    const now = cardBoxes(drawing)
    const viewport = element.getBoundingClientRect()
    // The card both layouts draw that shows most of itself in the view: the one the person was most likely reading.
    const kept = [...was.cards]
      .filter(([id, box]) => now.has(id) && shownArea(box, viewport) > 0)
      .toSorted(([, a], [, b]) => shownArea(b, viewport) - shownArea(a, viewport))[0]
    const box = kept && now.get(kept[0])
    if (kept && box) element.scrollBy({left: box.left - kept[1].left, top: box.top - kept[1].top, behavior: 'instant'})
    keep()
    if (reducedMotion) return
    const after = drawing.getBoundingClientRect()
    const shift = {x: was.canvas.left - after.left, y: was.canvas.top - after.top}
    held.current = {...placedIn(drawing, element), at: performance.now(), moved: false}
    if (Math.max(Math.abs(shift.x), Math.abs(shift.y)) < cameraLeastMovePx) return
    travelled.current = Math.hypot(shift.x, shift.y)
    setOffset(shift)
  }, [laidScope, scroller, canvas, keep, reducedMotion])
  return {offset, travel: useCallback(() => travelled.current, [])}
}
