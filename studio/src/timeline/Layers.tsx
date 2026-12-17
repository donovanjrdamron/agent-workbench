import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { paint, type Assets, type Box, type Layer } from '../../shared/layers'
import { clamp, layout, type Clip, type MediaInfo } from '../../shared/timeline'

type Select = (l: Layer, edit?: boolean) => void
type Update = (l: Layer) => void
export function Overlay({
  api,
  assets,
  info,
  layers,
  source,
  selected,
  pick,
  update,
  fail,
}: {
  api: string
  assets: Assets
  info: MediaInfo
  layers: Layer[]
  source: number
  selected?: string
  pick: Select
  update: Update
  fail: (s: string) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    images = useRef<Record<string, HTMLImageElement>>({})
  const [boxes, setBoxes] = useState<Box[]>([]),
    [version, refresh] = useState(0),
    [move, setMove] = useState<Layer>()
  useEffect(() => {
    let mounted = true
    const fonts = Object.entries(assets.fonts).map(
      ([name, f]) => new FontFace(name, 'url("' + api + 'asset&name=' + f + '")'),
    )
    Promise.all(fonts.map((f) => f.load()))
      .then(() => {
        if (mounted) {
          fonts.forEach((f) => document.fonts.add(f))
          refresh((i) => i + 1)
        }
      })
      .catch(() => fail('Could not load the project fonts.'))
    return () => {
      mounted = false
      fonts.forEach((f) => document.fonts.delete(f))
    }
  }, [assets, api])
  useLayoutEffect(() => {
    const ctx = canvas.current!.getContext('2d')!
    const needed = new Set<string>()
    for (const l of layers) {
      if (!l.asset || l.hidden || source < l.start - 10 || source >= l.end) continue
      const cells = assets.art[l.asset].frames
      for (
        let i = Math.min(cells.length - 1, Math.max(0, source - l.start + (l.offset ?? 0) - 2));
        i <= Math.min(cells.length - 1, source - l.start + (l.offset ?? 0) + 10);
        i++
      ) {
        const f = cells[l.animation && l.animation !== 'original' ? Math.floor(cells.length * 0.6) : i]?.[0]
        if (!f) continue
        needed.add(f)
        if (images.current[f]) continue
        const img = (images.current[f] = new Image())
        img.onload = () => refresh((v) => v + 1)
        img.onerror = () => fail('Could not load a graphic frame.')
        img.src = api + 'asset&name=' + f
      }
    }
    for (const file of Object.keys(images.current)) if (!needed.has(file)) delete images.current[file]
    setBoxes(
      paint(ctx, move ? layers.map((l) => (l.id === move.id ? move : l)) : layers, assets.art, images.current, source),
    )
  }, [source, layers, version, move, assets, api])
  function drag(e: React.PointerEvent, l: Layer, tool = 'move') {
    if (e.button !== 0) return
    e.stopPropagation()
    pick(l)
    const rect = canvas.current!.getBoundingClientRect()
    const cx = rect.left + (l.x * rect.width) / info.width,
      cy = rect.top + (l.y * rect.height) / info.height
    const angle = Math.atan2(e.clientY - cy, e.clientX - cx)
    const distance = Math.max(1, Math.hypot(e.clientY - cy, e.clientX - cx))
    let next: Layer | undefined
    function motion(ev: PointerEvent) {
      if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 2) return
      if (tool === 'rotate') {
        const degrees = (l.rotation ?? 0) + ((Math.atan2(ev.clientY - cy, ev.clientX - cx) - angle) * 180) / Math.PI
        const step = ev.shiftKey ? 15 : 1
        next = { ...l, rotation: ((Math.round(degrees / step) * step + 900) % 360) - 180 }
      } else if (tool === 'resize') {
        next = { ...l, size: clamp(Math.round((l.size * Math.hypot(ev.clientY - cy, ev.clientX - cx)) / distance), 8, 600) }
      } else {
        const snap = (v: number, n: number) =>
          !ev.altKey && Math.abs(v - n / 2) < (5 * info.width) / rect.width ? n / 2 : clamp(Math.round(v), 0, n)
        next = {
          ...l,
          x: snap(l.x + ((ev.clientX - e.clientX) * info.width) / rect.width, info.width),
          y: snap(l.y + ((ev.clientY - e.clientY) * info.height) / rect.height, info.height),
        }
      }
      setMove(next)
    }
    function finish(ev: PointerEvent) {
      window.removeEventListener('pointermove', motion)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      if (next && ev.type === 'pointerup') update(next)
      setMove(undefined)
    }
    window.addEventListener('pointermove', motion)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }
  return (
    <div className="tl-overlay">
      <canvas ref={canvas} width={info.width} height={info.height} />
      {move?.x === info.width / 2 && <i className="tl-center-x" />}
      {move?.y === info.height / 2 && <i className="tl-center-y" />}
      {boxes.map((b) => {
        const l = move?.id === b.id ? move : layers.find((l) => l.id === b.id)
        if (!l) return null
        return (
          <button
            key={b.id}
            aria-label={'Edit ' + l.text}
            className={'tl-hit ' + (selected === l.id ? 'selected' : '')}
            style={{
              transform: 'rotate(' + (l.rotation ?? 0) + 'deg)',
              left: (b.x / info.width) * 100 + '%',
              top: (b.y / info.height) * 100 + '%',
              width: (b.w / info.width) * 100 + '%',
              height: (b.h / info.height) * 100 + '%',
            }}
            onPointerDown={(e) => drag(e, l)}
            onDoubleClick={() => pick(l, true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') pick(l, true)
            }}
          >
            {selected === l.id && (
              <>
                {['nw', 'ne', 'se', 'sw'].map((dir) => (
                  <i key={dir} className={'tl-grip ' + dir} title="Resize" onPointerDown={(e) => drag(e, l, 'resize')} />
                ))}
                <i
                  className="tl-turn"
                  style={b.y < 90 ? { top: 'auto', bottom: -32 } : undefined}
                  title="Rotate · Shift for 15° steps"
                  onPointerDown={(e) => drag(e, l, 'rotate')}
                >
                  ↻
                </i>
              </>
            )}
          </button>
        )
      })}
    </div>
  )
}
export function LayerPanel({
  l,
  assets,
  info,
  update,
  remove,
  duplicate,
  applyStyle,
}: {
  l: Layer
  assets: Assets
  info: MediaInfo
  update: Update
  duplicate: () => void
  applyStyle: () => void
  remove: () => void
}) {
  const change = (patch: Partial<Layer>) => update({ ...l, ...patch })
  const art = l.asset ? assets.art[l.asset] : null
  const [section, show] = useState('Basic')
  const num = (
    label: string,
    key: 'x' | 'y' | 'start' | 'end' | 'rotation' | 'size' | 'tracking' | 'leading' | 'opacity' | 'stroke' | 'inFrames',
    min: number,
    max: number,
    fallback = 0,
  ) => {
    const v = l[key] ?? fallback
    return (
      <div>
        {label}
        <input
          aria-label={label}
          type="number"
          key={key + v}
          min={min}
          max={max}
          defaultValue={v}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          onBlur={(e) => {
            const value = e.currentTarget.valueAsNumber
            const n = Number.isFinite(value) ? clamp(value, min, max) : v
            e.currentTarget.value = String(n)
            if (n !== v) change({ [key]: Math.round(n) })
          }}
        />
      </div>
    )
  }
  const graphic = l.kind === 'graphic'
  return (
    <div className="tl-edit">
      <div className="tl-subtabs">
        {['Basic', 'Transform', 'Animation'].map((k) => (
          <button key={k} className={section === k ? 'active' : ''} onClick={() => show(k)}>
            {k}
          </button>
        ))}
      </div>
      <h4>
        {graphic ? l.text : l.kind === 'caption' ? 'Caption' : 'Title'}
        <div className="tl-grow" />
        <button title="Duplicate (⌘D)" onClick={duplicate}>
          Duplicate
        </button>
        <button onClick={() => change({ hidden: !l.hidden })}>{l.hidden ? 'Show' : 'Hide'}</button>
        <button onClick={remove}>Delete</button>
      </h4>
      {section === 'Basic' && !graphic && (
        <>
          <textarea
            aria-label="Layer text"
            maxLength={500}
            value={l.text}
            onChange={(e) => change({ text: e.target.value })}
          />
          <section>
            <select aria-label="Font" value={l.font} onChange={(e) => change({ font: e.target.value })}>
              {[...Object.keys(assets.fonts), 'Arial', 'Georgia', 'Impact'].map((f) => (
                <option style={{ fontFamily: f }} key={f}>
                  {f}
                </option>
              ))}
            </select>
            {num('Size', 'size', 8, 600)}
            <input
              aria-label="Text color"
              type="color"
              value={l.color}
              onChange={(e) => change({ color: e.target.value })}
            />
          </section>
          <section className="tl-format">
            <button aria-pressed={!!l.bold} title="Bold" onClick={() => change({ bold: !l.bold })}>
              <b>B</b>
            </button>
            <button aria-pressed={!!l.italic} title="Italic" onClick={() => change({ italic: !l.italic })}>
              <em>I</em>
            </button>
            {(['left', 'center', 'right'] as const).map((align) => (
              <button
                key={align}
                title={'Align ' + align}
                aria-pressed={(l.align ?? 'center') === align}
                onClick={() => change({ align })}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.5">
                  {[2, 6, 10, 14].map((y, i) => {
                    const x = i % 2 ? (align === 'center' ? 4 : align === 'left' ? 1 : 7) : 1
                    return <path key={y} d={'M' + x + ' ' + y + 'h' + (i % 2 ? 8 : 14)} />
                  })}
                </svg>
              </button>
            ))}
            <button aria-pressed={l.shadow !== false} onClick={() => change({ shadow: l.shadow === false })}>
              Shadow
            </button>
            {!art?.paper && (
              <button aria-pressed={!!l.background} onClick={() => change({ background: !l.background })}>
                Background
              </button>
            )}
          </section>
          <section>
            {num('Spacing', 'tracking', -100, 100, l.kind === 'caption' ? Math.round(-l.size * 0.053) : 0)}
            {num('Line %', 'leading', 50, 250, 100)}
          </section>
          <section>
            {num('Outline', 'stroke', 0, 50)}
            {num('Opacity', 'opacity', 0, 100, 100)}
          </section>
          {l.kind === 'caption' && (
            <button className="tl-action" onClick={applyStyle}>
              Apply style to all captions
            </button>
          )}
          {art && (
            <button
              className="tl-action"
              onClick={() =>
                change({
                  text: art.text,
                  font: art.font,
                  color: art.color,
                  size: art.size,
                  tracking: undefined,
                  leading: undefined,
                  stroke: undefined,
                  shadow: undefined,
                  bold: undefined,
                  italic: undefined,
                  background: undefined,
                  animation: undefined,
                  opacity: undefined,
                  align: undefined,
                })
              }
            >
              Restore original lettering
            </button>
          )}
        </>
      )}
      {(section === 'Transform' || (section === 'Basic' && graphic)) && (
        <>
          <section>
            {num(graphic ? 'Scale %' : 'Size', 'size', 8, 600)}
            <input
              aria-label="Resize layer"
              type="range"
              min="8"
              max={Math.max(300, l.size)}
              value={l.size}
              onChange={(e) => change({ size: +e.target.value })}
            />
          </section>
          <section>
            {num('X', 'x', 0, info.width)}
            {num('Y', 'y', 0, info.height)}
          </section>
          <section>
            {num('Rotate °', 'rotation', -360, 360)}
            {num('Opacity', 'opacity', 0, 100, 100)}
          </section>
          <section>
            <button className="tl-action" onClick={() => change({ x: info.width / 2 })}>
              Center horizontally
            </button>
            <button className="tl-action" onClick={() => change({ y: info.height / 2 })}>
              Center vertically
            </button>
          </section>
        </>
      )}
      {section === 'Animation' && (
        <>
          <section className="tl-anims">
            {(['original', 'none', 'pop', 'fade', 'rise', 'write'] as const).map((k) => (
              <button key={k} aria-pressed={(l.animation ?? 'original') === k} onClick={() => change({ animation: k })}>
                {k === 'write' ? 'Wipe' : k}
              </button>
            ))}
          </section>
          {l.animation && l.animation !== 'none' && l.animation !== 'original' && (
            <section>{num('Duration (frames)', 'inFrames', 1, 240, l.animation === 'pop' ? 3 : 7)}</section>
          )}
        </>
      )}
      <details open={section === 'Transform'}>
        <summary>
          Timing <small>{((l.end - l.start) / info.fps).toFixed(2)}s</small>
        </summary>
        <section>
          {num('In', 'start', 0, l.end - 1)}
          {num('Out', 'end', l.start + 1, info.frames)}
        </section>
        <small>Source frames</small>
      </details>
    </div>
  )
}
export function layerSpans(layers: Layer[], clips: Clip[]) {
  const rows = layout(clips)
  return layers
    .flatMap((l) => {
      // the layer's source frames, wherever those clips now sit in the cut (a moved clip takes its text with it)
      const out: { l: Layer; from: number; to: number }[] = []
      for (const c of rows) {
        if (!(c.start < l.end && c.end > l.start)) continue
        const from = c.from + Math.max(0, l.start - c.start),
          to = c.to - Math.max(0, c.end - l.end),
          last = out.at(-1)
        if (last && last.to === from) last.to = to
        else out.push({ l, from, to })
      }
      return out
    })
    .sort((a, b) => a.from - b.from)
}
