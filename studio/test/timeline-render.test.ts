import { expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { timeline } from '../server/timeline'
it('reopens a cut, rejects stale writes and exports just the retained source frames', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-cut-'))
  try {
    const src = path.join(dir, 'source.mp4')
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=160x240:rate=24000/1001',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=220',
      '-t',
      '2.002',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      src,
    ])
    const tl = timeline(dir, dir, 'example', 'source.mp4')
    const { info, project } = await tl.prepare()
    expect(info.frames).toBe(48)
    expect(project.revision).toBe(0)
    expect(await tl.render(0)).toBe(fs.realpathSync(src))
    const clips = [
      { start: 1, end: 10 },
      { start: 10, end: 14 },
      { start: 30, end: 45 },
    ]
    const saved = tl.save(0, clips, 'user')
    expect(tl.save(0, project.clips, 'agent')).toBeNull()
    expect(tl.load()).toEqual(saved)
    expect((await timeline(dir, dir, 'example', 'source.mp4').prepare()).project.clips).toEqual(clips)
    expect(await tl.render(0)).toBeNull()
    const out = await tl.render(1)
    const {
      streams: [v, a],
    } = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', out!], { encoding: 'utf8' }))
    expect(+v.nb_frames).toBe(28)
    expect(Math.abs(+a.duration - +v.duration)).toBeLessThan(0.002)
    expect(fs.existsSync(src)).toBe(true)
    expect(tl.load().clips).toEqual(clips)
    const layers = [
      {
        id: 'test',
        kind: 'caption' as const,
        start: 1,
        end: 9,
        text: 'Test',
        font: 'Arial',
        size: 28,
        x: 80,
        y: 120,
        color: '#ffffff',
      },
    ]
    expect(tl.save(1, clips, 'user', layers)?.revision).toBe(2)
    expect(timeline(dir, dir, 'example', 'source.mp4').load().layers).toEqual(layers)
    expect(tl.save(1, clips, 'agent', [])).toBeNull()
    expect(tl.save(2, clips, 'agent')?.layers).toEqual(layers)
    const rendered = await tl.render(3)
    const frame = (f: string, n: number) =>
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-i',
        f,
        '-vf',
        `select=eq(n\\,${n}),format=gray`,
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-',
      ])
    const diff = (n: number) => {
      const old = frame(out!, n),
        now = frame(rendered!, n)
      return now.reduce((sum, v, i) => sum + Math.abs(v - old[i]), 0)
    }
    expect(diff(3)).toBeGreaterThan(diff(20) + 5000)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}, 20000)
