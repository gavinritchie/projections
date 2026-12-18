import assert from 'node:assert/strict'
import {test} from 'node:test'
import {jumpedItems} from '../dist/src/checks/frame/scope-switch.js'

const viewport = {width: 800, height: 600}
/** A recording of one item at each of `ys` in turn. */
const path = (ys, item = 'row') => ys.map((y, index) => ({ms: index * 16, items: {[item]: [10, y, 200, 30]}}))

test('an item drawn part-way along its path in two frames moves; one drawn only at its ends jumps', () => {
  assert.deepEqual(jumpedItems(path([100, 100, 160, 260, 300, 300]), viewport), [])
  assert.deepEqual(jumpedItems(path([100, 100, 100, 300, 300]), viewport), [{item: 'row', px: 200}])
  // One frame part-way isn't a move: a single frame at once drawn between and then the rest.
  assert.deepEqual(jumpedItems(path([100, 200, 300, 300]), viewport), [{item: 'row', px: 200}])
})

test('only items in view at either end that move at least a few pixels are read', () => {
  assert.deepEqual(jumpedItems(path([100, 104]), viewport), [], 'a nudge is no move')
  assert.deepEqual(jumpedItems(path([900, 1400]), viewport), [], 'out of view at both ends')
  assert.deepEqual(jumpedItems(path([500, 900]), viewport), [{item: 'row', px: 400}], 'leaving the view')
})

test('an item only one end draws arrives or leaves, which is not a jump', () => {
  const frames = [
    {ms: 0, items: {kept: [0, 0, 10, 10]}},
    {ms: 16, items: {kept: [0, 0, 10, 10], added: [0, 40, 10, 10]}},
  ]
  assert.deepEqual(jumpedItems(frames, viewport), [])
})

test('an item drawn at its new place for a frame, then back where it was before it moves there, jumps', () => {
  assert.deepEqual(jumpedItems(path([100, 300, 100, 160, 260, 300]), viewport), [{item: 'row', px: 200}])
})
