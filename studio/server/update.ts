// Updates from GitHub, for the people who use Studio from a clone of the repo.
// Every half hour Studio fetches (it never changes anything by itself). When commits that touch Studio are waiting,
// the editor shows "Update"; one click moves the clone forward (fast-forward only), installs packages if they
// changed, and restarts Studio. The page reloads and What's new says what changed.
// Never risky: no merge, no rebase, no stash. Local commits, or local edits to a file the update changes, and it
// stops and says so instead.
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export interface UpdateInfo { available: boolean; behind: number; files: number; error?: string; checked?: number }

const run = (cwd: string, cmd: string, args: string[], ms = 60_000) =>
  new Promise<string>((ok, bad) => execFile(cmd, args, { cwd, timeout: ms, maxBuffer: 16 << 20, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (e, out, err) => (e ? bad(new Error((err || e.message).trim())) : ok(out.trim()))))

export function updater(appDir: string) {
  const git = (args: string[], ms?: number) => run(appDir, 'git', args, ms)
  let info: UpdateInfo = { available: false, behind: 0, files: 0 }
  let root = '', rel = ''
  let busy = false

  async function setup(): Promise<boolean> {
    if (root) return true
    try {
      root = await git(['rev-parse', '--show-toplevel'])
      rel = path.relative(root, appDir) || '.'
      await git(['rev-parse', '--abbrev-ref', '@{u}']) // a branch that follows GitHub
      return true
    } catch { root = ''; return false }
  }

  /** Fetch, then: how far behind, and does anything waiting touch Studio? */
  async function check(): Promise<UpdateInfo> {
    if (busy || !(await setup())) return info
    try {
      await git(['fetch', '--quiet', 'origin'], 90_000)
      const behind = Number(await git(['rev-list', '--count', 'HEAD..@{u}']))
      const files = behind ? (await git(['diff', '--name-only', 'HEAD', '@{u}', '--', `:(top)${rel}`])).split('\n').filter(Boolean).length : 0
      info = { available: files > 0, behind, files, checked: Date.now() }
    } catch (e) {
      info = { ...info, error: `Could not check GitHub: ${(e as Error).message.split('\n')[0]}`, checked: Date.now() }
    }
    return info
  }

  /** Move forward to GitHub's version. Resolves when the files are in place; the caller restarts. */
  async function apply(): Promise<{ ok: boolean; error?: string; packages?: boolean }> {
    if (busy) return { ok: false, error: 'Already updating' }
    if (!(await setup())) return { ok: false, error: 'This copy of Studio is not a git clone' }
    busy = true
    try {
      await git(['fetch', '--quiet', 'origin'], 90_000)
      const ahead = Number(await git(['rev-list', '--count', '@{u}..HEAD']))
      if (ahead) return { ok: false, error: `This copy has ${ahead > 1 ? `${ahead} commits` : 'a commit'} not on GitHub yet. Push them first (or ask Claude to update Studio).` }
      const incoming = new Set((await git(['diff', '--name-only', 'HEAD', '@{u}'])).split('\n').filter(Boolean))
      if (!incoming.size) return { ok: true }
      // local edits are fine, unless the update changes the same file
      const dirty = (await git(['status', '--porcelain', '-z'])).split('\0').filter(Boolean).map((l) => l.slice(3))
      const clash = dirty.filter((f) => incoming.has(f))
      if (clash.length) return { ok: false, error: `You have unsaved changes in ${clash.slice(0, 3).join(', ')}${clash.length > 3 ? ` and ${clash.length - 3} more` : ''}, which the update also changes. Ask Claude to update Studio.` }
      const pkg = [...incoming].some((f) => f === `${rel}/package.json` || f === `${rel}/package-lock.json`)
      await git(['merge', '--ff-only', '--quiet', '@{u}'], 120_000)
      if (pkg) await run(appDir, 'npm', ['install', '--no-audit', '--no-fund'], 600_000)
      info = { available: false, behind: 0, files: 0, checked: Date.now() }
      return { ok: true, packages: pkg }
    } catch (e) {
      return { ok: false, error: (e as Error).message.split('\n').slice(0, 3).join(' ') }
    } finally { busy = false }
  }

  /** Start again on the new code: launchd brings the service back by itself; a hand-started server starts its successor. */
  function restart(log: string, exit: () => void) {
    const launchd = process.env.XPC_SERVICE_NAME && process.env.XPC_SERVICE_NAME !== '0'
    if (!launchd) {
      const out = fs.openSync(log, 'a')
      // the successor waits for this one to let go of the port
      spawn('/bin/sh', ['-c', 'sleep 1.5; exec "$0" server/index.ts', path.join(appDir, 'node_modules/.bin/tsx')], { cwd: appDir, detached: true, stdio: ['ignore', out, out], env: process.env }).unref()
    }
    setTimeout(exit, 300) // (saves every open board first)
  }

  return { check, apply, restart, get info() { return info } }
}
