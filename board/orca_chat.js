// Orca's chat view (not the terminal) for a Claude session, through Orca's own runtime client.
//   open <worktree> <claude session id>   reopen the session as an Orca chat; prints {"sessionId","tabId"}
//   activate <worktree> <tab id>          bring a tab to the front
//   send <chat session id> <text>         type a message into a chat
//   stop <chat session id>                stop what it is doing (Esc)
const APP = '/Applications/Orca.app/Contents/Resources/app.asar.unpacked/out'
const { RuntimeClient } = require(`${APP}/cli/runtime/client.js`)
const m = require(`${APP}/shared/agent-session/lifecycle/operations/structured-agent-session-mutation.js`)
const crypto = require('crypto')
const client = new RuntimeClient(undefined, undefined, null, null)
const opId = () => m.createStructuredAgentSessionOperationId(crypto.randomUUID)
const envelope = (sessionId, method, fields) => ({ sessionId, clientOperationId: opId(), expectedRuntimeFence: null, payloadFingerprint: m.structuredAgentSessionPayloadFingerprint({ method, sessionId, fields }) })
const refused = (r) => r?.result?.ok === false ? (r.result.refusal?.message || r.result.refusal?.code || 'Orca refused') : null
const out = (o) => { console.log(JSON.stringify(o)); process.exit(0) }
const [cmd, a, b] = process.argv.slice(2)
const run = async () => {
  if (cmd === 'open') {
    const sessionId = crypto.randomUUID(), resumeFrom = { providerSessionId: b }
    const env = { ...envelope(sessionId, 'x', {}), payloadFingerprint: m.structuredAgentSessionCreateFingerprint({ sessionId, worktree: a, agent: 'claude', resumeFrom }) }
    const r = await client.call('agentSession.create', { envelope: env, worktree: a, agent: 'claude', resumeFrom })
    const no = refused(r); if (no) return out({ error: no, reason: r.result.refusal?.details?.reason })
    const id = r.result.value?.sessionId || sessionId
    return out({ sessionId: id, tabId: `agent-session:${id}` })
  }
  if (cmd === 'activate') { await client.call('session.tabs.activate', { worktree: a, tabId: b, notifyClients: true }); return out({ ok: true }) }
  if (cmd === 'send') {
    const body = { kind: 'message', role: 'user', blocks: [{ type: 'text', text: b }] }
    const r = await client.call('agentSession.send', { envelope: envelope(a, 'agentSession.send', { body }), body })
    const no = refused(r); return out(no ? { error: no } : { ok: true })
  }
  if (cmd === 'stop') {
    const r = await client.call('agentSession.cancel', { envelope: envelope(a, 'agentSession.cancel', {}) })
    const no = refused(r); return out(no ? { error: no } : { ok: true })
  }
  out({ error: `unknown command ${cmd}` })
}
run().catch((e) => out({ error: e.message || String(e), code: e.code }))
