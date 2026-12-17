import { changedRanges, validLayers, type Layer, type Assets } from '../shared/layers'
import { overlayStream } from './layers'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { coalesce, inOrder, valid, duration, type Clip, type MediaInfo, type Project } from '../shared/timeline'
const run = promisify(execFile)
const busy = new Map<string, Promise<void>>()
async function once(file: string, work: () => Promise<void>) {
  if (fs.existsSync(file)) return
  if (!busy.has(file))
    busy.set(
      file,
      work().finally(() => busy.delete(file)),
    )
  return busy.get(file)!
}
const read = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8'))
function write(f: string, obj: unknown) {
  const temp = f + '.tmp'
  fs.writeFileSync(temp, JSON.stringify(obj, null, 2) + '\n')
  fs.renameSync(temp, f)
}
const ff = (args: string[]) => run('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args], { timeout: 600000 })
export function timeline(root: string, dir: string, id: string, source: string) {
  const file = fs.realpathSync(path.resolve(root, source))
  if (!file.startsWith(fs.realpathSync(root) + path.sep) || !/\.(mp4|m4v|mov|webm)$/i.test(file))
    throw Error('Invalid board video')
  const st = fs.statSync(file)
  const key = crypto
    .createHash('sha256')
    .update(JSON.stringify([id, source, st.size, st.mtimeMs]))
    .digest('hex')
    .slice(0, 24)
  const folder = path.join(dir, 'timelines', key)
  fs.mkdirSync(folder, { recursive: true })
  const project = path.join(folder, 'project.json'),
    meta = path.join(folder, 'media.json')
  const layered =
    fs.existsSync(path.join(folder, 'layers.json')) &&
    fs.existsSync(path.join(folder, 'clean-preview.mp4')) &&
    fs.existsSync(path.join(folder, 'clean.mp4')) &&
    fs.existsSync(path.join(folder, 'assets.json'))
  const assets: Assets = layered ? read(path.join(folder, 'assets.json')) : { fonts: {}, art: {} }
  const load = (): Project => {
    const p: Project = read(project)
    if (layered) p.layers ??= read(path.join(folder, 'layers.json'))
    return p
  }
  async function prepare() {
    await once(meta, async () => {
      const { stdout } = await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file])
      const { streams, format } = JSON.parse(stdout)
      const v = streams.find((s: any) => s.codec_type === 'video')
      if (!v) throw Error('No video track')
      const [num, den] = v.r_frame_rate.split('/').map(Number),
        fps = num / den
      const seconds = Number(v.duration || format.duration)
      const frames = Number(v.nb_frames) || Math.round(seconds * fps)
      if (!(fps >= 1 && fps <= 120 && frames > 0 && seconds > 0 && seconds <= 600) || Math.abs(frames - seconds * fps) > 1.5)
        throw Error('Use a constant-frame-rate reel of up to 10 minutes.')
      const tiles = Math.min(400, Math.ceil(seconds * 2))
      const info: MediaInfo = {
        frames,
        fps,
        rate: v.r_frame_rate,
        width: v.width,
        height: v.height,
        tiles,
        audio: streams.some((s: any) => s.codec_type === 'audio'),
      }
      const temp = path.join(folder, 'making.mp4')
      await ff([
        '-i',
        file,
        '-map',
        '0:v:0',
        '-an',
        '-vf',
        'scale=720:960:force_original_aspect_ratio=decrease:force_divisible_by=2',
        '-c:v',
        'libx264',
        '-threads',
        '4',
        '-preset',
        'veryfast',
        '-crf',
        '19',
        '-pix_fmt',
        'yuv420p',
        '-g',
        '8',
        '-bf',
        '0',
        '-movflags',
        '+faststart',
        temp,
      ])
      fs.renameSync(temp, path.join(folder, 'preview.mp4'))
      await ff([
        '-i',
        path.join(folder, 'preview.mp4'),
        '-vf',
        `fps=${tiles}/${frames}*${fps}:round=up,scale=80:100:force_original_aspect_ratio=increase,crop=80:100,tile=20x${Math.ceil(tiles / 20)}`,
        '-frames:v',
        '1',
        '-q:v',
        '3',
        path.join(folder, 'strip.jpg'),
      ])
      if (info.audio)
        await ff(['-i', file, '-vn', '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', path.join(folder, 'audio.wav')])
      write(meta, info)
    })
    const info: MediaInfo = read(meta)
    if (!fs.existsSync(project))
      write(project, {
        version: 1,
        source,
        id,
        key,
        revision: 0,
        clips: [{ start: 0, end: info.frames }],
        updated: new Date().toISOString(),
        by: 'import',
      })
    return { project: load(), info, assets, layered }
  }
  function save(rev: number, clips: Clip[], by: string, layers?: Layer[]) {
    const prior = load()
    if (prior.revision !== rev) return null
    if (!valid(clips, read(meta).frames)) throw Error('Invalid source frame range')
    if (layers !== undefined && !validLayers(layers, read(meta).frames, assets)) throw Error('Invalid layer')
    const next: Project = {
      ...prior,
      ...(layers === undefined ? {} : { layers }),
      revision: rev + 1,
      clips: clips.map(({ start, end }) => ({ start, end })),
      updated: new Date().toISOString(),
      by: by === 'agent' ? 'agent' : 'user',
    }
    fs.appendFileSync(path.join(folder, 'history.jsonl'), JSON.stringify(prior) + '\n')
    write(project, next)
    return next
  }
  async function render(rev: number) {
    const p = load(),
      m: MediaInfo = read(meta)
    if (p.revision !== rev) return null
    p.clips = coalesce(p.clips)
    // Preserve the exact source when the only edits were splitting or joining an MP4.
    const ranges = changedRanges(layered ? read(path.join(folder, 'layers.json')) : [], p.layers ?? [])
    const changed = ranges.length > 0
    if (!changed && inOrder(p.clips) && duration(p.clips) === m.frames && /\.mp4$/i.test(file)) return file
    const dest = path.join(folder, 'export-' + rev + '.mp4')
    await once(dest, async () => {
      const tmp = path.join(folder, 'export-' + rev + '.tmp.mp4')
      const keep = p.clips.map((c) => 'between(n,' + c.start + ',' + (c.end - 1) + ')').join('+')
      const overlay = tmp + '.stream',
        full = tmp + '.full.mp4'
      // clips moved out of source order can't be picked with one select: each is cut on its own and joined in order
      const ordered = inOrder(p.clips)
      try {
        const select = ordered ? `select='${keep}',setpts=N/(${m.rate}*TB)` : 'null'
        let video = ['-map', '0:v:0', '-vf', select]
        if (changed) {
          await overlayStream(folder, p.layers ?? [], assets, m, overlay, ranges)
          const when = ranges
            .map((r) => 'between(t,' + (r.start - 0.5) / m.fps + ',' + (r.end - 0.5) / m.fps + ')')
            .join('+')
          const graph = `[1:v][2:v]overlay=shortest=1:format=yuv420[edit];[0:v][edit]overlay=enable='${when}':shortest=1,${select}[out]`
          video.splice(
            0,
            video.length,
            '-i',
            layered ? path.join(folder, 'clean.mp4') : file,
            '-f',
            'image2pipe',
            '-framerate',
            m.rate,
            '-c:v',
            'png',
            '-i',
            overlay,
            '-filter_complex',
            graph,
            '-map',
            '[out]',
          )
        }
        if (!ordered) {
          let src = file
          if (changed) {
            // the text goes over the whole source first, so it stays with its frames wherever they move
            await ff(['-i', file, ...video, '-r', m.rate, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '10', '-pix_fmt', 'yuv420p', full])
            src = full
          }
          // half a frame early, so the seek lands on the clip's first frame and not the one before
          const inputs = p.clips.flatMap((c) => ['-ss', String(Math.max(0, (c.start - 0.5) / m.fps)), '-i', src])
          const graph =
            p.clips.map((c, i) => `[${i + 1}:v:0]trim=end_frame=${c.end - c.start},setpts=PTS-STARTPTS[v${i}]`).join(';') +
            ';' +
            p.clips.map((_, i) => `[v${i}]`).join('') +
            `concat=n=${p.clips.length}:v=1:a=0[vout]`
          video = [...inputs, '-filter_complex', graph, '-map', '[vout]']
        }
        const args = [
          '-i',
          file,
          ...video,
          '-r',
          m.rate,
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '16',
          '-pix_fmt',
          'yuv420p',
        ]
        if (m.audio) {
          // Use sample boundaries so fractional rates never accumulate audio drift.
          const samples = (f: number) => Math.round((f * 48000) / m.fps)
          const full = duration(p.clips)
          const graph = p.clips
            .map(
              (c, i) =>
                `[0:a:0]aresample=48000,apad=whole_len=${samples(c.end)},atrim=start_sample=${samples(c.start)}:end_sample=${samples(c.end)},asetpts=PTS-STARTPTS[a${i}]`,
            )
            .join(';')
          args.push(
            '-filter_complex',
            graph +
              ';' +
              p.clips.map((_, i) => '[a' + i + ']').join('') +
              `concat=n=${p.clips.length}:v=0:a=1,apad,atrim=end_sample=${samples(full)}[mix]`,
            '-map',
            '[mix]',
            '-c:a',
            'aac',
            '-b:a',
            '256k',
          )
        }
        await ff([...args, '-movflags', '+faststart', tmp])
        const { stdout } = await run('ffprobe', [
          '-v',
          'error',
          '-select_streams',
          'v:0',
          '-show_entries',
          'stream=nb_frames',
          '-of',
          'csv=p=0',
          tmp,
        ])
        if (Number(stdout.trim()) !== duration(p.clips)) throw Error('Frame count mismatch on export')
        fs.renameSync(tmp, dest)
      } finally {
        for (const f of [tmp, overlay, full]) fs.rmSync(f, { force: true })
      }
    })
    return dest
  }
  return { prepare, folder, key, save, render, load }
}
