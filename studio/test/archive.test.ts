import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Archive (a section off the canvas, files untouched), notes beside files, and INDEX.md in the board folder.
const PORT = 4632
const BASE = `http://127.0.0.1:${PORT}`
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'))
const folder = path.join(dir, 'designs')
let proc: ChildProcess

const call = async (url: string, body?: unknown) => (await fetch(BASE + url, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) })).json()
const until = async (ok: () => Promise<boolean>, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; ) { if (await ok()) return true; await new Promise((r) => setTimeout(r, 200)) } return false }
const ids = async () => ((await call('/api/board?board=P')).designs as { id: string }[]).map((d) => d.id).sort()

beforeAll(async () => {
  for (const f of ['Old batch/a.html', 'Old batch/b.html', 'New batch/c.html']) {
    fs.mkdirSync(path.dirname(path.join(folder, f)), { recursive: true })
    fs.writeFileSync(path.join(folder, f), '<!doctype html><div class="ad" style="width:1080px;height:1350px"><p>Hi</p></div>\n')
  }
  proc = spawn(path.resolve('node_modules/.bin/tsx'), ['server/index.ts'], { env: { ...process.env, STUDIO_PORT: String(PORT), STUDIO_DIR: dir }, stdio: 'ignore', detached: true })
  expect(await until(async () => { try { return (await fetch(`${BASE}/api/health`)).ok } catch { return false } }, 30000)).toBe(true)
  await call('/api/boards', { name: 'P', root: folder })
  // sections drawn around each folder, the old one large enough to cover the new one too (as happens on real boards)
  const b = await call('/api/board?board=P')
  const box = (pre: string) => { const ds = b.designs.filter((d: { id: string }) => d.id.startsWith(pre)); return { x: Math.min(...ds.map((d: { x: number }) => d.x)) - 100, y: Math.min(...ds.map((d: { y: number }) => d.y)) - 100 } }
  const o = box('Old batch/'), n = box('New batch/')
  await call('/api/items', { board: 'P', by: 'agent', put: [
    { id: 's_old', kind: 'section', text: 'Old batch', x: Math.min(o.x, n.x) - 50, y: Math.min(o.y, n.y) - 50, w: 40000, h: 40000 },
    { id: 's_new', kind: 'section', text: 'New batch', x: n.x, y: n.y, w: 1400, h: 1700 },
  ] })
}, 40000)
afterAll(() => { try { process.kill(-proc.pid!) } catch { /* gone */ }; fs.rmSync(dir, { recursive: true, force: true }) })

