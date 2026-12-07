import { applyGrade, closeGrade, copyImage, useGrade } from './grade'
import { adoptClip, align, groupSelection, ungroupSelection, clipText, copy, copyFrames, duplicateFrames, pasteFrames, selectedFrames, deleteSelection, removeDesigns, style, duplicate, editSelected, finishEditing, fitAll, fitSelection, insertImages, nudge, paste, redo, selectParent, undo, undoStyle, zOrder, zoomTo } from './commands'
import { get, select, selectFrames, set, toast, type Tool } from './store'
import { addFiles, addLink, addMedia, copyItems, duplicateItems, flipItems, hasItemClip, looksLikeUrl, mediaFiles, nudgeItems, pasteItems, removeItems, selectAllItems, selectItems, startEdit, viewCenter } from './items'
import { elOf, isPage, piecesOf, sidOf } from './dom'
import { useAi } from './ai'

const TOOL_KEYS: Record<string, Tool> = { v: 'move', h: 'hand', f: 'frame', t: 'text', r: 'rect', o: 'ellipse', c: 'note', b: 'step', s: 'section' }
// Typing means a text field. A dropdown or colour swatch that still has focus after a choice must not swallow ⌘Z, ⌫ and the arrows.
const NOT_TEXT = new Set(['color', 'checkbox', 'radio', 'range', 'file', 'button', 'submit'])
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !NOT_TEXT.has((t as HTMLInputElement).type)))

/** Keys for selected planning objects. Runs before the design shortcuts and keeps them from acting on a design. */
function itemKeys(e: KeyboardEvent) {
  const s = get()
  if (typing(e.target) || s.ask || s.editing || !s.isel.length) return
  if (useAi.getState().expand || useAi.getState().crop) return // Esc / Enter belong to the expand frame
  const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase()
  const one = s.isel.length === 1 ? s.items[s.isel[0]] : null
  const take = () => { e.preventDefault(); e.stopImmediatePropagation() }
  if (k === 'backspace' || k === 'delete') { if (!e.repeat) { removeItems(s.isel); if (s.dsel.length) removeDesigns(s.dsel) } return take() }
  if (k === 'escape') { selectItems([]); return take() }
  if (k === 'enter' && one && one.kind !== 'arrow' && (one.kind === 'box' || one.kind === 'text' || one.kind === 'section')) { startEdit(one.id); return take() }
  if (k.startsWith('arrow') && !mod) { const d = e.shiftKey ? 50 : 10; nudgeItems(k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0, k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0); return take() }
  if (mod && k === 'd') { duplicateItems(); return take() }
  if (mod && (k === 'c' || k === 'x')) { copyItems(k === 'x'); if (k === 'c' && one?.kind === 'image') copyImage({ kind: 'item', id: one.id }); return take() } // (never the design copy: no design is selected); a picture also goes on the Mac's clipboard
  if (e.shiftKey && !mod && (k === 'h' || k === 'v')) { flipItems(k === 'h' ? 'x' : 'y'); return take() }
  // just made a box (or picked an empty one) and started typing: the key goes into it
  if (!mod && !e.altKey && e.key.length === 1 && one && (one.kind === 'box' || one.kind === 'text') && !one.text) { startEdit(one.id, e.key); return take() }
}

