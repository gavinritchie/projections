import {test} from 'node:test'
import assert from 'node:assert/strict'
import {morphPicture, pictureTravel} from '../node_modules/.cache/test/scope-morph.js'

// A scope switch moves the diff from one layout to the other: cards, frames, arrows and bounds on one clock.

const unit = (id, x, y) => ({id, x, y, width: 200, height: 60})
const route = (start, end) => ({d: `M${start.x} ${start.y} L${end.x} ${end.y}`, start, base: end, end})
/** Samples a straight route at its two ends and middle, as the browser would along its length. */
const sample = ({start, base}) => [start, {x: (start.x + base.x) / 2, y: (start.y + base.y) / 2}, base]
const picture = (units, routes = {}, frames = []) => ({
  units,
  routes: new Map(Object.entries(routes)),
  frames,
  bounds: {x: 0, y: 0, width: 1000, height: 800},
  arriving: new Map(),
})

test('a card both layouts draw moves, and an arrow both draw moves through its points with it', () => {
  const from = picture([unit('api', 100, 100), unit('db', 100, 300)], {'api>db': route({x: 100, y: 130}, {x: 100, y: 270})})
  const to = picture([unit('api', 300, 100), unit('db', 300, 500)], {'api>db': route({x: 300, y: 130}, {x: 300, y: 470})})
  const half = morphPicture(from, to, 0.5, new Map([['api>db', {from: 'api', to: 'db'}]]), sample)
  assert.deepEqual(
    half.units.map(({id, x, y}) => [id, x, y]),
    [
      ['api', 200, 100],
      ['db', 200, 400],
    ],
  )
  const moved = half.routes.get('api>db')
  assert.deepEqual(
    [moved.start, moved.base],
    [
      {x: 200, y: 130},
      {x: 200, y: 370},
    ],
  )
  assert.match(moved.d, /^M200\.00 130\.00 L200\.00 250\.00 L200\.00 370\.00$/u)
  assert.equal(pictureTravel(from, to), Math.hypot(200, 200))
})

test('a card and an arrow only the new layout draws fade in, the arrow on the cards it joins while they move', () => {
  const from = picture([unit('api', 100, 100)])
  const to = picture([unit('api', 100, 300), unit('cache', 400, 300)], {'api>cache': route({x: 200, y: 300}, {x: 300, y: 300})}, [
    {module: 'Shop', x: 0, y: 200, width: 600, height: 200},
  ])
  const half = morphPicture(from, to, 0.5, new Map([['api>cache', {from: 'api', to: 'cache'}]]), sample)
  assert.ok(half.arriving.get('cache') < 1)
  assert.ok(half.arriving.get('api>cache') < 1)
  assert.ok(half.arriving.has('frame:Shop'))
  // Its source is still on its way down, 100 above where it goes: the arrow leaves from where it is.
  assert.deepEqual(half.routes.get('api>cache').start, {x: 200, y: 200})
  assert.equal(morphPicture(from, to, 1, new Map(), sample).arriving.get('cache'), 1)
})

test("the old picture is drawn in the new one's bounds, where it sat in its own", async () => {
  const {rebased} = await import('../node_modules/.cache/test/scope-morph.js')
  const from = {
    ...picture([unit('api', 100, 100)], {'api>db': route({x: 100, y: 130}, {x: 100, y: 270})}),
    bounds: {x: 40, y: 60, width: 600, height: 400},
  }
  const moved = rebased(from, {x: -60, y: 10, width: 900, height: 700}, sample)
  assert.deepEqual(
    moved.units.map(({x, y}) => [x, y]),
    [[0, 50]],
  )
  assert.deepEqual(moved.routes.get('api>db').start, {x: 0, y: 80})
  assert.equal(moved.bounds.x, -60)
})

test('an arrow whose ends change faces is drawn again with its cards rather than moved through them', () => {
  // The cycle that put db below api is broken: db moves above it, so the arrow leaves api's top for db's bottom.
  const from = picture([unit('api', 100, 100), unit('db', 100, 300)], {'api>db': route({x: 100, y: 130}, {x: 100, y: 270})})
  const to = picture([unit('api', 100, 300), unit('db', 100, 100)], {'api>db': route({x: 100, y: 270}, {x: 100, y: 130})})
  const half = morphPicture(from, to, 0.5, new Map([['api>db', {from: 'api', to: 'db'}]]), sample)
  assert.ok(half.arriving.get('api>db') < 1)
  // Its source is halfway down, 100 above where it goes: the arrow leaves from its top there, not from inside it.
  assert.deepEqual(half.routes.get('api>db').start, {x: 100, y: 170})
})
