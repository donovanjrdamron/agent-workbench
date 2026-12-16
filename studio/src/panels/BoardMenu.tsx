// The board switcher, two panes: the Studios on the left (Pinned, Work, Personal...; Closed at the bottom), that Studio's boards on the right, and a
// preview of what is on a board when you hover it. Each row: rename (pencil, or double-click), move to another Studio (the arrow, or drag the row
// onto a Studio), pin, close. Renaming changes only the name shown: cards, pins and agents keep using the board's real name.
import { useEffect, useRef, useState } from 'react'
import { closeBoard, connect, openBoard, refreshBoards, setBoard, shownName } from '../net'
import { get, set, toast, useStore } from '../store'
import { Icon } from '../ui'
import { keptBoards, setKept } from '../workboard'

interface Preview {
  name: string; root: string; closed: boolean; exists: boolean
  designCount: number; designs: { id: string; w: number; h: number }[]
  items: { kind: string; x: number; y: number; w: number; h: number; rot?: number; text: string; src?: string }[]
  comments: number; edited: number | null
}
const cache = new Map<string, Promise<Preview | null>>()
const previewOf = (name: string) => {
  let p = cache.get(name)
  if (!p) { p = fetch(`/api/preview?board=${encodeURIComponent(name)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null); cache.set(name, p) }
  return p
}
const fileUrl = (board: string, rel: string) => `/p/${encodeURIComponent(board)}/${rel.split('/').map(encodeURIComponent).join('/')}`

function ago(t: number | null) {
  if (!t) return ''
  const m = Math.round((Date.now() - t) / 60000)
  if (m < 1) return 'edited just now'
  if (m < 60) return `edited ${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `edited ${h}h ago`
  const d = Math.round(h / 24)
  return d < 30 ? `edited ${d}d ago` : `edited ${new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
}
function meta(p: Preview | null | undefined) {
  if (!p) return ''
  const notes = p.items.filter((i) => i.kind === 'box' || i.kind === 'text').length, media = p.items.filter((i) => i.kind === 'image' || i.kind === 'video').length
  return [p.designCount && `${p.designCount} design${p.designCount === 1 ? '' : 's'}`, notes && `${notes} note${notes === 1 ? '' : 's'}`, media && `${media} picture${media === 1 ? '' : 's'}`, ago(p.edited)].filter(Boolean).join(' · ')
}
/** The last two folders of where the board lives, which tells boards with similar names apart. */
const where = (root: string) => root.replace(/^\/Users\/[^/]+/, '~').split('/').slice(-3, -1).join(' / ')

/** A design shown small: the real HTML, without its scripts. */
function Thumb({ board, d, w }: { board: string; d: Preview['designs'][number]; w: number }) {
  const k = w / d.w, h = Math.min(d.h * k, w * 1.8)
  return (
    <div className="bp-thumb" style={{ width: w, height: h }}>
      <iframe src={fileUrl(board, d.id)} sandbox="allow-same-origin" loading="lazy" tabIndex={-1} title={d.id}
        style={{ width: d.w, height: d.h, transform: `scale(${k})` }} />
    </div>
  )
}

/** The planning objects as a little map: sections, boxes with their words, the pictures themselves. */
function PlanMap({ board, items }: { board: string; items: Preview['items'] }) {
  if (!items.length) return null
  const x0 = Math.min(...items.map((i) => i.x)), y0 = Math.min(...items.map((i) => i.y))
  const x1 = Math.max(...items.map((i) => i.x + i.w)), y1 = Math.max(...items.map((i) => i.y + i.h))
  const W = Math.max(1, x1 - x0), H = Math.max(1, y1 - y0)
  const fs = W / 34 // about 9px on the 300px wide map
  const sections = items.filter((i) => i.kind === 'section').sort((a, b) => b.w * b.h - a.w * a.h)
  const rest = items.filter((i) => i.kind !== 'section')
  return (
    <svg className="bp-map" viewBox={`${x0 - W * 0.02} ${y0 - W * 0.04} ${W * 1.04} ${H + W * 0.06}`} preserveAspectRatio="xMidYMin meet">
      {sections.map((s, i) => <g key={`s${i}`}><rect x={s.x} y={s.y} width={s.w} height={s.h} rx={W / 150} className="m-sec" /><text x={s.x} y={s.y - fs * 0.4} fontSize={fs * 1.1} className="m-title">{s.text}</text></g>)}
      {rest.map((it, i) => {
        const tr = it.rot ? `rotate(${it.rot} ${it.x + it.w / 2} ${it.y + it.h / 2})` : undefined
        if (it.kind === 'image' && it.src) return <image key={i} href={fileUrl(board, it.src)} x={it.x} y={it.y} width={it.w} height={it.h} preserveAspectRatio="xMidYMid slice" transform={tr} />
        if (it.kind === 'video') return <g key={i} transform={tr}><rect x={it.x} y={it.y} width={it.w} height={it.h} className="m-vid" /><text x={it.x + it.w / 2} y={it.y + it.h / 2 + fs * 0.4} fontSize={fs * 1.4} textAnchor="middle" className="m-play">▶</text></g>
        const cls = it.kind === 'link' ? 'm-link' : it.kind === 'text' ? 'm-label' : 'm-box'
        const chars = Math.max(4, Math.floor((it.w / fs) * 1.7))
        return (
          <g key={i} transform={tr}>
            {it.kind !== 'text' && <rect x={it.x} y={it.y} width={it.w} height={it.h} rx={W / 200} className={cls} />}
            {it.text && <text x={it.kind === 'text' ? it.x : it.x + it.w / 2} y={it.y + Math.min(it.h / 2, fs * 1.6) + fs * 0.35} fontSize={fs} textAnchor={it.kind === 'text' ? 'start' : 'middle'} className={`${cls}-t`}>{it.text.length > chars ? it.text.slice(0, chars - 1) + '…' : it.text}</text>}
          </g>
        )
      })}
    </svg>
  )
}

function PreviewCard({ name, top, left }: { name: string; top: number; left: number }) {
  const [p, setP] = useState<Preview | null | undefined>(undefined)
  useEffect(() => { let live = true; setP(undefined); previewOf(name).then((r) => live && setP(r)); return () => { live = false } }, [name])
  const headings = p ? p.items.filter((i) => i.kind === 'section' && i.text).map((i) => i.text).slice(0, 6) : []
  return (
    <div className="bp-card" style={{ top: Math.max(8, Math.min(top, window.innerHeight - 460)), left }}>
      <div className="bp-name">{shownName(name)}</div>
      {p === undefined && <div className="bp-empty">Loading preview…</div>}
      {p === null && <div className="bp-empty">No preview for this board.</div>}
      {p && <>
        <div className="bp-meta">{meta(p) || 'Empty board'}{p.comments ? ` · ${p.comments} open comment${p.comments === 1 ? '' : 's'}` : ''}</div>
        <div className="bp-where" title={p.root}>{where(p.root)}{!p.exists && ' · folder is missing'}</div>
        {headings.length > 0 && <div className="bp-tags">{headings.map((h, i) => <span key={i}>{h}</span>)}</div>}
        {p.items.length > 0 && <PlanMap board={name} items={p.items} />}
        {p.designs.length > 0 && (
          <div className="bp-grid">{p.designs.map((d) => <Thumb key={d.id} board={name} d={d} w={p.designs.length === 1 && !p.items.length ? 300 : 96} />)}</div>
        )}
        {p.designCount > p.designs.length && <div className="bp-more">+ {p.designCount - p.designs.length} more designs</div>}
        {!p.items.length && !p.designs.length && <div className="bp-empty">Nothing on this board yet.</div>}
      </>}
    </div>
  )
}

export function BoardMenu() {
  const board = useStore((s) => s.board)
  const boards = useStore((s) => s.boards)
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [hover, setHover] = useState<{ name: string; top: number } | null>(null)
  const [metas, setMetas] = useState<Record<string, string>>({})
  const [kept, setKeptList] = useState<string[]>([])
  const [pane, setPane] = useState('') // which Studio the right side shows: a Studio name, PINNED or CLOSED
  const [renaming, setRenaming] = useState<{ name: string; to: string } | null>(null)
  const [moving, setMoving] = useState<string | null>(null) // the board whose "Move to" list is open
  const [newStudio, setNewStudio] = useState('')
  const [renamingStudio, setRenamingStudio] = useState<{ from: string; to: string } | null>(null)
  const [dropOn, setDropOn] = useState('')
  const menu = useRef<HTMLDivElement>(null)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const PINNED = '\u0000pinned', CLOSED = '\u0000closed'

  type B = (typeof boards)[number]
  const studioOf = (b: B) => b.studio || 'General'
  const label = (b: B) => b.title || b.name

  useEffect(() => {
    if (!open) return
    cache.clear() // fresh counts each time the menu opens
    refreshBoards()
    keptBoards().then(setKeptList)
    for (const b of get().boards) previewOf(b.name).then((p) => setMetas((m) => ({ ...m, [b.name]: meta(p) })))
    setPane('') // the current board's Studio
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [open])
  useEffect(() => { if (!open) { setQ(''); setHover(null); setRenaming(null); setMoving(null); setRenamingStudio(null) } }, [open])

  const match = (b: B) => { const hay = `${label(b)} ${b.name} ${studioOf(b)}`.toLowerCase(); return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w)) }
  const searching = !!q.trim()
  const live = boards.filter((b) => !b.closed).reverse() // newest first
  const shut = boards.filter((b) => b.closed && b.name !== board).reverse()
  const pinned = kept.map((k) => boards.find((b) => b.name === k)).filter((b): b is B => !!b)
  const studios = [...new Set(boards.map(studioOf))].sort((a, b) => (a === 'General' ? 1 : b === 'General' ? -1 : a.localeCompare(b)))
  const inStudio = (st: string) => [...pinned.filter((b) => !b.closed && studioOf(b) === st), ...live.filter((b) => studioOf(b) === st && !kept.includes(b.name))] // its pinned ones first
  const curB = boards.find((b) => b.name === board)
  const shownPane = pane || (curB ? (curB.closed ? CLOSED : studioOf(curB)) : studios[0] || '')
  const right: B[] = searching ? [...pinned, ...live.filter((b) => !kept.includes(b.name)), ...shut].filter(match)
    : shownPane === PINNED ? pinned : shownPane === CLOSED ? shut : inStudio(shownPane)

  const pin = async (name: string, keep: boolean) => {
    setKeptList((k) => (keep ? [...k.filter((x) => x !== name), name] : k.filter((x) => x !== name)))
    try { setKeptList(await setKept(name, keep)); toast(keep ? 'Pinned. It stays under Pinned, and new agents can reuse it.' : 'Unpinned.') } catch { toast('The work board is not answering, so the pin was not saved.'); keptBoards().then(setKeptList) }
  }
  const choose = (b: B) => { setOpen(false); if (b.name === board) return; if (b.closed) openBoard(b.name); else connect(b.name) }
  const shutOne = async (name: string) => {
    set({ boards: get().boards.map((b) => (b.name === name ? { ...b, closed: true } : b)) })
    cache.delete(name)
    const r = await closeBoard(name)
    if (!r.ok) { toast(r.error || 'Could not close the board'); refreshBoards(); return }
    if (name !== get().board) toast('Closed. It is under Closed, one click reopens it.')
  }
  const saveRename = async () => {
    const r = renaming; setRenaming(null)
    const b = boards.find((x) => x.name === r?.name); const to = r?.to.replace(/\s+/g, ' ').trim()
    if (!b || !to || to === label(b)) return
    const res = await setBoard(b.name, { title: to })
    if (!res.ok) toast(res.error!)
  }
  const moveTo = async (name: string, studio: string) => {
    setMoving(null); setNewStudio('')
    const st = studio.replace(/\s+/g, ' ').trim().replace(/\s+studio$/i, '')
    const b = boards.find((x) => x.name === name); if (!b || !st || studioOf(b) === st) return
    const r = await setBoard(name, { studio: st })
    toast(r.ok ? `Moved "${label(b)}" to ${st} Studio.` : r.error!)
  }
  const renameStudio = async () => {
    const rs = renamingStudio; setRenamingStudio(null)
    const to = rs?.to.replace(/\s+/g, ' ').trim().replace(/\s+studio$/i, '')
    if (!rs || !to || to === rs.from) return
    for (const b of get().boards.filter((x) => studioOf(x) === rs.from)) await setBoard(b.name, { studio: to })
    setPane(to)
    toast(`Renamed to ${to} Studio.`)
  }
  const onRow = (name: string) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (renaming || moving) return
    const top = e.currentTarget.getBoundingClientRect().top
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    hoverTimer.current = setTimeout(() => setHover({ name, top }), hover ? 60 : 250)
  }
  const left = (menu.current?.getBoundingClientRect().right || 640) + 8
  const drop = (st: string) => ({
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('text/studio-board')) { e.preventDefault(); setDropOn(st) } },
    onDragLeave: () => setDropOn(''),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setDropOn(''); moveTo(e.dataTransfer.getData('text/studio-board'), st) },
  })

  // (a plain function, not a component: a row must not be remounted under the pointer each time the preview changes)
  const row = (b: B) => {
    const name = b.name, isKept = kept.includes(name)
    if (renaming?.name === name) return (
      <div key={name} className="bm-row editing">
        <input className="bm-rename" autoFocus value={renaming.to} onChange={(e) => setRenaming({ name, to: e.target.value })} onFocus={(e) => e.currentTarget.select()}
          onBlur={saveRename} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') saveRename(); if (e.key === 'Escape') setRenaming(null) }} />
      </div>
    )
    return (
      <div key={name} className={`bm-row${name === board ? ' current' : ''}${b.closed ? ' closed' : ''}${hover?.name === name ? ' hot' : ''}${moving === name ? ' moving' : ''}`}
        onPointerEnter={onRow(name)} onClick={() => choose(b)} draggable onDragStart={(e) => { e.dataTransfer.setData('text/studio-board', name); setHover(null) }}
        onDoubleClick={(e) => { e.stopPropagation(); setRenaming({ name, to: label(b) }) }}>
        <div className="bm-text">
          <div className="bm-name">{label(b)}</div>
          <div className="bm-meta">{[searching && studioOf(b) + ' Studio', name === board ? 'Open now' : b.closed ? 'Closed · click to reopen' : metas[name]].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="bm-acts">
          <button title="Rename" onClick={(e) => { e.stopPropagation(); setHover(null); setRenaming({ name, to: label(b) }) }}>
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"><path d="M10.5 2.5 13.5 5.5 5.5 13.5 2.2 13.8 2.5 10.5z" /></svg>
          </button>
          <button title="Move to another Studio (or drag the board onto one on the left)" onClick={(e) => { e.stopPropagation(); setHover(null); setMoving(moving === name ? null : name) }}>
            <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d="M1.8 4.2v8h12.4V5.6H8L6.6 4.2zM7 9h4.5M9.6 7.2 11.4 9 9.6 10.8" /></svg>
          </button>
          <button className={isKept ? 'on' : ''} title={isKept ? 'Unpin' : 'Pin: keep it under Pinned for good. New agents are told to reuse pinned boards.'} onClick={(e) => { e.stopPropagation(); pin(name, !isKept) }}>
            <svg viewBox="0 0 16 16" width="13" height="13" fill={isKept ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"><path d="M9.8 1.8 14.2 6.2 12.6 6.9 10 9.5 10.3 12.4 9 13.7 6.6 11.3 3 14.9 1.1 13 4.7 9.4 2.3 7 3.6 5.7 6.5 6 9.1 3.4z" /></svg>
          </button>
          {!b.closed && !isKept && <button title="Close. Nothing is deleted: it moves to Closed and reopens with one click." onClick={(e) => { e.stopPropagation(); shutOne(name) }}><Icon name="x" size={13} /></button>}
        </div>
        {moving === name && (
          <div className="bm-moveto" onClick={(e) => e.stopPropagation()}>
            <div className="bm-moveto-head">Move to</div>
            {studios.filter((st) => st !== studioOf(b)).map((st) => <button key={st} onClick={() => moveTo(name, st)}>{st} Studio</button>)}
            <input placeholder="New Studio…" value={newStudio} onChange={(e) => setNewStudio(e.target.value)}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') moveTo(name, newStudio); if (e.key === 'Escape') setMoving(null) }} />
          </div>
        )}
      </div>
    )
  }
  const nav = (key: string, text: string, n: number, st?: string) => renamingStudio && st === renamingStudio.from ? (
    <input key={key} className="bm-nav-edit" autoFocus value={renamingStudio.to} onChange={(e) => setRenamingStudio({ from: st, to: e.target.value })} onFocus={(e) => e.currentTarget.select()}
      onBlur={renameStudio} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') renameStudio(); if (e.key === 'Escape') setRenamingStudio(null) }} />
  ) : (
    <button key={key} className={`bm-nav${!searching && shownPane === key ? ' on' : ''}${dropOn === key ? ' drop' : ''}`} onClick={() => { setQ(''); setPane(key) }}
      {...(st ? drop(st) : {})} onDoubleClick={st ? () => setRenamingStudio({ from: st, to: st }) : undefined} title={st ? 'Double-click to rename. Drop a board here to move it in.' : undefined}>
      <span>{text}</span><span className="n">{n}</span>
    </button>
  )
  const paneTitle = searching ? `Results for "${q.trim()}"` : shownPane === PINNED ? 'Pinned' : shownPane === CLOSED ? 'Closed boards' : `${shownPane} Studio`

  return (
    <>
      <button className="board-btn" title="Switch, find, rename or close boards" onClick={() => setOpen(!open)}>
        <span className="board-btn-name">{board ? shownName(board) : 'Choose a board'}</span>
        <span className={`board-btn-caret${open ? ' up' : ''}`}><Icon name="chevron" size={11} /></span>
      </button>
      {open && <>
        <div className="bm-scrim" onPointerDown={() => setOpen(false)} />
        <div className="board-menu two" ref={menu} onPointerLeave={() => { if (hoverTimer.current) clearTimeout(hoverTimer.current) }}>
          <input className="bm-search" autoFocus placeholder={`Find a board (${boards.length})`} value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && right[0]) choose(right[0]) }} />
          <div className="bm-panes">
            <div className="bm-side">
              {pinned.length > 0 && nav(PINNED, 'Pinned', pinned.length)}
              <div className="bm-side-head">Studios</div>
              {studios.map((st) => nav(st, st, inStudio(st).length, st))}
              {shut.length > 0 && <><div className="bm-side-gap" />{nav(CLOSED, 'Closed', shut.length)}</>}
            </div>
            <div className="bm-main" onScroll={() => setHover(null)}>
              <div className="bm-main-head">{paneTitle}<span>{right.length}</span></div>
              {right.map(row)}
              {!right.length && <div className="bm-none">{searching ? `No board matches "${q}".` : 'No boards here yet. Drag one in from another Studio.'}</div>}
            </div>
          </div>
        </div>
        {hover && <PreviewCard name={hover.name} top={hover.top - 10} left={left} />}
      </>}
    </>
  )
}
