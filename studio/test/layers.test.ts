import { expect, it } from 'vitest'
import { changedRanges, validLayers, type Layer } from '../shared/layers'
import { layerSpans } from '../src/timeline/Layers'
const a: Layer = {
  id: 'a',
  start: 2,
  end: 12,
  kind: 'caption',
  text: 'First',
  size: 17,
  color: '#ffffff',
  x: 100,
  y: 150,
  font: 'Arial',
}
const assets = { fonts: {}, art: {} }
it('checks layer IDs, time bounds, colors and local artwork references', () => {
  expect(validLayers([a], 12, assets)).toBe(true)
  for (const bad of [
    [a, a],
    [{ ...a, start: 12 }],
    [{ ...a, end: 13 }],
    [{ ...a, color: 'blue' }],
    [{ ...a, asset: '../foo' }],
    [{ ...a, size: NaN }],
  ])
    expect(validLayers(bad, 12, assets)).toBe(false)
})
it('updates both sides of a move and the old range of a deleted title', () => {
  expect(changedRanges([a], [a])).toEqual([])
  expect(changedRanges([a], [])).toEqual([{ start: 2, end: 12 }])
  expect(changedRanges([a], [{ ...a, start: 14, end: 20 }])).toEqual([
    { start: 2, end: 12 },
    { start: 14, end: 20 },
  ])
  expect(changedRanges([a], [{ ...a, start: 5, end: 15 }])).toEqual([{ start: 2, end: 15 }])
})
it('keeps source lettering attached through trims, splits and ripple deletes', () => {
  expect(
    layerSpans(
      [a],
      [
        { start: 1, end: 4 },
        { start: 6, end: 7 },
        { start: 7, end: 14 },
      ],
    ),
  ).toEqual([{ l: a, from: 1, to: 9 }])
  expect(layerSpans([a], [{ start: 12, end: 17 }])).toEqual([])
})

it('splits a timed layer without restarting its artwork on the right side', async () => {
  const { splitLayer } = await import('../shared/layers')
  const [left, right] = splitLayer({ ...a, offset: 3 }, 7, 'new')
  expect(left.end).toBe(7)
  expect(right).toEqual({ ...a, id: 'new', start: 7, offset: 8 })
  expect(splitLayer(a, a.end, 'ignored')).toEqual([a])
})
it('rejects invalid transforms and animations', () => {
  for (const bad of [
    { rotation: NaN },
    { opacity: 110 },
    { offset: -1 },
    { animation: 'unknown' },
    { inFrames: 0 },
    { tracking: Infinity },
  ])
    expect(validLayers([{ ...a, ...bad } as Layer], 12, assets)).toBe(false)
})
