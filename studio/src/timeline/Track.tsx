import { peakBetween } from './engine'
import type { Layer } from '../../shared/layers'
import { useRef, useLayoutEffect, useState, useEffect } from 'react'
import { clamp, duration, layout, locate, move as moveClip, trim, type Clip, type MediaInfo } from '../../shared/timeline'
type Props = {
  spans: { l: Layer; from: number; to: number }[]
  active: string
  updateLayer: (l: Layer, f: number) => void
  jump: (l: Layer, f: number, edit?: boolean) => void
  dragging: { current: boolean }
  clips: Clip[]
  frame: number
  info: MediaInfo
  selected: number
  zoom: number
  expanded: boolean
  peaks: Float32Array
  strip: string
  playing: boolean
  seek: (f: number, i?: number) => void
  commit: (clips: Clip[], frame: number) => void
  preview: (f: number) => void
}
export function Track({
  spans,
  active,
  jump,
  updateLayer,
  dragging,
  clips,
  frame,
  info,
  selected,
  zoom,
  peaks,
  expanded,
  strip,
  playing,
  seek,
  commit,
  preview,
}: Props) {
  const scroll = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null)
  const [height, setHeight] = useState(200),
    [width, setWidth] = useState(0),
    [left, setLeft] = useState(0),
    [image, setImage] = useState<HTMLImageElement>()
  // a trim (diff = frames changed) or a clip being moved (at = where it would land)
  const [drag, setDrag] = useState<{ clips: Clip[]; frame: number; diff: number; at?: number } | null>(null)
  const view = drag?.clips ?? clips,
    rows = layout(view),
    fps = info.fps
  const scale = (Math.max(1, width - 48) / duration(clips)) * zoom
  const ends: number[] = []
  const cues = spans.map((span) => {
    let lane = span.l.kind === 'caption' ? 0 : 1
    while (ends[lane] > span.from) lane++
    ends[lane] = span.to
    return { ...span, lane }
  })
  const pitch = Math.min(28, Math.max(12, Math.floor((height - 112) / Math.max(1, ends.length))))
  const large = expanded && info.audio
  const clipHeight = large ? Math.max(86, Math.min(132, height - 28 - pitch * ends.length)) : 86
  const waveHeight = !info.audio ? 0 : large ? clipHeight - 46 : 21
  const top = Math.max(26 + pitch * ends.length, Math.round((height - clipHeight + 20 + pitch * ends.length) / 2))
  const [shift, setShift] = useState<{ id: string; left: number; width: number }>()
  const skipClick = useRef(false)
  function cueDrag(e: React.PointerEvent, l: Layer, from: number, to: number) {
    e.stopPropagation()
    if (e.button !== 0) return
    const rect = e.currentTarget.getBoundingClientRect()
    const edge =
      rect.width > 16 && e.clientX - rect.left < 5 ? 'start' : rect.width > 16 && rect.right - e.clientX < 5 ? 'end' : 'move'
    skipClick.current = false
    let result: Layer | undefined,
      pos = from
    dragging.current = true
    const move = (ev: PointerEvent) => {
      const px = ev.clientX - e.clientX
      if (!result && Math.abs(px) < 3) return
      const delta = Math.round(px / scale)
      pos = edge === 'end' ? from : clamp(from + delta, 0, edge === 'start' ? to - 1 : duration(clips) - (to - from))
      const right = edge === 'start' ? to : edge === 'end' ? clamp(to + delta, from + 1, duration(clips)) : pos + to - from
      result = {
        ...l,
        start: edge === 'end' ? l.start : locate(clips, pos).source,
        end: edge === 'start' ? l.end : locate(clips, right - 1).source + 1,
      }
      setShift({ id: l.id, left: 24 + pos * scale, width: Math.max(2, (right - pos) * scale - 2) })
    }
    const finish = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      dragging.current = false
      setShift(undefined)
      if (result && ev.type === 'pointerup') {
        skipClick.current = true
        updateLayer(result, pos)
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }
  const x = (drag?.frame ?? frame) * scale + 24
  useLayoutEffect(() => {
    const el = scroll.current!,
      ro = new ResizeObserver(() => {
        setWidth(el.clientWidth)
        setHeight(el.clientHeight)
      })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    const im = new Image()
    im.onload = () => setImage(im)
    im.src = strip
  }, [strip])
  useLayoutEffect(() => {
    const el = scroll.current!
    el.scrollLeft = Math.max(0, x - width / 2)
  }, [zoom, width])
  useLayoutEffect(() => {
    const el = scroll.current!
    if (!drag && (x > el.scrollLeft + width - 9 || x < el.scrollLeft + 6))
      el.scrollLeft = Math.max(0, x - width * (playing ? 0.15 : 0.5))
  }, [frame, playing])
  useLayoutEffect(() => {
    const el = canvas.current!,
      ctx = el.getContext('2d')!,
      ratio = window.devicePixelRatio || 1
    el.width = width * ratio
    el.height = height * ratio
    ctx.scale(ratio, ratio)
    ctx.translate(24 - left, 0)
    const pps = scale * fps
    const step = [1 / fps, 2 / fps, 5 / fps, 0.5, 1, 2, 5, 10, 20, 30, 60, 120].find((s) => s * pps >= 74) ?? 180
    ctx.font = '11px system-ui'
    ctx.fillStyle = '#999'
    for (let j = 0; j <= (duration(view) / fps / step) * 5; j++) {
      const t = (j * step) / 5,
        u = t * pps
      if (u < left - 90 || u > left + width) continue
      if (j % 5 === 0 || ((j % 5) * step * pps) / 5 > (step < 1 ? 61 : 40)) ctx.fillRect(Math.round(u), 5, 1, j % 5 ? 4 : 11)
      if (j % 5 === 0)
        ctx.fillText(
          String(Math.floor(t / 60)).padStart(2, '0') +
            ':' +
            String(Math.floor(t % 60)).padStart(2, '0') +
            (step < 1 ? '.' + String(Math.round((t % 1) * fps)).padStart(2, '0') : ''),
          u + 7,
          15,
        )
    }
    for (const c of rows) {
      const a = c.from * scale,
        b = c.to * scale
      if (b < left - 24 || a > left + width) continue
      ctx.save()
      ctx.beginPath()
      ctx.roundRect(a, top, Math.max(0.5, b - a - 1), clipHeight, 5)
      ctx.clip()
      ctx.fillStyle = '#004e53'
      ctx.fillRect(a, top, b - a, clipHeight)
      if (image)
        for (let i = Math.max(0, Math.floor((left - a - 24) / 40)); a + i * 40 < Math.min(b, left + width); i++) {
          const tile = Math.min(
            info.tiles - 1,
            Math.floor(((c.start + Math.min(c.end - c.start - 1, (i * 40 + 20) / scale)) * info.tiles) / info.frames),
          )
          ctx.drawImage(image, (tile % 20) * 80, Math.floor(tile / 20) * 100, 80, 100, a + i * 40, top + 18, 40, Math.max(50, clipHeight - waveHeight - 18))
        }
      ctx.fillStyle = '#00565a'
      ctx.fillRect(a, top, b - a, 19)
      ctx.fillStyle = '#fff'
      ctx.font = '600 10px Inter Variable, sans-serif'
      if (b - a > 27)
        ctx.fillText(
          String(c.i + 1).padStart(2, '0') + (b - a > 90 ? '    ' + ((c.end - c.start) / fps).toFixed(2) + 's' : ''),
          a + 8,
          top + 13,
        )
      if (waveHeight) {
        const bottom = top + clipHeight
        ctx.fillStyle = '#00494c'
        ctx.fillRect(a, bottom - waveHeight, b - a, waveHeight)
        // Anchor the bars to the clip so panning never resamples the waveform.
        const stride = 2
        const first = Math.max(0, Math.floor((left - 24 - a) / stride))
        for (let j = first; a + j * stride < Math.min(b, left + width); j++) {
          const u = a + j * stride
          const start = c.start / fps + j * stride / pps
          const peak = peakBetween(peaks, start, Math.min(c.end / fps, start + stride / pps))
          if (!peak) continue
          const h = Math.max(1, Math.round(Math.sqrt(Math.min(1, peak)) * (waveHeight - 2)))
          const x = Math.round(u * ratio) / ratio
          const w = stride - (ratio >= 2 ? 0.5 : 1)
          ctx.fillStyle = '#00b6bc'
          ctx.fillRect(x, bottom - h - 1, w, h)
          if (peak >= 0.89125) {
            // A warning at -1 dBFS, including near-full-scale transients.
            ctx.fillStyle = '#ff5949'
            ctx.fillRect(x, bottom - h - 1, w, 2)
          }
        }
      }
      ctx.restore()
    }
  }, [image, peaks, left, width, height, scale, view, clipHeight, waveHeight])
  function pointer(e: React.PointerEvent, i?: number, edge?: 'start' | 'end') {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const el = scroll.current!,
      rect = el.getBoundingClientRect(),
      base = e.clientX
    const at = (x: number) => clamp(Math.round((x - rect.left + el.scrollLeft - 24) / scale), 0, duration(clips))
    dragging.current = true
    let edit: typeof drag = null
    if (!edge) seek(i == null ? at(base) : clamp(at(base), rows[i].from, rows[i].to - 1), i)
    else seek(frame, selected)
    // dragging a clip (not its edges) moves it to another place in the cut; a plain click still just seeks
    const grab = i == null || edge ? 0 : at(base) - rows[i].from
    let moving = false
    const move = (v: PointerEvent) => {
      if (!edge && i != null && (moving || Math.abs(v.clientX - base) > 4)) {
        moving = true
        const others = layout(clips.filter((_, j) => j !== i)),
          len = clips[i].end - clips[i].start,
          mid = at(v.clientX) - grab + len / 2
        const to = others.filter((o) => (o.from + o.to) / 2 < mid).length
        const next = moveClip(clips, i, to)
        edit = { clips: next, frame: layout(next)[to].from, diff: to === i ? 0 : 1, at: to }
        setDrag(edit)
        return
      }
      if (!edge) {
        seek(at(v.clientX))
        return
      }
      const delta = Math.round((v.clientX - base) / scale)
      const next = trim(clips, selected, edge, delta, info.frames),
        row = layout(next)[selected]
      const change = next[selected][edge] - clips[selected][edge]
      edit = { clips: next, frame: edge === 'start' ? row.from : row.to, diff: change }
      setDrag(edit)
      preview(edge === 'start' ? row.start : row.end - 1)
    }
    const finish = (v: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      dragging.current = false
      setDrag(null)
      if (edit && v.type !== 'pointercancel' && edit.diff) commit(edit.clips, edit.at != null || edge === 'start' ? edit.frame : edit.frame - 1)
      else if (edge) seek(frame, selected)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }
  const chosen = drag?.at ?? selected,
    c = drag?.at != null ? undefined : rows[selected]
  return (
    <div className="tl-scroll" ref={scroll} onScroll={(e) => setLeft(e.currentTarget.scrollLeft)}>
      <div
        className="tl-track"
        style={{ width: Math.max(width, 48 + scale * duration(view)) }}
        onPointerDown={(e) => pointer(e)}
      >
        <canvas ref={canvas} style={{ position: 'sticky', left: 0, width, height }} />
        {cues.map(({ l, from, to, lane }) => {
          if (to * scale < left - 24 || from * scale > left + width) return null
          const caption = l.kind === 'caption'
          return (
            <button
              key={l.id + ':' + from}
              className={
                'tl-cue ' +
                (caption ? 'caption ' : 'title ') +
                (active === l.id ? 'selected ' : '') +
                (l.hidden ? 'hidden' : '')
              }
              title={l.text}
              style={{
                left: 24 + from * scale,
                width: Math.max(2, (to - from) * scale - 2),
                top: top - (lane + 1) * pitch,
                height: pitch - 3,
                lineHeight: pitch - 3 + 'px',
                ...(shift?.id === l.id ? { left: shift.left, width: shift.width } : {}),
              }}
              onPointerDown={(e) => cueDrag(e, l, from, to)}
              onClick={() => {
                if (!skipClick.current) jump(l, from)
              }}
              onDoubleClick={() => jump(l, from, true)}
            >
              {l.text}
              {(to - from) * scale > 18 && (
                <>
                  <i />
                  <i />
                </>
              )}
            </button>
          )
        })}
        {rows.map((r) => (
          <div
            key={r.i}
            className={'tl-clip' + (r.i === chosen ? ' chosen' : '') + (drag?.at === r.i ? ' moving' : '')}
            data-index={r.i}
            style={{ top, height: clipHeight, left: 24 + r.from * scale, width: (r.to - r.from) * scale }}
            onPointerDown={(e) => pointer(e, r.i)}
          />
        ))}
        {c &&
          (['start', 'end'] as const).map((edge) => (
            <div
              key={edge}
              className={'tl-handle ' + edge}
              title={'Trim ' + edge}
              style={{ top, height: clipHeight, left: 24 + (edge === 'start' ? c.from : c.to) * scale + (edge === 'start' ? -3 : -5) }}
              onPointerDown={(e) => pointer(e, selected, edge)}
            />
          ))}
        <div className="tl-needle" style={{ left: x }}>
          {drag && drag.at == null && (
            <b>
              {drag.diff > 0 ? '+' : ''}
              {drag.diff}f
            </b>
          )}
        </div>
      </div>
    </div>
  )
}
