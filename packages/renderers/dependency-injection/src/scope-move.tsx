import {useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject} from 'react'
import {keptViewStyle, useHeldScale, useKeptView, useViewMorph, type RendererProps} from '@githubnext/projections-renderer-kit/react'
import type {accepts} from './accepts.js'
import type {DiDiff} from './diff-model.js'
import {morphPicture, pictureTravel, sampleRoute, stageHold, type DiPicture, type HeldScale} from './scope-morph.js'

type Props = RendererProps<typeof accepts>

/** Which scope a diff is drawn in, Changes or All, and whether its cards are moving from the other's layout. */
export interface ScopeHold {
  scope: string
  /** The scale the stage holds (`StageZoomOptions.hold`): while the cards move, else the view's own, if any. */
  hold: HeldScale | undefined
  morphing: boolean
  setMorphing: (morphing: boolean) => void
}

/**
 * The scale the stage holds: a switch between Changes and All's while its cards move (the kit's `useHeldScale`), else
 * `earlier`, the view's own (a module opened), unless a switch has held the scale since (`stageHold`).
 */
export function useScopeHold(scope: Props['scope'], drawnScale: number, fit: number, earlier?: HeldScale): ScopeHold {
  const key = scope ? 'changes' : 'all'
  const [morphing, setMorphing] = useState(false)
  const held = useHeldScale(key, drawnScale, fit, {switching: false, moving: morphing})
  const [superseded, setSuperseded] = useState<unknown>()
  if (held && earlier && superseded !== earlier.key) setSuperseded(earlier.key)
  return {scope: key, hold: stageHold(held, earlier, superseded), morphing, setMorphing}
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
 * other (`morphPicture`), the card in view kept where it was (the kit's `useKeptView`), with the canvas's ref and style:
 * while it moves, the canvas draws past its bounds.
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
  const style = keptViewStyle(camera.offset, morph)
  // The picture is drawn in the new layout's bounds, so while it moves a card on its way from a wider or taller layout
  // is drawn past them: shown there rather than clipped, until it arrives.
  return {picture: morph.frame, canvas, style: morph.moving ? {...style, overflow: 'visible'} : style}
}

/** What only the new layout draws, faded in as a scope switch moves to it (`DiPicture.arriving`); the rest as it is. */
export function Arriving({presence, children}: {presence: number | undefined; children: ReactNode}) {
  if (presence === undefined) return children
  return <g opacity={presence}>{children}</g>
}

/**
 * `links` drawn by `draw`, those a scope switch brings in (`arriving`, by key) drawn again by it in a layer of their own,
 * as present as they are, so an arriving arrow's raised shaft and origin fade in with it.
 */
export function ArrivingLinks<Link extends {key: string}>({
  links,
  arriving,
  draw,
}: {
  links: readonly Link[]
  arriving: ReadonlyMap<string, number>
  draw: (links: readonly Link[]) => ReactNode
}) {
  const coming = links.filter(link => arriving.has(link.key))
  if (!coming.length) return draw(links)
  const presence = Math.min(...coming.map(link => arriving.get(link.key) ?? 1))
  return (
    <>
      {draw(links.filter(link => !arriving.has(link.key)))}
      <g opacity={presence}>{draw(coming)}</g>
    </>
  )
}
