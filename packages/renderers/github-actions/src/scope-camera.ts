// The view across a switch between the Changes scope and All: the stage keeps the scale it drew, and a card the person
// was looking at stays where it was on screen while the rest move to the new layout around it (`morphLayout`).
import {useLayoutEffect, useRef, useState, type RefObject} from 'react'
import {glideFrames, viewChangeDuration, type HeldScale} from '@githubnext/projections-renderer-kit'
import {viewChangeAnimationId} from '@githubnext/projections-renderer-sdk/presentation'
import {startNow} from '@githubnext/projections-renderer-kit/react'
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

/**
 * Keeps a card the person was looking at where it was on screen across a scope switch, as the graph canvas does, while
 * the rest move around it. As the switch begins (`switching`) it notes where every card and the canvas are; once the
 * new scope's layout is drawn (`laidScope` changes), it scrolls so the card both layouts draw that showed most of
 * itself in the view is where the new layout puts it under where it was. The cards start their move where the old layout put
 * them (`morphLayout`), so the drawing is offset by how far the scroll moved the canvas, and that offset glides away on
 * the view change clock, as long as the cards' own move (`viewChangeDuration` of the farthest card's travel): the kept
 * card stays put, and what the scroll couldn't take it moves by. With the scale held (`useHeldScale`), every card both
 * layouts draw starts where the person saw it. `keep` tells the stage the view was placed (`StageZoom.keep`).
 */
export function useKeptView(
  scroller: RefObject<HTMLElement | null>,
  canvas: RefObject<HTMLElement | null>,
  switching: boolean,
  laidScope: string,
  keep: () => void,
): void {
  const before = useRef<Seen>(undefined)
  const landed = useRef(laidScope)
  // While the switch lands: where the drawing is in the stage, unmoved by the glide (layout px less the scroll), and
  // until when it is held there, as the stage's fit and padding catch up with the new layout in later commits.
  const held = useRef<{x: number; y: number; until: number}>(undefined)
  useLayoutEffect(() => {
    const hold = held.current
    const element = scroller.current
    const drawing = canvas.current
    if (!hold || !element || !drawing) return
    if (performance.now() > hold.until) {
      held.current = undefined
      return
    }
    const at = placedIn(drawing, element)
    if (Math.max(Math.abs(at.x - hold.x), Math.abs(at.y - hold.y)) < cameraLeastMovePx) return
    element.scrollBy({left: at.x - hold.x, top: at.y - hold.y, behavior: 'instant'})
    keep()
  })
  useLayoutEffect(() => {
    if (switching && canvas.current && !before.current) {
      before.current = {cards: cardBoxes(canvas.current), canvas: canvas.current.getBoundingClientRect()}
    }
  }, [switching, canvas])
  useLayoutEffect(() => {
    if (landed.current === laidScope) return
    landed.current = laidScope
    const was = before.current
    before.current = undefined
    const element = scroller.current
    const drawing = canvas.current
    const content = drawing?.parentElement
    if (!was || !element || !drawing || !content) return
    // Drawn now at rest in the new layout: the cards' own move starts in a later effect.
    const placed = drawing.getBoundingClientRect()
    const now = cardBoxes(drawing)
    const view = element.getBoundingClientRect()
    // The card both layouts draw that shows most of itself in the view: the one the person was most likely reading.
    const kept = [...was.cards]
      .filter(([id, box]) => now.has(id) && shownArea(box, view) > 0)
      .toSorted(([, a], [, b]) => shownArea(b, view) - shownArea(a, view))[0]
    const box = kept && now.get(kept[0])
    if (kept && box) element.scrollBy({left: box.left - kept[1].left, top: box.top - kept[1].top, behavior: 'instant'})
    keep()
    // The farthest a card travels within the drawing, CSS px, as the cards' move times itself.
    let travel = 0
    for (const [id, old] of was.cards) {
      const moved = now.get(id)
      if (moved) {
        travel = Math.max(
          travel,
          Math.hypot(moved.left - placed.left - (old.left - was.canvas.left), moved.top - placed.top - (old.top - was.canvas.top)),
        )
      }
    }
    const duration = viewChangeDuration(travel)
    held.current = {...placedIn(drawing, element), until: performance.now() + duration}
    const after = drawing.getBoundingClientRect()
    const offset = {x: was.canvas.left - after.left, y: was.canvas.top - after.top}
    if (Math.max(Math.abs(offset.x), Math.abs(offset.y)) < cameraLeastMovePx) return
    const frames = glideFrames({key: content, offset, arrives: false, opens: false}, duration)
    startNow(
      content.animate(
        frames.map(({offset: at, x, y}) => ({offset: at, transform: `translate(${x}px, ${y}px)`})),
        {duration, id: viewChangeAnimationId, composite: 'add'},
      ),
    )
  })
}
