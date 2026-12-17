// Integer source frames. Every interval includes its first frame and excludes its last.
export type Clip = { start: number; end: number }
export type MediaInfo = {
  frames: number
  fps: number
  rate: string
  width: number
  height: number
  audio: boolean
  tiles: number
}
export type Project = {
  layers?: import('./layers').Layer[]
  version: 1
  source: string
  id: string
  key: string
  revision: number
  clips: Clip[]
  updated: string
  by: string
}
export const duration = (clips: Clip[]) => clips.reduce((t, c) => t + c.end - c.start, 0)
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(x, b))
export function layout(clips: Clip[]) {
  let t = 0
  return clips.map((c, i) => {
    const from = t
    t += c.end - c.start
    return { ...c, i, from, to: t }
  })
}
export function locate(clips: Clip[], frame: number) {
  const rows = layout(clips)
  const c = rows.find((r) => frame < r.to) || rows[rows.length - 1]
  return { ...c, source: clamp(c.start + frame - c.from, c.start, c.end - 1) }
}
export function valid(clips: Clip[], frames: number) {
  return (
    Array.isArray(clips) &&
    clips.length > 0 &&
    clips.length <= 500 &&
    clips.every(
      (c, i) =>
        c &&
        Number.isSafeInteger(c.start) &&
        Number.isSafeInteger(c.end) &&
        c.start >= 0 &&
        c.end <= frames &&
        c.end > c.start,
    ) &&
    // any order, but no source frame plays twice
    [...clips].sort((a, b) => a.start - b.start).every((c, i, s) => !i || s[i - 1].end <= c.start)
  )
}
export function split(clips: Clip[], frame: number) {
  const c = locate(clips, frame)
  if (frame <= c.from || frame >= c.to) return clips
  return [
    ...clips.slice(0, c.i),
    { start: c.start, end: c.source },
    { start: c.source, end: c.end },
    ...clips.slice(c.i + 1),
  ]
}
export function ripple(clips: Clip[], a: number, b: number) {
  if (b <= a || a < 0 || b > duration(clips) || b - a === duration(clips)) return clips
  const out: Clip[] = []
  for (const { start, end, from, to } of layout(clips)) {
    if (to <= a || from >= b) out.push({ start, end })
    else {
      if (from < a) out.push({ start, end: start + a - from })
      if (to > b) out.push({ start: end - (to - b), end })
    }
  }
  return out
}
export function trim(clips: Clip[], i: number, edge: 'start' | 'end', delta: number, frames: number) {
  const c = clips[i],
    others = clips.filter((_, j) => j !== i)
  // a trim stops at the nearest other clip in the source, wherever that clip sits in the cut (no frame plays twice)
  const v =
    edge === 'start'
      ? clamp(c.start + delta, Math.max(0, ...others.filter((o) => o.end <= c.start).map((o) => o.end)), c.end - 1)
      : clamp(c.end + delta, c.start + 1, Math.min(frames, ...others.filter((o) => o.start >= c.end).map((o) => o.start)))
  return v === c[edge] ? clips : clips.map((x, j) => (j === i ? { ...c, [edge]: v } : x))
}

/** Move clip `from` so it plays at position `to` in the cut. */
export function move(clips: Clip[], from: number, to: number) {
  to = clamp(to, 0, clips.length - 1)
  if (from === to || from < 0 || from >= clips.length) return clips
  const out = clips.filter((_, j) => j !== from)
  out.splice(to, 0, clips[from])
  return out
}
/** The clips still play in source order (the fast export path). */
export const inOrder = (clips: Clip[]) => clips.every((c, i) => !i || clips[i - 1].end <= c.start)

/** No source gap is ever filled implicitly. */
export function join(clips: Clip[], index: number) {
  if (index < 1 || index >= clips.length || clips[index - 1].end !== clips[index].start) return clips
  return [...clips.slice(0, index - 1), { start: clips[index - 1].start, end: clips[index].end }, ...clips.slice(index + 1)]
}
export function coalesce(clips: Clip[]) {
  const spans: Clip[] = []
  for (const c of clips) {
    const prev = spans.at(-1)
    if (prev?.end === c.start) prev.end = c.end
    else spans.push({ ...c })
  }
  return spans
}
