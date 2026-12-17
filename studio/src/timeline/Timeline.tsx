import { splitLayer } from '../../shared/layers'
import { Overlay, LayerPanel, layerSpans } from './Layers'
import type { Layer, Assets } from '../../shared/layers'
type Edit = { clips: Clip[]; layers: Layer[] }
import { useEffect, useRef, useState } from 'react'
import {
  join,
  move,
  clamp,
  duration,
  layout,
  locate,
  ripple,
  split,
  trim,
  type Clip,
  type Project,
  type MediaInfo,
} from '../../shared/timeline'
import type { Item } from '../../shared/types'
import { Track } from './Track'
import { Transport, peaksOf } from './engine'
import './timeline.css'

const params = new URLSearchParams(location.search)
const board = params.get('board') || '',
  item = params.get('timeline') || ''
const home = '/?' + new URLSearchParams({ board })
const url = '/api/timeline?' + new URLSearchParams({ board, item })
const title = (src: string) =>
  src
    .split('/')
    .pop()!
    .replace(/\.[^.]+$/, '')
    .replace(/-(tour|edited)-[a-f0-9]{10}$/i, '')
    .replaceAll('_', ' ')
type Data = { project: Project; info: MediaInfo; assets: Assets; layered: boolean }
async function check(r: Response) {
  if (!r.ok) throw Error((await r.json()).error || 'Studio could not complete that request.')
  return r
}
const icons = {
  text: 'M4 7V4H20V7M12 4V20M8 20H16',

  media: 'M3 5H21V19H3ZM10 9L15 12L10 15Z',
  clips: 'M3 4H21V20H3ZM3 8H21M3 16H21M8 4V8M16 4V8M8 16V20M16 16V20',
  search: 'M17 10a7 7 0 1 1-14 0a7 7 0 1 1 14 0M15 15L21 21',
  expand: 'M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15',
  waveform: 'M2 10V14M6 6V18M10 3V21M14 8V16M18 5V19M22 10V14',
  sound: 'M3 9H7L12 5V19L7 15H3ZM16 9Q19 12 16 15M19 6Q25 12 19 18',
  mute: 'M3 9H7L12 5V19L7 15H3ZM16 10L21 15M21 10L16 15',
  join: 'M8 5H3V19H8M16 5H21V19H16M6 12H18',
  keys: 'M2 5H22V19H2ZM6 9H7M10 9H11M14 9H15M18 9H18.1M7 14H17',
  grid: 'M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z',
  list: 'M3 5H5M9 5H21M3 12H5M9 12H21M3 19H5M9 19H21',

  play: 'M6 4L20 12L6 20Z',
  pause: 'M7 5V19M17 5V19',
  prev: 'M5 5V19M19 5L9 12L19 19Z',
  next: 'M19 5V19M5 5L15 12L5 19Z',
  undo: 'M9 4L3 10L9 16M3 10H14Q21 10 21 16V19',
  redo: 'M15 4L21 10L15 16M21 10H10Q3 10 3 16V19',
  split: 'M12 2V22M8 6H3V18H8M16 6H21V18H16',
  trash: 'M3 6H21M9 6V3H15V6M6 6L7 21H17L18 6M10 10V17M14 10V17',
  export: 'M12 15V3M7 8L12 3L17 8M4 14V20H20V14',
  back: 'M20 12H4M11 5L4 12L11 19',
  fit: 'M3 4V20M21 4V20M6 12H18M9 9L6 12L9 15M15 9L18 12L15 15',
  plus: 'M5 12H19M12 5V19',
  minus: 'M5 12H19',
  check: 'M4 12L9 17L20 6',
  left: 'M4 5V19M20 12H8M13 7L8 12L13 17',
  right: 'M20 5V19M4 12H16M11 7L16 12L11 17',
}
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={name === 'pause' ? 4 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill={name === 'play' ? 'currentColor' : 'none'}
      aria-hidden
    >
      <path d={icons[name]} />
    </svg>
  )
}
function pad(n: number) {
  return String(n).padStart(2, '0')
}
function tc(f: number, fps: number) {
  const s = Math.floor(f / Math.round(fps))
  return pad(Math.floor(s / 60)) + ':' + pad(s % 60) + ':' + pad(f % Math.round(fps))
}
export function Timeline() {
  const [data, setData] = useState<Data>(),
    [error, fail] = useState(''),
    [videos, setVideos] = useState<Item[]>([])
  useEffect(() => {
    fetch(url)
      .then(check)
      .then((r) => r.json())
      .then(setData)
      .catch((e) => fail(e.message))
    fetch('/api/items?' + new URLSearchParams({ board }))
      .then(check)
      .then((r) => r.json())
      .then((d) => setVideos(d.items.filter((i: Item) => i.kind === 'video' && i.src).sort((a: Item, b: Item) => a.y - b.y)))
      .catch(() => {})
  }, [])
  return data ? (
    <Cut {...data} videos={videos} />
  ) : (
    <main className="tl-loading">
      {error || 'Preparing the timeline…'}
      <a href={home}>Back to Studio</a>
    </main>
  )
}
function Cut({ project, info, videos, assets, layered }: Data & { videos: Item[] }) {
  const api = url + '&key=' + project.key + '&action='
  const name = title(project.source),
    fps = info.fps
  const [layers, setLayers] = useState<Layer[]>(project.layers ?? [])
  const openText = params.get('panel') === 'text'
  const initial = layerSpans(layers, project.clips).find((s) => s.l.id === params.get('layer'))
  const initialFrame = initial ? Math.min(initial.from + 14, initial.to - 1) : 0
  const [active, setActive] = useState(
    () => initial?.l.id ?? (openText ? (layerSpans(layers, project.clips).find((s) => s.from === 0)?.l.id ?? '') : ''),
  )
  const [filter, setFilter] = useState('All')
  const [editKey, setEditKey] = useState(0)
  const [query, setQuery] = useState('')
  const current = layers.find((l) => l.id === active)
  const [clips, setClips] = useState(project.clips),
    [frame, setFrame] = useState(initialFrame),
    [selected, select] = useState(locate(project.clips, initialFrame).i)
  const [playing, playState] = useState(false),
    [ready, readyState] = useState(false),
    [zoom, setZoom] = useState(Math.max(1, Math.min(5, duration(project.clips) / fps / 19)))
  const [expanded, setExpanded] = useState(() => localStorage.getItem('studio.waveform') === 'large')
  const [peaks, setPeaks] = useState(new Float32Array(0)),
    [saved, savedState] = useState('Saved'),
    [error, fail] = useState(''),
    [exporting, exp] = useState(false)
  const video = useRef<HTMLVideoElement>(null),
    engine = useRef<Transport | null>(null)
  const revision = useRef(project.revision),
    pending = useRef<Edit | null>(null),
    saving = useRef(false)
  const past = useRef<Edit[]>([]),
    future = useRef<Edit[]>([])
  const total = duration(clips),
    rows = layout(clips),
    chosen = rows[selected],
    point = locate(clips, frame)
  const spans = layerSpans(layers, clips)
  const [bin, setBin] = useState(openText ? 'Text' : 'Media'),
    [tab, setTab] = useState(active ? 'Text' : 'Clip'),
    [search, setSearch] = useState(''),
    [listMode, setListMode] = useState(false),
    [mute, setMute] = useState(false)
  const target = tab === 'Text' ? current : undefined
  const canSplit = target
    ? frame < total && point.source > target.start && point.source < target.end
    : frame > point.from && frame < point.to
  function divide() {
    if (!canSplit) return
    if (!target) {
      commit(split(clips, frame), frame)
      return
    }
    const id = crypto.randomUUID()
    commit(
      clips,
      frame,
      true,
      layers.flatMap((l) => (l.id === target.id ? splitLayer(l, point.source, id) : [l])),
    )
    setActive(id)
  }
  const historyKey = 'studio-parts-' + project.key
  useEffect(() => {
    document.title = name + ' · Studio'
    try {
      const record = JSON.parse(localStorage.getItem(historyKey) || 'null')
      if (record?.rev === project.revision) {
        past.current = record.past
        future.current = record.future
      }
    } catch {}
    const transport = new Transport(video.current!, info)
    engine.current = transport
    transport.seek(locate(project.clips, initialFrame).source)
    if (info.audio)
      fetch(api + 'audio.wav')
        .then(check)
        .then((r) => r.arrayBuffer())
        .then((a) => transport.ctx.decodeAudioData(a))
        .then((b) => {
          transport.buffer = b
          setPeaks(peaksOf(b))
          readyState(true)
        })
        .catch(() => fail('Audio preview unavailable. Reload the editor.'))
    else readyState(true)
    const warn = (e: BeforeUnloadEvent) => {
      if (saving.current || pending.current) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      transport.destroy()
      window.removeEventListener('beforeunload', warn)
    }
  }, [])
  // Follow an agent edit or a second window only while this tab is idle.
  const dragging = useRef(false)
  useEffect(() => {
    const checkRevision = async () => {
      if (document.hidden || playing || exporting || dragging.current || saving.current || pending.current) return
      const rev = revision.current
      try {
        const response = await fetch(api + 'revision', { cache: 'no-store' })
        if (response.status === 409) {
          fail('The video source changed. Reload to open its new timeline.')
          return
        }
        if (!response.ok) return
        const remote: Project = await response.json()
        if (
          remote.revision <= rev ||
          revision.current !== rev ||
          saving.current ||
          pending.current ||
          dragging.current ||
          engine.current?.raf ||
          document.hidden
        )
          return
        if (remote.layers?.some((l) => l.asset && !assets.art[l.asset])) {
          location.reload()
          return
        }
        revision.current = remote.revision
        past.current = []
        future.current = []
        setLayers(remote.layers ?? [])
        setClips(remote.clips)
        seek(0, 0, remote.clips)
        savedState('Saved')
      } catch {
        /* A disconnected tab will retry. */
      }
    }
    const handle = setInterval(checkRevision, 2500)
    return () => clearInterval(handle)
  }, [playing, exporting])

  async function save(next: Edit) {
    pending.current = next
    if (saving.current) return
    saving.current = true
    savedState('Saving…')
    try {
      while (pending.current) {
        const update: Edit = pending.current
        pending.current = null
        const r = await fetch(api + 'save', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ revision: revision.current, ...update }),
          keepalive: JSON.stringify(update).length < 30000,
        }).then(check)
        revision.current = (await r.json()).revision
        try {
          localStorage.setItem(
            historyKey,
            JSON.stringify({ rev: revision.current, past: past.current, future: future.current }),
          )
        } catch {}
      }
      savedState('Saved')
    } catch (e) {
      pending.current = pending.current || next
      savedState('Unsaved')
      fail((e as Error).message)
    } finally {
      saving.current = false
    }
  }
  function stop() {
    engine.current?.stop()
    playState(false)
  }
  function seek(f: number, i?: number, list = clips) {
    stop()
    f = clamp(f, 0, duration(list))
    const c = locate(list, f)
    select(i ?? c.i)
    setFrame(f)
    engine.current?.seek(c.source)
  }
  function commit(next: Clip[], f: number, remember = true, nextLayers = layers) {
    if (next === clips && nextLayers === layers) return
    if (remember) {
      past.current = [...past.current.slice(-49), { clips, layers }]
      future.current = []
    }
    setLayers(nextLayers)
    setClips(next)
    seek(f, undefined, next)
    void save({ clips: next, layers: nextLayers })
  }
  function history(redo = false) {
    const next = (redo ? future : past).current.pop()
    if (next) {
      ;(redo ? past : future).current.push({ clips, layers })
      commit(next.clips, frame, false, next.layers)
    }
  }
  function toggle() {
    if (!ready || dragging.current) return
    if (playing) {
      stop()
      return
    }
    playState(true)
    engine.current
      ?.play(clips, frame >= total ? 0 : frame, (f, ended) => {
        setFrame(f)
        select(locate(clips, f).i)
        if (ended) playState(false)
      })
      .catch(() => {
        stop()
        fail('Playback stopped. Try reloading this reel.')
      })
  }
  function remove() {
    commit(ripple(clips, chosen.from, chosen.to), chosen.from)
  }
  function crop(edge: 'start' | 'end') {
    if (!canSplit) return
    if (target) {
      update({ ...target, [edge]: point.source })
      return
    }
    commit(
      trim(clips, point.i, edge, frame - (edge === 'start' ? point.from : point.to), info.frames),
      edge === 'start' ? point.from : frame,
    )
  }
  function nudge(edge: 'start' | 'end', d: number) {
    const next = trim(clips, selected, edge, d, info.frames)
    const c = layout(next)[selected]
    commit(next, edge === 'start' ? c.from : c.to - 1)
  }
  async function download() {
    stop()
    exp(true)
    try {
      const r = await fetch(api + 'export', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ revision: revision.current }),
      }).then(check)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await r.blob())
      a.download = name + ' - Studio cut.mp4'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      exp(false)
    }
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      // ⌥← / ⌥→ moves the selected clip one place earlier or later in the cut
      if (e.altKey && !e.metaKey && !e.ctrlKey && tab !== 'Text' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !dragging.current) {
        const to = selected + (e.key === 'ArrowLeft' ? -1 : 1)
        if (to >= 0 && to < clips.length) {
          const next = move(clips, selected, to)
          commit(next, layout(next)[to].from)
        }
        e.preventDefault()
        return
      }
      if (
        e.altKey ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLInputElement
      )
        return
      if (dragging.current) return
      const k = e.key.toLowerCase(),
        mod = e.metaKey || e.ctrlKey
      if (mod && k === 'z') history(e.shiftKey)
      else if (mod && k === 'd' && current && tab === 'Text') duplicate()
      else if (k === 'escape' && tab === 'Text') {
        setActive('')
        setTab('Clip')
      } else if (!mod && current && tab === 'Text' && ['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        const step = e.shiftKey ? 10 : 1
        update({
          ...current,
          x: clamp(current.x + (k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0), 0, info.width),
          y: clamp(current.y + (k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0), 0, info.height),
        })
      } else if ((k === 'b' && !mod) || (mod && k === 'k')) divide()
      else if (mod) return
      else if (k === ' ') toggle()
      else if (k === 'backspace' || k === 'delete') {
        if (tab === 'Text' && current) removeLayer()
        else remove()
      } else if (k === 'arrowleft' || k === 'arrowright') seek(frame + (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 10 : 1))
      else if (k === 'j' && !target) commit(join(clips, selected), frame)
      else if (k === 'q' || k === 'w') crop(k === 'q' ? 'start' : 'end')
      else if (k === 'home') seek(0)
      else if (k === 'end') seek(total - 1)
      else if (k === '=' || k === '+' || k === '-') setZoom((z) => clamp(z * (k === '-' ? 0.5 : 2), 1, 64))
      else if (k === '0') setZoom(1)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const stage = useRef<HTMLElement>(null)
  useEffect(() => {
    if (bin === 'Clips') document.querySelector('.tl-grid button.active')?.scrollIntoView({ block: 'nearest' })
  }, [selected, bin, listMode])
  const filtered = videos.filter((v) => title(v.src!).toLowerCase().includes(search.toLowerCase()))
  function pick(l: Layer, edit = false) {
    stop()
    setActive(l.id)
    setTab('Text')
    setBin('Text')
    if (filter !== 'All' && filter.toLowerCase() !== l.kind + 's') setFilter('All')
    if (edit) setEditKey((v) => v + 1)
    if (edit) requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.tl-edit textarea')?.select())
  }
  function update(l: Layer) {
    if (JSON.stringify(l) === JSON.stringify(layers.find((x) => x.id === l.id))) return
    commit(
      clips,
      frame,
      true,
      layers.map((x) => (x.id === l.id ? l : x)),
    )
  }
  function duplicate() {
    if (!current) return
    const copy = {
      ...current,
      id: crypto.randomUUID(),
      y: clamp(current.y + (current.y > info.height * 0.75 ? -1 : 1) * current.size * 1.2, 0, info.height),
    }
    commit(clips, frame, true, [...layers, copy])
    pick(copy)
  }
  function applyStyle() {
    if (!current || current.kind !== 'caption') return
    const { font, size, color, bold, italic, align, leading, tracking, shadow, stroke, background, opacity } = current
    commit(
      clips,
      frame,
      true,
      layers.map((l) =>
        l.kind === 'caption'
          ? { ...l, font, size, color, bold, italic, align, leading, tracking, shadow, stroke, background, opacity }
          : l,
      ),
    )
  }
  function removeLayer() {
    commit(
      clips,
      frame,
      true,
      layers.filter((x) => x.id !== active),
    )
    setActive('')
    setTab('Clip')
  }
  function addText() {
    const l: Layer = {
      id: crypto.randomUUID(),
      kind: 'title',
      text: 'New text',
      font: Object.keys(assets.fonts)[0] || 'Arial',
      size: Math.max(12, Math.round(info.width * 0.07)),
      color: '#ffffff',
      x: info.width / 2,
      y: info.height / 2,
      start: point.source,
      end: Math.min(info.frames, point.source + Math.round(fps * 2)),
    }
    commit(clips, frame, true, [...layers, l])
    pick(l, true)
  }
  function jump(l: Layer, f: number, edit = false) {
    const end = spans.find((s) => s.l.id === l.id)?.to ?? f + 1
    seek(l.asset ? Math.min(end - 1, f + Math.min(12, Math.floor((end - f) / 2))) : f)
    pick(l, edit)
  }
  useEffect(() => {
    if (bin === 'Text' && active) document.querySelector('.tl-words .active')?.scrollIntoView({ block: 'nearest' })
  }, [bin, active])
  const disabled = saved !== 'Saved' || exporting
  return (
    <div className="tl">
      <header>
        <a href={home} className="tl-back">
          <Icon name="back" />
          Studio
        </a>

        <span className="tl-save">
          {saved === 'Saved' && <Icon name="check" />}
          {saved === 'Saved' ? 'Auto saved' : saved}
        </span>
        <strong>{name}</strong>
        <div className="tl-grow" />
        <button title="Keyboard shortcuts" onClick={() => setTab(tab === 'Shortcuts' ? 'Clip' : 'Shortcuts')}>
          <Icon name="keys" />
        </button>
        <button className="tl-export" disabled={disabled} onClick={download}>
          <Icon name="export" />
          {exporting ? 'Exporting…' : 'Export'}
        </button>
      </header>
      {error && (
        <div className="tl-alert">
          {error}
          {saved === 'Unsaved' && (
            <button
              onClick={() => {
                fail('')
                void save({ clips, layers })
              }}
            >
              Retry save
            </button>
          )}
          <button onClick={() => fail('')}>×</button>
        </div>
      )}

      <aside className="tl-bin">
        <nav>
          {['Media', 'Clips', 'Text'].map((k) => (
            <button key={k} className={bin === k ? 'active' : ''} onClick={() => setBin(k)}>
              <Icon name={k === 'Media' ? 'media' : k === 'Text' ? 'text' : 'clips'} />
              {k}
            </button>
          ))}
          <div className="tl-grow" />
          {bin === 'Media' && (
            <label>
              <Icon name="search" />
              <input
                type="search"
                placeholder="Search media"
                aria-label="Search media"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          )}
          {bin === 'Text' && (
            <button className="tl-add" onClick={addText}>
              <Icon name="plus" />
              Add text
            </button>
          )}
          {bin !== 'Text' && (
            <button title={listMode ? 'Grid view' : 'List view'} onClick={() => setListMode(!listMode)}>
              <Icon name={listMode ? 'grid' : 'list'} />
            </button>
          )}
        </nav>
        {bin === 'Text' ? (
          <div className="tl-words">
            <input
              type="search"
              aria-label="Find text"
              placeholder="Find captions and titles"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="tl-filters">
              {['All', 'Titles', 'Captions', 'Graphics'].map((f) => (
                <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
                  {f}
                </button>
              ))}
            </div>
            {spans
              .filter(({ l }) => filter === 'All' || l.kind + 's' === filter.toLowerCase())
              .filter(({ l }) => l.text.toLowerCase().includes(query.toLowerCase()))
              .map(({ l, from, to }) => (
                <button
                  key={l.id}
                  className={(active === l.id ? 'active ' : '') + (frame >= from && frame < to ? 'now' : '')}
                  onClick={() => jump(l, from)}
                  onDoubleClick={() => jump(l, from, true)}
                >
                  <small>{tc(from, fps)}</small>
                  <span>{l.text || 'Empty text'}</span>
                  <small>{l.hidden ? 'Hidden' : l.kind}</small>
                </button>
              ))}
            {!spans.length && <p>Add a text layer at the playhead.</p>}
          </div>
        ) : (
          <div className="tl-library">
            <h4>
              {bin === 'Media' ? 'Board videos' : 'Timeline clips'}{' '}
              <small>{bin === 'Media' ? filtered.length : clips.length}</small>
            </h4>
            <div className={'tl-grid' + (listMode ? ' list' : '')}>
              {bin === 'Media'
                ? filtered.map((v) => (
                    <a
                      key={v.id}
                      href={home + '&timeline=' + encodeURIComponent(v.id)}
                      className={v.id === item ? 'active' : ''}
                      title={title(v.src!)}
                    >
                      <div className="tl-thumb">
                        <video
                          muted
                          playsInline
                          preload="metadata"
                          onLoadedMetadata={(e) => {
                            const d = Math.ceil(e.currentTarget.duration)
                            if (Number.isFinite(d))
                              e.currentTarget.parentElement!.dataset.time = pad(Math.floor(d / 60)) + ':' + pad(d % 60)
                          }}
                          src={
                            '/b/' +
                            encodeURIComponent(board) +
                            '/' +
                            v.src!.split('/').map(encodeURIComponent).join('/') +
                            '#t=0.3'
                          }
                        />
                        {v.id === item && (
                          <b>
                            <Icon name="check" />
                          </b>
                        )}
                      </div>
                      <span>{title(v.src!)}</span>
                    </a>
                  ))
                : rows.map((c) => {
                    const tile = Math.min(info.tiles - 1, Math.floor((c.start * info.tiles) / info.frames))
                    return (
                      <button
                        key={c.i}
                        className={c.i === selected ? 'active' : ''}
                        onClick={() => {
                          setTab('Clip')
                          seek(c.from)
                        }}
                      >
                        <div className="tl-thumb" data-time={((c.end - c.start) / fps).toFixed(2) + 's'}>
                          <div
                            style={{
                              backgroundImage: 'url("' + api + 'strip.jpg")',
                              backgroundSize: '2000% ' + Math.ceil(info.tiles / 20) * 100 + '%',
                              backgroundPosition:
                                ((tile % 20) * 100) / 19 +
                                '% ' +
                                (Math.floor(tile / 20) * 100) / Math.max(1, Math.ceil(info.tiles / 20) - 1) +
                                '%',
                            }}
                          />
                        </div>
                        <span>
                          Clip {pad(c.i + 1)} · {tc(c.from, fps)}
                        </span>
                      </button>
                    )
                  })}
            </div>
            {bin === 'Media' && !filtered.length && <p>No matching videos</p>}
          </div>
        )}
      </aside>
      <aside className="tl-side">
        <nav>
          {['Clip', ...(current ? ['Text'] : []), 'Project', ...(tab === 'Shortcuts' ? ['Shortcuts'] : [])].map((k) => (
            <button key={k} onClick={() => setTab(k)} className={tab === k ? 'active' : ''}>
              {k}
            </button>
          ))}
        </nav>
        <div className="tl-inspect">
          {tab === 'Text' && current ? (
            <LayerPanel
              duplicate={duplicate}
              applyStyle={applyStyle}
              key={current.id + ':' + editKey}
              l={current}
              assets={assets}
              info={info}
              update={update}
              remove={removeLayer}
            />
          ) : tab === 'Clip' || tab === 'Text' ? (
            <>
              <h4>
                Clip {pad(selected + 1)} <small>{((chosen.end - chosen.start) / fps).toFixed(2)}s</small>
                <div className="tl-grow" />
                <button title="Previous clip" disabled={!selected} onClick={() => seek(rows[selected - 1].from)}>
                  <Icon name="prev" />
                </button>
                <button title="Next clip" disabled={selected === clips.length - 1} onClick={() => seek(chosen.to)}>
                  <Icon name="next" />
                </button>
              </h4>
              {(['start', 'end'] as const).map((edge) => (
                <div className="tl-edge" key={edge}>
                  <small>{edge === 'start' ? 'Source in' : 'Source out'}</small>
                  <div>
                    <button
                      title={edge + ' −1 frame'}
                      disabled={chosen[edge] === (edge === 'start' ? (clips[selected - 1]?.end ?? 0) : chosen.start + 1)}
                      onClick={() => nudge(edge, -1)}
                    >
                      −
                    </button>
                    <span>{tc(chosen[edge], fps)}</span>
                    <button
                      title={edge + ' +1 frame'}
                      disabled={
                        chosen[edge] === (edge === 'end' ? (clips[selected + 1]?.start ?? info.frames) : chosen.end - 1)
                      }
                      onClick={() => nudge(edge, 1)}
                    >
                      +
                    </button>
                  </div>
                </div>
              ))}

              <div className="tl-divider" />
              <div className="tl-edge">
                Duration<span>{tc(chosen.end - chosen.start, fps)}</span>
              </div>
              <div className="tl-edge">
                Timeline position<span>{tc(chosen.from, fps)}</span>
              </div>
            </>
          ) : tab === 'Project' ? (
            <>
              <h4>{name}</h4>
              {Object.entries({
                Resolution: info.width + ' × ' + info.height,
                'Frame rate': +fps.toFixed(2) + ' fps',
                Clips: clips.length,
                Duration: tc(total, fps),
                Removed: ((info.frames - total) / fps).toFixed(2) + 's',
              }).map(([k, v]) => (
                <div key={k} className="tl-edge">
                  {k}
                  <span>{v}</span>
                </div>
              ))}
              <button
                className="tl-reset"
                disabled={clips.length === 1 && total === info.frames}
                onClick={() => commit([{ start: 0, end: info.frames }], 0)}
              >
                Restore full video
              </button>
            </>
          ) : (
            Object.entries({
              'Play / pause': 'Space',
              'Step one frame': '←   →',
              'Step ten frames': 'Shift + ←   →',
              Split: 'B',
              Join: 'J',
              'Trim left / right': 'Q / W',
              'Ripple delete': 'Delete',
              'Undo / redo': '⌘ Z / ⇧ ⌘ Z',
              'Zoom in / out': '+ / −',
              'Fit timeline': '0',
            }).map(([k, v]) => (
              <div key={k} className="tl-edge">
                {k}
                <span>{v}</span>
              </div>
            ))
          )}
        </div>
      </aside>
      <section className="tl-stage" ref={stage}>
        <nav>
          Player
          <div className="tl-grow" />
          <small>
            {info.width} × {info.height}
          </small>
        </nav>
        <div className="tl-screen">
          <div
            className="tl-image"
            style={{
              aspectRatio: info.width + '/' + info.height,
              width: 'min(100cqw, ' + (100 * info.width) / info.height + 'cqh)',
            }}
          >
            <video
              muted
              playsInline
              preload="auto"
              ref={video}
              src={api + (layered ? 'clean-preview.mp4' : 'preview.mp4')}
              onClick={toggle}
              onError={() => fail('Unable to load the video preview.')}
            />
            <Overlay
              {...{ api, assets, info, layers, pick, update, fail }}
              source={point.source}
              selected={tab === 'Text' && !playing ? active : undefined}
            />
          </div>
        </div>
        <div className="tl-player">
          <span>
            {tc(frame, fps)} <em>/ {tc(total, fps)}</em>
          </span>
          <div>
            <button title="Previous frame (←)" onClick={() => seek(frame - 1)}>
              <Icon name="prev" />
            </button>
            <button
              className="tl-play"
              title={playing ? 'Pause (Space)' : 'Play (Space)'}
              disabled={!ready}
              onClick={toggle}
            >
              <Icon name={playing ? 'pause' : 'play'} />
            </button>
            <button title="Next frame (→)" onClick={() => seek(frame + 1)}>
              <Icon name="next" />
            </button>
          </div>

          <button
            title={mute ? 'Unmute preview' : 'Mute preview'}
            onClick={() => {
              if (engine.current) {
                engine.current.output.gain.value = mute ? 1 : 0
                setMute(!mute)
              }
            }}
          >
            <Icon name={mute ? 'mute' : 'sound'} />
          </button>
          <button
            title="Full screen"
            onClick={() => (document.fullscreenElement ? document.exitFullscreen() : stage.current?.requestFullscreen())}
          >
            <Icon name="expand" />
          </button>
        </div>
      </section>
      <footer>
        <div className="tl-tools">
          <button title="Undo (⌘Z)" disabled={!past.current.length} onClick={() => history()}>
            <Icon name="undo" />
          </button>
          <button title="Redo (⇧⌘Z)" disabled={!future.current.length} onClick={() => history(true)}>
            <Icon name="redo" />
          </button>
          <i />
          <button
            disabled={!canSplit}
            title={target ? 'Split layer at playhead (B)' : 'Split at playhead (B)'}
            onClick={divide}
          >
            <Icon name="split" />
          </button>
          <button
            title="Join with previous clip (J)"
            disabled={!!target || !selected || clips[selected - 1].end !== chosen.start}
            onClick={() => commit(join(clips, selected), frame)}
          >
            <Icon name="join" />
          </button>
          <button disabled={!canSplit} title="Trim start to playhead (Q)" onClick={() => crop('start')}>
            <Icon name="left" />
          </button>
          <button disabled={!canSplit} title="Trim end to playhead (W)" onClick={() => crop('end')}>
            <Icon name="right" />
          </button>
          <button
            disabled={!(tab === 'Text' && current) && clips.length === 1}
            title={tab === 'Text' && current ? 'Delete layer' : 'Ripple delete selected clip (Delete)'}
            onClick={tab === 'Text' && current ? removeLayer : remove}
          >
            <Icon name="trash" />
          </button>
          <div className="tl-grow" />
          {info.audio && (
            <>
              <button
                title={expanded ? 'Compact waveform' : 'Expand waveform'}
                aria-pressed={expanded}
                onClick={() => {
                  localStorage.setItem('studio.waveform', expanded ? 'compact' : 'large')
                  setExpanded(!expanded)
                }}
              >
                <Icon name="waveform" />
              </button>
              <i />
            </>
          )}
          <button title="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(Math.max(1, zoom / 2))}>
            <Icon name="minus" />
          </button>
          <input
            type="range"
            aria-label="Timeline zoom"
            min="0"
            max="6"
            step=".1"
            value={Math.log2(zoom)}
            onChange={(e) => setZoom(2 ** Number(e.target.value))}
          />
          <button title="Zoom in" disabled={zoom >= 64} onClick={() => setZoom(Math.min(64, zoom * 2))}>
            <Icon name="plus" />
          </button>
          <button title="Fit timeline (0)" onClick={() => setZoom(1)}>
            <Icon name="fit" />
          </button>
        </div>
        <Track
          updateLayer={(l, f) => {
            pick(l)
            commit(
              clips,
              f,
              true,
              layers.map((x) => (x.id === l.id ? l : x)),
            )
          }}
          spans={spans}
          active={tab === 'Text' ? active : ''}
          jump={jump}
          dragging={dragging}
          {...{ clips, info, frame, selected, playing, zoom, peaks, expanded, commit }}
          seek={(f, i) => {
            if (i !== undefined) setTab('Clip')
            seek(f, i)
          }}
          strip={api + 'strip.jpg'}
          preview={(f) => engine.current?.seek(f)}
        />
      </footer>
    </div>
  )
}
