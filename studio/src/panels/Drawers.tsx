// Two small drawers on the board.
// Notes: how to use a design or a clip (when, why, how to apply it). Kept beside the file as <file>.md, so agents read
//   the same words (studio plan, INDEX.md). Closed by default: the board stays clean, the notes are one click away.
// Archive: sections put away. Off the canvas and not loaded, files untouched; one click puts a section back.
import { useEffect, useRef, useState } from 'react'
import { renderMd } from '../md'
import { saveNotes, unarchive } from '../net'
import { get, set, toast, useStore } from '../store'
import { zoomToBox } from '../commands'
import { markSeen, unseen } from '../whatsnew'

const nameOfKey = (key: string) => {
  const s = get()
  const d = s.designs[key]
  if (d) return d.title || key.replace(/\/index(-9x16)?\.html$/, '$1').split('/').slice(-2).join('/')
  const it = s.items[key]
  return it ? it.text || (it.src || '').split('/').pop() || it.kind : key
}
const fileOfKey = (key: string) => {
  const s = get()
  const rel = s.designs[key] ? key : s.items[key]?.src
  return rel ? `${s.root}/${rel}.md` : ''
}

export function NotesDrawer() {
  const key = useStore((s) => s.notesOpen)
  const text = useStore((s) => (key ? s.notes[key] || '' : ''))
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { setEditing(!text); setDraft(text) }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!editing) setDraft(text) }, [text, editing])
  useEffect(() => { const t = area.current; if (editing && t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length) } }, [editing, key])
  if (!key) return null
  const save = async () => {
    if (draft === text) { setEditing(!draft); return }
    const r = await saveNotes(key, draft)
    if (r.ok === false) { toast(r.error || 'Could not save the notes'); return }
    set({ notes: { ...get().notes, ...(draft.trim() ? { [key]: draft } : {}) } })
    if (!draft.trim()) { const n = { ...get().notes }; delete n[key]; set({ notes: n }) }
    setEditing(!draft.trim())
  }
  return (
    <div className="drawer notes-drawer" onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
      <div className="drawer-head">
        <div>
          <div className="drawer-title">How to use: {nameOfKey(key)}</div>
          <div className="drawer-sub" title={fileOfKey(key)}>Agents read this too (studio plan, INDEX.md)</div>
        </div>
        <button className="ghost" onClick={() => { if (editing) save(); set({ notesOpen: null }) }} title="Close (Esc)">✕</button>
      </div>
      {editing
        ? <>
            <textarea ref={area} className="notes-edit" value={draft} placeholder={'When to use it, what it is for, how to apply it, what to avoid.\n\nMarkdown works: **bold**, - lists, # headings.'}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save() } if (e.key === 'Escape') { e.preventDefault(); save() } }} />
            <div className="row drawer-foot">
              <span className="drawer-sub">⌘↵ to save</span>
              <button className="ghost" onClick={() => { setDraft(text); setEditing(!text) }}>Cancel</button>
              <button className="primary" onClick={save}>Save</button>
            </div>
          </>
        : <>
            <div className="notes-view md" dangerouslySetInnerHTML={{ __html: renderMd(text) }} />
            <div className="row drawer-foot"><button className="ghost" onClick={() => setEditing(true)}>Edit</button></div>
          </>}
    </div>
  )
}

