export type Layer = {
  id: string
  kind: 'caption' | 'title' | 'graphic'
  start: number
  end: number
  text: string
  x: number
  y: number
  size: number
  font: string
  color: string
  asset?: string
  hidden?: boolean
  offset?: number
  rotation?: number
  opacity?: number
  tracking?: number
  leading?: number
  bold?: boolean
  italic?: boolean
  align?: 'left' | 'center' | 'right'
  shadow?: boolean
  stroke?: number
  background?: boolean
  animation?: 'original' | 'none' | 'pop' | 'fade' | 'write' | 'rise'
  inFrames?: number
}
export type Art = {
  x: number
  y: number
  w: number
  h: number
  size: number
  font: string
  text: string
  color: string
  angle?: number
  write?: number
  paper: boolean
  frames: ([string, number, number, number, number] | null)[]
}
export type Assets = { art: Record<string, Art>; fonts: Record<string, string> }
export type Box = { id: string; x: number; y: number; w: number; h: number }
export function validLayers(list: Layer[], frames: number, assets: Assets) {
  const ids = new Set()
  return (
    Array.isArray(list) &&
    list.length <= 1500 &&
    list.every((l) => {
      if (!l || typeof l.id !== 'string' || !/^[-\w]{1,64}$/.test(l.id) || ids.has(l.id)) return false
      ids.add(l.id)
      return (
        ['caption', 'title', 'graphic'].includes(l.kind) &&
        (l.offset === undefined || (Number.isInteger(l.offset) && l.offset >= 0)) &&
        Number.isInteger(l.start) &&
        Number.isInteger(l.end) &&
        l.start >= 0 &&
        l.end <= frames &&
        l.end > l.start &&
        typeof l.text === 'string' &&
        l.text.length <= 500 &&
        typeof l.color === 'string' &&
        /^#[0-9a-f]{6}$/i.test(l.color) &&
        [l.x, l.y, l.size].every(Number.isFinite) &&
        Math.abs(l.x) <= 10000 &&
        Math.abs(l.y) <= 10000 &&
        l.size >= 8 &&
        l.size <= 600 &&
        typeof l.font === 'string' &&
        (['Arial', 'Georgia', 'Impact'].includes(l.font) || Object.hasOwn(assets.fonts, l.font)) &&
        (l.asset === undefined || (typeof l.asset === 'string' && Object.hasOwn(assets.art, l.asset))) &&
        [l.hidden, l.bold, l.italic, l.shadow, l.background].every((v) => v === undefined || typeof v === 'boolean') &&
        [l.rotation, l.opacity, l.tracking, l.leading, l.stroke, l.inFrames].every(
          (v) => v === undefined || Number.isFinite(v),
        ) &&
        Math.abs(l.rotation ?? 0) <= 360 &&
        (l.opacity ?? 100) >= 0 &&
        (l.opacity ?? 100) <= 100 &&
        Math.abs(l.tracking ?? 0) <= 100 &&
        (l.leading ?? 100) >= 50 &&
        (l.leading ?? 100) <= 250 &&
        (l.stroke ?? 0) >= 0 &&
        (l.stroke ?? 0) <= 50 &&
        (l.inFrames ?? 1) >= 1 &&
        (l.inFrames ?? 1) <= 240 &&
        (l.align === undefined || ['left', 'center', 'right'].includes(l.align)) &&
        (l.animation === undefined || ['original', 'none', 'pop', 'fade', 'write', 'rise'].includes(l.animation))
      )
    })
  )
}
// This function also runs in a headless canvas during MP4 export. Keep it self-contained.
export function paint(
  ctx: CanvasRenderingContext2D,
  layers: Layer[],
  art: Assets['art'],
  images: Record<string, HTMLImageElement>,
  frame: number,
) {
  const boxes: Box[] = []
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  for (const l of layers) {
    if (l.hidden || l.start > frame || l.end <= frame) continue
    const a = l.asset ? art[l.asset] : undefined
    const age = frame - l.start + (l.offset ?? 0)
    ctx.save()
    ctx.translate(l.x, l.y)
    ctx.globalAlpha = (l.opacity ?? 100) / 100
    ctx.rotate(((l.rotation ?? 0) * Math.PI) / 180)
    const original = !l.animation || l.animation === 'original'
    const mode = original ? (a?.write ? 'write' : 'pop') : l.animation
    const progress = Math.min(1, (age + 1) / (l.inFrames ?? (a?.write || 7)))
    const size = l.size
    if (mode === 'fade') ctx.globalAlpha *= progress
    if (mode === 'rise') {
      ctx.globalAlpha *= progress
      ctx.translate(0, size * (1 - progress) ** 2)
    }
    const useArt =
      a &&
      l.text === a.text &&
      l.font === a.font &&
      (!a.paper || l.color === a.color) &&
      !l.bold &&
      !l.italic &&
      !l.tracking &&
      !l.stroke &&
      !l.background &&
      l.shadow !== false
    if (useArt) {
      const cell = a.frames[original ? Math.min(age, a.frames.length - 1) : Math.floor(a.frames.length * 0.6)],
        s = size / a.size
      if (!original && mode === 'pop') {
        const k = 1 - 0.15 * (1 - progress) ** 3
        ctx.scale(k, k)
      }
      if (!original && mode === 'write') {
        ctx.beginPath()
        ctx.rect((-a.w * s) / 2, (-a.h * s) / 2, a.w * s * progress, a.h * s)
        ctx.clip()
      }
      if (cell && images[cell[0]]?.naturalWidth) {
        const [file, x, y, w, h] = cell
        let img: CanvasImageSource = images[file]
        if (l.color !== a.color && !a.paper) {
          const tint = document.createElement('canvas')
          tint.width = w
          tint.height = h
          const g = tint.getContext('2d')!
          g.drawImage(img, 0, 0)
          g.globalCompositeOperation = 'source-in'
          g.fillStyle = l.color
          g.fillRect(0, 0, w, h)
          img = tint
        }
        ctx.drawImage(img, (x - a.x) * s, (y - a.y) * s, w * s, h * s)
      }
      boxes.push({ id: l.id, x: l.x - (a.w * s) / 2, y: l.y - (a.h * s) / 2, w: a.w * s, h: a.h * s })
    } else {
      const cap = l.kind === 'caption',
        lines = l.text.split('\n'),
        line = (size * (l.leading ?? 100)) / 100
      ctx.font = (l.italic ? 'italic ' : '') + (l.bold ? 'bold ' : '') + size + 'px "' + l.font + '"'
      ctx.letterSpacing = (l.tracking ?? (cap ? -0.053 * size : 0)) + 'px'
      ctx.wordSpacing = (cap ? 0.077 * size : 0) + 'px'
      ctx.textAlign = l.align ?? 'center'
      const v = mode === 'pop' ? Math.max(0, 1 - age / (l.inFrames ?? 3)) ** 3 : 0,
        k = 1 - 0.065 * v
      const width = Math.max(28, ...lines.map((t) => ctx.measureText(t).width)),
        w = width + size * 0.28,
        h = line * (lines.length - 1) + size * 1.12
      const x = l.align === 'left' ? -width / 2 : l.align === 'right' ? width / 2 : 0
      ctx.rotate(((a?.angle ?? 0) * Math.PI) / 180)
      ctx.translate(0, size * 0.108 * v)
      ctx.scale(k, k * (cap ? 0.91 : 1))
      if (mode === 'write') {
        ctx.beginPath()
        ctx.rect(-w / 2, -h, w * progress, h * 2)
        ctx.clip()
      }
      if (l.shadow !== false) {
        ctx.shadowColor = l.y >= ctx.canvas.height * 0.74 ? '#000b' : '#0006'
        ctx.shadowBlur = size * 0.14
        ctx.shadowOffsetY = size * 0.031
      }
      if (a?.paper || l.background) {
        ctx.fillStyle = a?.paper ? '#fff' : '#000c'
        ctx.fillRect(-w / 2, -h / 2, w, h)
        ctx.shadowColor = 'transparent'
      }
      ctx.fillStyle = l.color
      for (let i = 0; i < lines.length; i++) {
        const m = ctx.measureText(lines[i]),
          y = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2 + (i - (lines.length - 1) / 2) * line
        if (l.stroke) {
          ctx.strokeStyle = '#111'
          ctx.lineWidth = l.stroke * 2
          ctx.lineJoin = 'round'
          ctx.strokeText(lines[i], x, y)
        }
        ctx.fillText(lines[i], x, y)
      }
      boxes.push({ id: l.id, x: l.x - w / 2, y: l.y - h / 2, w, h })
    }
    ctx.restore()
  }
  return boxes
}

// A move or deletion must replace the old frame range as well as the new one.
export function changedRanges(before: Layer[], after: Layer[]) {
  const intervals = [...before, ...after]
    .filter((l, i) => {
      const other = (i < before.length ? after : before).find((x) => x.id === l.id)
      return JSON.stringify(l) !== JSON.stringify(other)
    })
    .sort((a, b) => a.start - b.start)
  const out: { start: number; end: number }[] = []
  for (const { start, end } of intervals) {
    const last = out.at(-1)
    if (last && start <= last.end) last.end = Math.max(last.end, end)
    else out.push({ start, end })
  }
  if (!out.length && before.some((v, i) => after[i]?.id !== v.id))
    return [{ start: 0, end: Math.max(...before.map((l) => l.end)) }]
  return out
}

export function splitLayer(l: Layer, at: number, id: string): Layer[] {
  if (at <= l.start || at >= l.end) return [l]
  return [
    { ...l, end: at },
    { ...l, id, start: at, offset: (l.offset ?? 0) + at - l.start },
  ]
}
