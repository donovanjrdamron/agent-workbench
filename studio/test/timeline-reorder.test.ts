import { expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { timeline } from '../server/timeline'
// Each source frame is a flat grey whose level is its frame number, so the export's order can be read back exactly.
const levels = (file: string) => {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'crop=8:8:0:0,extractplanes=y,scale=1:1', '-f', 'rawvideo', '-'])
  return [...raw].map((v) => Math.round(v / 5))
}
it('exports clips in the order they were moved to, with text staying on its own frames', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-reorder-'))
  try {
    const src = path.join(dir, 'source.mp4')
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=black:size=64x64:rate=24,geq=lum=N*5:cb=128:cr=128', '-f', 'lavfi', '-i', 'sine=frequency=220', '-t', '2', '-c:v', 'libx264', '-crf', '0', '-pix_fmt', 'yuv420p', '-c:a', 'aac', src])
    const tl = timeline(dir, dir, 'example', 'source.mp4')
    const { info } = await tl.prepare()
    expect(info.frames).toBe(48)
    expect(levels(src)).toEqual(Array.from({ length: 48 }, (_, i) => i))
    const clips = [
      { start: 30, end: 40 },
      { start: 0, end: 6 },
      { start: 6, end: 12 },
    ]
    tl.save(0, clips, 'user')
    const out = await tl.render(1)
    const want = [...Array.from({ length: 10 }, (_, i) => 30 + i), ...Array.from({ length: 12 }, (_, i) => i)]
    expect(levels(out!)).toEqual(want)
    const {
      streams: [, a],
      format,
    } = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', out!], { encoding: 'utf8' }))
    expect(Math.abs(+a.duration - 22 / 24)).toBeLessThan(0.03)
    expect(+format.duration).toBeGreaterThan(0.9)
    const layers = [{ id: 't', kind: 'caption' as const, start: 32, end: 36, text: 'Hi', font: 'Arial', size: 14, x: 40, y: 50, color: '#ffffff' }]
    tl.save(1, clips, 'user', layers)
    const captioned = await tl.render(2)
    expect(levels(captioned!)).toEqual(want)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}, 60000)