export function ArchiveDrawer() {
  const list = useStore((s) => s.archived)
  const open = useStore((s) => s.archiveOpen)
  const [busy, setBusy] = useState('')
  if (!list.length) return null
  const restore = async (id: string, name: string) => {
    setBusy(id)
    const r = await unarchive(id)
    setBusy('')
    if (r.ok === false) return toast(r.error || 'Could not put it back')
    toast(`"${name}" is back on the board`)
    if (get().archived.length <= 1) set({ archiveOpen: false })
    const sec = Object.values(get().items).find((i) => i.kind === 'section' && i.text === name)
    if (sec) zoomToBox(sec)
  }
  return (
    <div className="archive-wrap" onPointerDown={(e) => e.stopPropagation()}>
      {open && (
        <div className="drawer archive-drawer" onWheel={(e) => e.stopPropagation()}>
          <div className="drawer-head"><div className="drawer-title">Archived sections</div><button className="ghost" onClick={() => set({ archiveOpen: false })}>✕</button></div>
          <div className="drawer-sub">Not on the canvas and not loaded, so the board stays fast. The files are untouched.</div>
          {list.map((a) => (
            <div key={a.id} className="archive-row">
              <div><div className="archive-name">{a.name}</div><div className="drawer-sub">{a.designs} designs · {a.items} board objects · {new Date(a.at).toLocaleDateString()}</div></div>
              <button className="ghost" disabled={busy === a.id} onClick={() => restore(a.id, a.name)}>{busy === a.id ? '…' : 'Put back'}</button>
            </div>
          ))}
        </div>
      )}
      <button className={`archive-btn${open ? ' on' : ''}`} onClick={() => set({ archiveOpen: !open })} title="Sections you put away">Archived ({list.length})</button>
    </div>
  )
}

/** Once per update: what changed since this browser last opened Studio. */
export function WhatsNewModal() {
  const [list, setList] = useState(unseen)
  if (!list.length) return null
  const close = () => { markSeen(); setList([]) }
  return (
    <div className="modal-back" onPointerDown={(e) => { if (e.target === e.currentTarget) close() }} onKeyDown={(e) => { if (e.key === 'Escape') close() }}>
      <div className="modal whatsnew" role="dialog" aria-modal="true">
        <h3>What’s new in Studio</h3>
        <div className="whatsnew-body">
          {list.map((w) => (
            <div key={w.id}>
              <div className="drawer-sub">{w.date}</div>
              <ul>{w.items.map((t, i) => <li key={i} dangerouslySetInnerHTML={{ __html: renderMd(t).replace(/^<p>|<\/p>$/g, '') }} />)}</ul>
            </div>
          ))}
        </div>
        <div className="row"><button className="primary" autoFocus onClick={close}>Got it</button></div>
      </div>
    </div>
  )
}

/** A newer Studio is waiting on GitHub: one click updates, restarts and reloads (What's new then says what changed). */
export function UpdateBanner() {
  const [info, setInfo] = useState<{ available: boolean; behind: number } | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'restart'>('idle')
  const [error, setError] = useState('')
  const [later, setLater] = useState(false)
  useEffect(() => {
    const look = () => fetch('/api/update').then((r) => r.json()).then(setInfo).catch(() => { /* Studio restarting */ })
    look()
    const t = setInterval(look, 10 * 60_000)
    return () => clearInterval(t)
  }, [])
  if (!info?.available || later) return null
  const go = async () => {
    setState('busy'); setError('')
    const boot = await fetch('/api/health').then((r) => r.json()).then((h) => h.boot).catch(() => 0)
    const r = await fetch('/api/update', { method: 'POST', body: '{}' }).then((x) => x.json()).catch(() => ({ ok: false, error: "Couldn't reach Studio" }))
    if (!r.ok) { setState('idle'); setError(r.error || 'The update did not work'); return }
    setState('restart')
    // wait for the new Studio to answer, then load it
    for (let i = 0; i < 240; i++) {
      await new Promise((ok) => setTimeout(ok, 500))
      const h = await fetch('/api/health').then((x) => x.json()).catch(() => null)
      if (h?.boot && h.boot !== boot) { location.reload(); return }
    }
    setState('idle'); setError('Studio did not come back. Reload the page in a minute.')
  }
  return (
    <div className="update-bar" onPointerDown={(e) => e.stopPropagation()}>
      <span>{state === 'busy' ? 'Updating Studio…' : state === 'restart' ? 'Restarting Studio…' : error || 'A new version of Studio is ready.'}</span>
      {state === 'idle' && <button className="primary" onClick={go}>{error ? 'Try again' : 'Update'}</button>}
      {state === 'idle' && <button className="ghost" title="Hide until the next time Studio opens" onClick={() => setLater(true)}>Later</button>}
    </div>
  )
}
