import {useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject} from 'react'
import {keptViewStyle, useHeldScale, useKeptView, useViewMorph, type RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import type {DiDiff} from './diff-model.js'
import {morphPicture, pictureTravel, sampleRoute, type DiPicture} from './scope-morph.js'

type Props = RendererProps<typeof accepts>

/** Which scope a diff is drawn in, Changes or All, and whether its cards are moving from the other's layout. */
export interface ScopeHold {
  scope: string
  /** The scale the stage holds while the cards move (`StageZoomOptions.hold`), if any. */
  held: ReturnType<typeof useHeldScale>
  morphing: boolean
  setMorphing: (morphing: boolean) => void
}

/** The scale a switch between Changes and All holds while its cards move (the kit's `useHeldScale`). */
export function useScopeHold(scope: Props['scope'], drawnScale: number, fit: number): ScopeHold {
  const key = scope ? 'changes' : 'all'
  const [morphing, setMorphing] = useState(false)
  const held = useHeldScale(key, drawnScale, fit, {switching: false, moving: morphing})
  return {scope: key, held, morphing, setMorphing}
}

/** What `useScopeMove` needs from the view: its stage, its new layout and how it is drawn. */
export interface ScopeMoveView {
  scroller: RefObject<HTMLElement | null>
  /** The stage's `keep`, telling it the view was placed. */
  keep: () => void
  scale: number
  target: DiPicture
  diff: DiDiff
  reducedMotion: Props['reducedMotion']
  /** The document the layout comes from: a switch moves the cards only within one. */
  document: unknown
}

/**
 * The picture to draw as a switch between Changes and All moves the cards, frames and arrows from one layout to the
 * other (`morphPicture`), the card in view kept where it was (the kit's `useKeptView`), with the canvas's ref and style.
 */
export function useScopeMove(
  hold: ScopeHold,
  view: ScopeMoveView,
): {picture: DiPicture; canvas: RefObject<SVGSVGElement | null>; style: CSSProperties} {
  const {scroller, keep, scale, target, diff, reducedMotion, document} = view
  const canvas = useRef<SVGSVGElement>(null)
  const camera = useKeptView(
    scroller,
    canvas,
    {switching: false, laidScope: hold.scope, morphing: hold.morphing, reducedMotion, cards: 'data-unit-id'},
    keep,
  )
  const ends = useMemo(() => new Map(diff.links.map(link => [link.key, {from: link.fromId, to: link.toId}])), [diff])
  const morph = useViewMorph(target, hold.scope, (from, to, mix) => morphPicture(from, to, mix, ends, sampleRoute), {
    reducedMotion,
    // As far as the farthest card travels, or the drawing itself does, whichever is farther.
    travel: (from, to) => Math.max(pictureTravel(from, to) * scale, camera.travel()),
    document,
  })
  if (hold.morphing !== morph.moving) hold.setMorphing(morph.moving)
  return {picture: morph.frame, canvas, style: keptViewStyle(camera.offset, morph)}
}

/** What only the new layout draws, faded in as a scope switch moves to it (`DiPicture.arriving`); the rest as it is. */
export function Arriving({presence, children}: {presence: number | undefined; children: ReactNode}) {
  if (presence === undefined) return children
  return <g opacity={presence}>{children}</g>
}
