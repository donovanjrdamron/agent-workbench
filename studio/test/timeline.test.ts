import { describe, it, expect } from 'vitest'
import { duration, split, ripple, trim, valid, locate, type Clip } from '../shared/timeline'
const original = [{ start: 0, end: 100 }]
const frames = (clips: Clip[]) => clips.flatMap((c) => Array.from({ length: c.end - c.start }, (_, i) => c.start + i))
describe('Timeline source frame mapping', () => {
  it('splits without losing frames or introducing zero-length clips', () => {
    const list = split(original, 50)
    expect(frames(list)).toEqual(frames(original))
    for (const edge of [0, 50, 100]) expect(split(list, edge)).toBe(list)
    expect(locate(list, 50).i).toBe(1)
  })
  it('ripple delete maps playhead to the first retained source frame', () => {
    const cut = ripple(split(split(original, 20), 30), 20, 30)
    expect(duration(cut)).toBe(90)
    expect(locate(cut, 20).source).toBe(30)
    expect(locate(cut, 90).source).toBe(99)
    expect(ripple(cut, 0, 90)).toBe(cut)
  })
  it('respects adjacent media when extending an edge', () => {
    const cut = ripple(original, 20, 40)
    expect(trim(cut, 0, 'end', 99, 100)[0].end).toBe(40)
    expect(trim(cut, 1, 'start', -99, 100)[1].start).toBe(20)
    expect(trim(cut, 1, 'end', -100, 100)[1].end).toBe(41)
    expect(trim(cut, 0, 'start', -1, 100)).toBe(cut)
  })
  it('rejects overlap, reverse ranges, non-integers, and empty projects', () => {
    for (const c of [
      [],
      [{ start: 1, end: 0 }],
      [{ start: 0.2, end: 3 }],
      [{ start: 0, end: 101 }],
      [...original, ...original],
    ])
      expect(valid(c, 100)).toBe(false)
  })
  it('agrees with array slicing across multiple edits and gaps', () => {
    const list = split(ripple(split(original, 40), 15, 24), 65)
    for (let i = 0; i < 85; i += 3)
      for (let j = i + 1; j <= 90; j += 8) {
        const cut = ripple(list, i, j)
        expect(valid(cut, 100)).toBe(true)
        expect(frames(cut)).toEqual(frames(list).filter((_, k) => k < i || k >= j))
      }
  })
})

import { join, coalesce } from '../shared/timeline'
it('joins adjacent clips without reintroducing a removed section', () => {
  const clips = split(ripple(original, 20, 40), 10)
  expect(join(clips, 2)).toBe(clips)
  expect(join(clips, 1)).toEqual(coalesce(clips))
  expect(clips[0].end).toBe(10)
})

import { peaksOf, peakBetween } from '../src/timeline/engine'
describe('Source waveform', () => {
  it('shows right-only audio and preserves pauses at a non-integer samples per millisecond rate', () => {
    const channels = [new Float32Array(441), new Float32Array(441)]
    channels[0][44] = -0.5
    channels[1][440] = -1
    const peaks = peaksOf({
      numberOfChannels: 2, length: 441, sampleRate: 44100,
      getChannelData: (i: number) => channels[i],
    } as AudioBuffer)
    expect(Array.from(peaks)).toEqual([0.5, 0, 0, 0, 0, 0, 0, 0, 0, 1])
    expect(peakBetween(peaks, 0.001, 0.009)).toBe(0)
    expect(peakBetween(peaks, 0.009, 0.01)).toBe(1)
    expect(peakBetween(peaks, 0, 0.01)).toBe(1)
  })
})

import { move, inOrder, trim as trimClip, valid as validClips } from '../shared/timeline'
describe('Moving clips', () => {
  const cut = [{ start: 0, end: 10 }, { start: 20, end: 30 }, { start: 40, end: 50 }]
  it('puts a clip anywhere in the cut and keeps it valid', () => {
    const m = move(cut, 2, 0)
    expect(m).toEqual([{ start: 40, end: 50 }, { start: 0, end: 10 }, { start: 20, end: 30 }])
    expect(validClips(m, 100)).toBe(true)
    expect(inOrder(m)).toBe(false)
    expect(move(cut, 1, 1)).toBe(cut)
  })
  it('stops a moved clip trimming into footage another clip uses', () => {
    const m = move(cut, 2, 0)
    expect(trimClip(m, 0, 'start', -30, 100)[0].start).toBe(30)
    expect(trimClip(m, 0, 'end', 30, 100)[0].end).toBe(80)
    expect(trimClip(m, 1, 'end', 30, 100)[1].end).toBe(20)
  })
})