export function installKeys() {
  // A trackpad pinch (or ⌘/ctrl + scroll) over a panel or the toolbar would zoom the whole page and push the panels out
  // of view. Only the canvas zooms (it handles its own pinch); everywhere else the page stays at 100%.
  window.addEventListener('wheel', (e) => { if (e.ctrlKey && !(e.target as Element)?.closest?.('.canvas')) e.preventDefault() }, { passive: false })
  for (const g of ['gesturestart', 'gesturechange', 'gestureend']) window.addEventListener(g, (e) => e.preventDefault(), { passive: false })
  // the Grade panel is open: Esc cancels it (the picture goes back), ⌘Enter applies; before any other shortcut
  window.addEventListener('keydown', (e) => {
    if (!useGrade.getState().target) return
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeGrade() }
    else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopImmediatePropagation(); applyGrade() }
  }, true)
  window.addEventListener('keydown', itemKeys, true)
  const down = (e: KeyboardEvent) => {
    if (typing(e.target) && !get().ask) { if (e.key === 'Escape') (e.target as HTMLElement).blur(); return }
    const s = get()
    if (s.ask) { if (e.key === 'Escape') s.ask.resolve(false); return } // a question is open: nothing else fires
    if (e.key === 'Escape' && (s.using || s.notesOpen || s.archiveOpen)) { set({ using: null, notesOpen: null, archiveOpen: false }); e.preventDefault(); return }
    const mod = e.metaKey || e.ctrlKey
    const k = e.key.toLowerCase()
    const done = () => e.preventDefault()
    // copy is being edited (focus may be on the panel): no shortcut may delete or move it. ⌘Z takes back the last restyle of the selected words.
    if (s.editing) { if (e.key === 'Escape') { finishEditing(); done() } else if (mod && k === 'z' && !e.shiftKey) { undoStyle(); done() } return }
    if (e.code === 'Space') { if (!s.space) set({ space: true }); return done() }
    if (mod && k === 'z') { e.shiftKey ? redo() : undo(); return done() }
    if (mod && k === 'c') {   // a whole frame, or what is selected inside one; a picture also goes on the Mac's clipboard
      if (!copyFrames()) copy()
      const d = s.sel.design, lone = d && !s.sel.sids.length && s.designs[d]?.loose ? piecesOf(d) : []
      const pic = d ? (s.sel.sids.length === 1 ? elOf(d, s.sel.sids[0]) : lone.length === 1 ? lone[0] : null) : null
      if (d && pic?.tagName === 'IMG') copyImage({ kind: 'el', design: d, sid: sidOf(pic) })
      return done()
    }
    if (mod && k === 'x') { if (s.sel.sids.length) { copy(); deleteSelection() } return done() } // never the whole design
    if (mod && k === 'd') { if (selectedFrames().length) duplicateFrames(); else duplicate(); return done() }
    if (mod && k === 'g' && s.sel.sids.length) { e.shiftKey ? ungroupSelection() : groupSelection(); return done() }
    // align and distribute, as in Figma (on a Mac ⌥ turns the letter into a symbol, so read the key itself)
    if (e.altKey && !e.metaKey && s.sel.sids.length) {
      const how = e.ctrlKey ? ({ KeyH: 'hspace', KeyV: 'vspace' } as const)[e.code as 'KeyH'] : ({ KeyA: 'left', KeyD: 'right', KeyW: 'top', KeyS: 'bottom', KeyH: 'hcenter', KeyV: 'vcenter' } as const)[e.code as 'KeyA']
      if (how) { align(how); return done() }
    }
    if (mod && k === 'a') { // everything in the selected ad, else every planning object on the board
      if (s.sel.design && !s.designs[s.sel.design]?.loose) select(s.sel.design, piecesOf(s.sel.design).map(sidOf))
      else { selectAllItems(); selectFrames(get().order.filter((id) => !get().designs[id]?.loose), get().isel) }
      return done()
    }
    if (mod && k === '0') { zoomTo(1); return done() }
    if (mod && (k === '=' || k === '+')) { zoomTo(s.view.z * 1.25); return done() }
    if (mod && k === '-') { zoomTo(s.view.z / 1.25); return done() }
    if (mod && k === ']') { zOrder('forward'); return done() }
    if (mod && k === '[') { zOrder('backward'); return done() }
    if (mod) return
    if (e.shiftKey && e.code === 'Digit1') { fitAll(); return done() }
    if (e.shiftKey && (k === 'h' || k === 'v') && s.sel.design) { // flip, as in Figma
      const els = (s.sel.sids.length ? s.sel.sids.map((x) => elOf(s.sel.design!, x)) : s.designs[s.sel.design]?.loose ? piecesOf(s.sel.design) : []).filter(Boolean) as HTMLElement[]
      for (const el of els) {
        const sc = getComputedStyle(el).scale, [a, b] = sc && sc !== 'none' ? sc.split(' ').map(Number) : [1, 1]
        const fx = k === 'h' ? -a : a, fy = k === 'v' ? -(b ?? a) : (b ?? a)
        style(s.sel.design, [el], { scale: fx === 1 && fy === 1 ? null : `${fx} ${fy}` }, true)
      }
      return done()
    }
    if (e.shiftKey && e.code === 'Digit2') { fitSelection(); return done() }
    if (k === ']') { zOrder('front'); return done() }
    if (k === '[') { zOrder('back'); return done() }
    if (k === '+' || k === '=') { zoomTo(s.view.z * 1.25); return done() }
    if (k === '-') { zoomTo(s.view.z / 1.25); return done() }
    if (k === 'backspace' || k === 'delete') { if (!e.repeat) { if (s.dsel.length) removeDesigns(s.dsel); else deleteSelection() } return done() } // a held key deletes one thing, not the next and then the design
    if (k === 'escape' && s.dsel.length) { select(null); return done() }
    if (k === 'escape') { if (s.openComment) set({ openComment: null }); else if (s.tool !== 'move') set({ tool: 'move' }); else if (s.sel.sids.length) selectParent(); else select(null); return done() }
    if (k === 'enter' && e.shiftKey) { selectParent(); return done() }
    if (k === 'enter' && s.sel.design && s.sel.sids.length) { // a group (or any container that is not copy): select what is inside it
      const kids = s.sel.sids.flatMap((x) => { const el = elOf(s.sel.design!, x); return el && el.hasAttribute('data-group') ? Array.from(el.children).filter((c) => c.hasAttribute('data-sid')).map(sidOf) : [] })
      if (kids.length) { select(s.sel.design, kids); return done() }
    }
    if (k === 'enter') { editSelected(); return done() }
    if (k === 'tab' && s.sel.design && s.sel.sids.length === 1) { // the next (⇧: previous) piece beside it
      const el = elOf(s.sel.design, s.sel.sids[0]), sibs = el?.parentElement ? Array.from(el.parentElement.children).filter((c) => c.hasAttribute('data-sid') && getComputedStyle(c).display !== 'none' && !['STYLE', 'SCRIPT'].includes(c.tagName)) : []
      const i = el ? sibs.indexOf(el) : -1
      if (i >= 0 && sibs.length > 1) select(s.sel.design, [sidOf(sibs[(i + (e.shiftKey ? -1 : 1) + sibs.length) % sibs.length])])
      return done()
    }
    if (k.startsWith('arrow')) {
      const d = e.shiftKey ? 10 : 1
      nudge(k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0, k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0)
      return done()
    }
    if (!e.shiftKey && !e.altKey && k === 'k') { set({ tool: 'move', scaleMode: !s.scaleMode }); toast(s.scaleMode ? 'Scale off: corners resize as usual' : 'Scale (K): drag a corner to scale anything proportionally. V or K turns it off.'); return done() }
    if (!e.shiftKey && !e.altKey && TOOL_KEYS[k]) { set({ tool: TOOL_KEYS[k], ...(k === 'v' ? { scaleMode: false } : {}) }); return done() }
  }
  window.addEventListener('keydown', down)
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') set({ space: false }); if (e.key === 'Alt') set({ alt: false }) })
  window.addEventListener('keydown', (e) => { if (e.key === 'Alt' && !get().alt && !typing(e.target)) set({ alt: true }) })
  window.addEventListener('blur', () => set({ space: false, alt: false }))
  const images = (dt: DataTransfer | null) => [...(dt?.files || [])].filter((f) => f.type.startsWith('image/'))
  const toSelected = (files: File[]) => {
    const s = get()
    const d = s.sel.design ? s.designs[s.sel.design] : null
    if (d) insertImages(d.id, files, { x: d.x + d.w / 2, y: d.y + d.h / 2 })
    else insertImages(null, files, { x: (s.size.w / 2 - s.view.x) / s.view.z, y: (s.size.h / 2 - s.view.y) / s.view.z }) // nothing selected: onto the board, in the middle of the view
  }
  window.addEventListener('paste', (e) => {
    if (typing(e.target) || get().editing) return
    const files = images(e.clipboardData)
    e.preventDefault()
    const other = [...(e.clipboardData?.files || [])].filter((f) => !mediaFiles([f]).length)
    if (other.length && !files.length) { addFiles(other, viewCenter()); return } // a spreadsheet, PDF... copied in Finder
    const pasted = e.clipboardData?.getData('text/plain') || ''
    if (hasItemClip(pasted) && !files.length && pasteItems()) return // planning objects copied here
    if (!files.length && looksLikeUrl(pasted) && !get().sel.sids.length) { addLink(pasted); return } // a link pasted onto the board
    if (files.length && !get().sel.design) { addMedia(mediaFiles(files), viewCenter()); return } // a screenshot pasted onto the bare board
    // an element copied here (⌘C) wins over a screenshot still sitting on the clipboard from earlier
    const text = e.clipboardData?.getData('text/plain') || ''
    if (text.startsWith('studio-frames:')) { pasteFrames(text); return } // whole frames
    const ours = adoptClip(text) // a copy from this tab, another tab, or another board
    if (files.length && !ours) toSelected(files)
    else paste()
  })
  // A file dropped beside the canvas (on a panel, the toolbar) would make the browser open it in place of Studio.
  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault() })
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e) || e.defaultPrevented) return // the canvas took it
    e.preventDefault()
    const files = images(e.dataTransfer)
    if (files.length) toSelected(files) // a near miss still lands the picture
    const other = [...(e.dataTransfer?.files || [])].filter((f) => !mediaFiles([f]).length)
    if (other.length) addFiles(other, viewCenter())
  })
}
