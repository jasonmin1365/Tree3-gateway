import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm, stat, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { Panel, loadState } from '../lib/panel.mjs'
import { buildServer } from '../lib/http.mjs'

async function environment(t) {
  const dir = await mkdtemp(join(tmpdir(), 'tree3-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const state = await loadState(dir)
  const panel = new Panel(state, {})
  return { dir, panel, file: join(state.path, 'network.json') }
}

test('failed batches leave both disk and in-memory state unchanged', async (t) => {
  const { panel, file } = await environment(t)
  const prev = await readFile(file, 'utf8')
  await assert.rejects(
    panel.action({
      kind: 'import',
      region: 'SG',
      revision: 0,
      text: 'http://public.example.test:1234\nnot-a-proxy',
    }),
    /第 2 行/,
  )
  assert.equal(await readFile(file, 'utf8'), prev)
  assert.deepEqual(panel.db.reservations, {})
  await assert.rejects(
    panel.action({
      kind: 'addSubs',
      revision: 0,
      items: [
        { name: 'A', url: 'https://feed.example.test/key' },
        { name: 'A', url: 'https://feed2.example.test/key' },
      ],
    }),
    /已存在/,
  )
  assert.equal(panel.db.draft.airports.length, 0)
  assert.equal((await stat(file)).mode & 0o777, 0o600)
})

test('concurrent and stale edits cannot replace a newer revision', async (t) => {
  const { panel, dir } = await environment(t)
  const batch = { kind: 'import', text: 'socks5://proxy.example.test:3210', region: 'JP', revision: 0 }
  const first = panel.action(batch)
  await assert.rejects(panel.action(batch), (e) => e.status === 409)
  await first
  await assert.rejects(panel.action(batch), (e) => e.status === 409)
  const { db } = await loadState(dir)
  assert.equal(db.draft.lines.length, 1)
  assert.equal(db.applied.lines.length, 0)
  await panel.action({ kind: 'discard', revision: 1 })
  assert.equal(panel.view().pending, false)
  assert.deepEqual(panel.view().reserved, [11001])
})

test('restore stages a draft, no state or secrets are exposed to the browser', async (t) => {
  const { panel } = await environment(t)
  await panel.action({
    kind: 'import',
    text: 'socks5://a:for-test-only@proxy.example.test:3210',
    region: 'JP',
    revision: 0,
  })
  panel.db.applied = structuredClone(panel.db.draft)
  await panel.action({ kind: 'backup', revision: 1 })
  panel.db.applied.lines = []
  await panel.action({ kind: 'restore', revision: 2, id: panel.db.snapshots[0].id })
  assert.equal(panel.db.draft.lines.length, 1)
  assert.equal(panel.db.applied.lines.length, 0)
  assert(!JSON.stringify(panel.view()).includes('for-test-only'))
})

test('unknown legacy files are preserved and no new state is published', async (t) => {
  const { dir, file } = await environment(t)
  await rm(file)
  const legacy = join(dir, 'active.yaml')
  await writeFile(legacy, 'mode: global\nproxies: []')
  await assert.rejects(loadState(dir), /旧配置/)
  assert.equal(await readFile(legacy, 'utf8'), 'mode: global\nproxies: []')
  await assert.rejects(stat(file), (e) => e.code === 'ENOENT')
})

test('public UI cannot forward arbitrary controller paths and API requires an authenticated same-origin session', async (t) => {
  const { panel } = await environment(t)
  const token = randomBytes(32).toString('hex')
  const server = buildServer(panel, token)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const call = (path, body, headers = {}) =>
    fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'X-Tree3': '1', 'Content-Type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined,
    })
  const html = await call('/')
  assert.equal(html.status, 200)
  assert(!(await html.text()).includes(token))
  assert.match(html.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  assert.equal((await call('/api/state')).status, 401)
  assert.equal((await call('/api/login', { token: 'wrong' })).status, 401)
  assert.equal((await call('/api/login', { token }, { origin: 'https://example.test' })).status, 403)
  assert.equal((await fetch(base + '/api/login', { method: 'POST' })).status, 404)
  const { session } = await (await call('/api/login', { token })).json()
  const headers = { authorization: 'Bearer ' + session }
  assert.equal((await call('/api/state', undefined, headers)).status, 200)
  assert.equal((await call('/api/control/profiles', undefined, headers)).status, 404)
  assert.equal((await call('/api/logout', {}, headers)).status, 200)
  assert.equal((await call('/api/state', undefined, headers)).status, 401)
})

test('testNode rejects unknown node id cleanly with PanelError', async (t) => {
  const { panel } = await environment(t)
  await assert.rejects(
    panel.action({ kind: 'testNode', id: 999999, revision: panel.db.revision }),
    (e) => e.status === 400 && /绑定到已应用的线路/.test(e.message),
  )
})
