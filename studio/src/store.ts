import { create } from 'zustand'
import type { ArchivedSection, Comment, Design, Item } from '../shared/types'

export type Tool = 'move' | 'hand' | 'frame' | 'text' | 'rect' | 'ellipse' | 'note' | 'step' | 'section'
export interface Box { x: number; y: number; w: number; h: number }
export interface Guide { axis: 'x' | 'y'; pos: number; from: number; to: number }

export interface State {
  boards: { name: string; root: string; exists: boolean; closed?: boolean; empty?: boolean; title?: string; studio?: string }[]
  board: string
  root: string
  designs: Record<string, Design>
  order: string[]
  loaded: Record<string, string> // rev currently shown in each iframe
  comments: Comment[]
  sel: { design: string | null; sids: number[] }
  hover: { design: string; sid: number | null } | null
  editing: { design: string; sid: number } | null
  openComment: string | null
  tool: Tool
  space: boolean
  view: { x: number; y: number; z: number }
  size: { w: number; h: number }
  guides: Guide[]
  marquee: Box | null
  connected: boolean
  toast: string | null
  toastAction: { label: string; run: () => void } | null
  tick: number // bumped whenever a live document changes, so overlays re-measure
  // what to do once a design has reloaded: select `sid` (null = keep what is selected) and maybe start typing in it
  afterLoad: { design: string; sid: number | null; sids?: number[]; edit?: boolean; at?: { x: number; y: number } } | null
  renaming: string | null // the frame whose name is being typed
  // a piece is being dragged out of its frame: where it would land (`to`: a frame, or null for the bare board)
  drop: { to: string | null } | null
  ask: { title: string; body: string; ok: string; danger?: boolean; resolve: (v: boolean) => void } | null
  // planning objects (boxes, notes, sections, media, links, arrows): not part of any HTML file
  items: Record<string, Item>
  isel: string[] // selected planning objects (a design selection and an item selection never coexist)
  scaleMode: boolean // K: a corner drag scales anything proportionally (text always scales from a corner)
  dsel: string[] // several whole frames selected at once (drag a box on the board, or shift-click frames); empty otherwise
  alt: boolean // ⌥ held: measure from the selection to what the pointer is on
  iedit: { id: string; seed?: string } | null // the box whose text is being typed; seed: the key that started it
  notes: Record<string, string> // how to use a design or a clip (its <file>.md), by design id or item id
  notesOpen: string | null // the design or item whose notes are open in the drawer
  archived: ArchivedSection[] // sections put away: listed in the Archive drawer, one click puts them back
  archiveOpen: boolean
  using: string | null // a page being used like a web page (clicks, scrolling and typing go into it), not edited
}

export const useStore = create<State>(() => ({
  boards: [], board: '', root: '', designs: {}, order: [], loaded: {}, comments: [],
  sel: { design: null, sids: [] }, hover: null, editing: null, openComment: null, tool: 'move', space: false,
  view: { x: 80, y: 80, z: 0.3 }, size: { w: 800, h: 600 }, guides: [], marquee: null,
  connected: false, toast: null, toastAction: null, tick: 0, afterLoad: null, renaming: null, drop: null, ask: null,
  items: {}, isel: [], dsel: [], scaleMode: false, iedit: null, alt: false,
  notes: {}, notesOpen: null, archived: [], archiveOpen: false, using: null,
}))
export const get = useStore.getState
export const set = useStore.setState
export const bump = () => set({ tick: get().tick + 1 })
export const clientId = Math.random().toString(36).slice(2, 10)

let toastTimer: ReturnType<typeof setTimeout> | null = null
export function toast(msg: string, action?: { label: string; run: () => void }) {
  set({ toast: msg, toastAction: action || null })
  if (toastTimer) clearTimeout(toastTimer)
  // a message with a button stays long enough to click it
  toastTimer = setTimeout(() => set({ toast: null, toastAction: null }), action ? 12000 : Math.max(4500, msg.length * 60))
}

/** Where an export went, said plainly, with a button that opens Finder on it. */
export function exported(path: string | undefined, what = 'Exported') {
  if (!path) return toast(what)
  const folder = path.endsWith('/') // a folder of exports (slices) rather than one file
  const clean = path.replace(/\/$/, '')
  const home = clean.match(/^\/Users\/[^/]+\/(.*)$/)?.[1] || clean
  const msg = folder ? `${what} to ${home}` : `${what} to ${home.split('/').slice(0, -1).join('/') || 'your home folder'}: ${home.split('/').pop()}`
  toast(msg, { label: 'Show in Finder', run: () => { fetch('/api/reveal', { method: 'POST', body: JSON.stringify({ board: get().board, path: clean }) }) } })
}

/** In-app confirmation. Resolves true only when the user clicks the confirm button. */
export function ask(title: string, body: string, ok: string, danger = true): Promise<boolean> {
  return new Promise((resolve) => set({ ask: { title, body, ok, danger, resolve: (v) => { set({ ask: null }); resolve(v) } } }))
}

export function select(design: string | null, sids: number[] = []) {
  set({ sel: { design, sids }, openComment: null, ...(get().isel.length ? { isel: [] } : {}), ...(get().dsel.length ? { dsel: [] } : {}) })
}
/** Select whole frames (and keep the planning objects given): one frame is a normal frame selection. */
export function selectFrames(ids: string[], items: string[] = []) {
  set({ dsel: ids.length > 1 ? ids : [], sel: { design: ids.length === 1 && !items.length ? ids[0] : null, sids: [] }, isel: items, openComment: null })
}