describe('archive', () => {
  it('puts a section away by its folder, leaves the files, and puts it back exactly', async () => {
    const before = (await call('/api/board?board=P')).designs
    const r = await call('/api/archive', { board: 'P', name: 'Old batch' })
    expect(r.ok).toBe(true)
    expect(r.archived.folders).toEqual(['Old batch/'])
    expect(await ids()).toEqual(['New batch/c.html']) // the overlapping section did not take the other folder
    expect(fs.existsSync(path.join(folder, 'Old batch/a.html'))).toBe(true)
    // a new file in the archived folder stays hidden
    fs.writeFileSync(path.join(folder, 'Old batch/d.html'), '<!doctype html><div class="ad"></div>\n')
    await new Promise((r) => setTimeout(r, 3500))
    expect(await ids()).toEqual(['New batch/c.html'])
    expect(fs.readFileSync(path.join(folder, 'Old batch/INDEX.md'), 'utf8')).toMatch(/archived/)
    expect(fs.readFileSync(path.join(folder, 'INDEX.md'), 'utf8')).toMatch(/## Archived/)
    expect((await call('/api/unarchive', { board: 'P', name: 'Old batch' })).ok).toBe(true)
    const after = (await call('/api/board?board=P')).designs
    for (const d of before) expect(after.find((x: { id: string }) => x.id === d.id)).toMatchObject({ x: d.x, y: d.y })
    expect(await ids()).toContain('Old batch/d.html')
    expect(fs.existsSync(path.join(folder, 'Old batch/INDEX.md'))).toBe(false)
    expect((await call('/api/board?board=P')).items.map((i: { id: string }) => i.id).sort()).toEqual(['s_new', 's_old'])
  }, 30000)
})

describe('archive chosen frames', () => {
  it('puts away just the frames picked, wherever they sit, and puts them back', async () => {
    const before = (await call('/api/board?board=P')).designs
    const r = await call('/api/archive', { board: 'P', designs: ['Old batch/a.html'] })
    expect(r.ok).toBe(true)
    expect(r.archived.name).toBe('a from Old batch')
    expect(await ids()).not.toContain('Old batch/a.html')
    expect(await ids()).toContain('Old batch/b.html')
    expect((await call('/api/board?board=P')).items.map((i: { id: string }) => i.id).sort()).toEqual(['s_new', 's_old'])
    expect((await call('/api/unarchive', { board: 'P', id: r.archived.id })).ok).toBe(true)
    const after = (await call('/api/board?board=P')).designs
    expect(after.find((x: { id: string }) => x.id === 'Old batch/a.html')).toMatchObject({ x: before.find((x: { id: string }) => x.id === 'Old batch/a.html').x })
  }, 20000)
})

describe('dragging out of a section', () => {
  it('takes the frame out: the section does not grow, and archiving the section leaves the frame', async () => {
    const b0 = await call('/api/board?board=P')
    const c = b0.designs.find((d: { id: string }) => d.id === 'New batch/c.html')
    const sec0 = b0.items.find((i: { id: string }) => i.id === 's_new')
    await call('/api/layout', { board: 'P', designs: [{ id: c.id, x: c.x + 90000, y: c.y }], from: [{ id: c.id, x: c.x, y: c.y }] })
    const b1 = await call('/api/board?board=P')
    expect(b1.items.find((i: { id: string }) => i.id === 's_new')).toMatchObject({ x: sec0.x, y: sec0.y, w: sec0.w, h: sec0.h })
    expect(b1.items.filter((i: { kind: string }) => i.kind === 'section').length).toBe(2)
    const r = await call('/api/archive', { board: 'P', name: 'New batch' })
    expect(r.archived.designs).toBe(0)
    expect(await ids()).toContain('New batch/c.html')
    await call('/api/unarchive', { board: 'P', id: r.archived.id })
    await call('/api/layout', { board: 'P', designs: [{ id: c.id, x: c.x, y: c.y }], from: [{ id: c.id, x: c.x + 90000, y: c.y }] })
  }, 20000)
})

describe('notes', () => {
  it('keeps notes beside the file and puts them in the plan and INDEX.md', async () => {
    const r = await call('/api/notes', { board: 'P', target: 'c.html', text: 'Use when the hook is a claim.' })
    expect(r.ok).toBe(true)
    expect(fs.readFileSync(path.join(folder, 'New batch/c.html.md'), 'utf8')).toBe('Use when the hook is a claim.\n')
    expect((await call('/api/board?board=P')).notes['New batch/c.html']).toMatch(/hook is a claim/)
    expect(await (await fetch(`${BASE}/api/plan?board=P`)).text()).toMatch(/How to use it[\s\S]*hook is a claim/)
    expect(fs.readFileSync(path.join(folder, 'INDEX.md'), 'utf8')).toMatch(/hook is a claim/)
    // an agent edits the file directly: the board picks it up
    fs.writeFileSync(path.join(folder, 'New batch/c.html.md'), 'Changed by an agent.\n')
    expect(await until(async () => /Changed by an agent/.test((await call('/api/board?board=P')).notes['New batch/c.html'] || ''))).toBe(true)
    await call('/api/notes', { board: 'P', target: 'c.html', text: '' })
    expect(fs.existsSync(path.join(folder, 'New batch/c.html.md'))).toBe(false)
  }, 20000)
})
