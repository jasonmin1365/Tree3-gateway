// Executed only inside a temporary, network-isolated Docker container.
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import http from 'node:http'
import net from 'node:net'
import dgram from 'node:dgram'
import { stat, readFile } from 'node:fs/promises'
import { change } from '../lib/model.mjs'
import { loadState, atomic } from '../lib/panel.mjs'
import { parseFeed } from '../lib/subscriptions.mjs'

assert.equal(process.env.TREE3_ISOLATED_TEST, 'yes')
const env = {
  ...process.env,
  CONTROL_TOKEN: randomBytes(32).toString('hex'),
  CLASH_SECRET: randomBytes(32).toString('hex'),
}
const auth = { 'x-tree3': '1', 'content-type': 'application/json' }
const address = 'http://127.0.0.1:8080'
const secret = 'synthetic-secret-for-container'
let session, revision, app
const handles = []
async function listen(server, port = 0) {
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  handles.push(server)
  return server.address().port
}
async function request(path, body, expected = 200) {
  const response = await fetch(address + '/api/' + path, {
    headers: { ...auth, authorization: 'Bearer ' + session },
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(32000),
  })
  const data = await response.json()
  assert.equal(response.status, expected, data.error ?? path)
  const state = data.state ?? data
  revision = state.revision ?? revision
  assert(!JSON.stringify(data).includes(secret))
  return state
}
const act = (kind, body = {}, code = 200) => request('action', { kind, revision, ...body }, code)
const apply = (code = 200) => act('apply', { confirm: true, disconnect: true }, code)

async function launch() {
  app = spawn(process.execPath, ['lib/server.mjs'], { env, stdio: 'inherit' })
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(address + '/health')).ok) break
    } catch {}
    await delay(200)
  }
  session = (await request('login', { token: env.CONTROL_TOKEN })).session
  return request('state')
}
async function stop() {
  if (app?.exitCode === null && !app.signalCode) {
    const exited = once(app, 'exit')
    app.kill()
    await exited
  }
}
const counters = { homeA: 0, homeB: 0, airport: 0, origin: 0 }
function relay(key, expectedPort) {
  const proxy = http.createServer()
  proxy.on('connect', (req, socket, head) => {
    counters[key]++
    assert.equal(Number(req.url.split(':').at(-1)), expectedPort)
    const target = net.connect(expectedPort, '127.0.0.1', () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      target.write(head)
      target.pipe(socket).pipe(target)
    })
    target.on('error', () => socket.destroy())
    socket.on('error', () => target.destroy())
  })
  return proxy
}
function through(port, origin) {
  return new Promise((resolve) => {
    const req = http.get(
      {
        host: '127.0.0.1',
        port,
        path: 'http://127.0.0.1:' + origin + '/test',
        agent: false,
        headers: { Host: '127.0.0.1:' + origin, Connection: 'close' },
        signal: AbortSignal.timeout(3500),
      },
      (resp) => {
        let body = ''
        resp.on('data', (b) => (body += b))
        resp.on('end', () => resolve(body === 'fixture-ok'))
        resp.on('error', () => resolve(false))
      },
    )
    req.on('error', () => resolve(false))
  })
}
try {
  // The kernel resolves proxy names with its own DNS client. Supply an isolated
  // authoritative fixture for one A record, with neither external DNS nor hosts hacks.
  const dns = dgram.createSocket('udp4')
  dns.on('message', (query, src) => {
    const last = query.indexOf(0, 12)
    const question = query.subarray(0, last + 5)
    const answer = query.readUInt16BE(last + 1) === 1
    question.writeUInt16BE(0x8180, 2)
    question.writeUInt16BE(answer ? 1 : 0, 6)
    question.writeUInt32BE(0, 8)
    const response = answer
      ? Buffer.concat([question, Buffer.from('c00c000100010000003c00047f000001', 'hex')])
      : question
    dns.send(response, src.port, src.address)
  })
  dns.bind(53, '127.0.0.1')
  await once(dns, 'listening')
  handles.push(dns)
  const origin = await listen(
    http.createServer((req, res) => {
      counters.origin++
      res.end('fixture-ok')
    }),
  )
  const homeA = relay('homeA', origin),
    homeB = relay('homeB', origin)
  const aPort = await listen(homeA),
    bPort = await listen(homeB)
  const airport = relay('airport', bPort)
  const hopPort = await listen(airport)
  const { db } = await loadState('/data')
  const subscription = `https://feed.example.test/?token=${secret}`
  await change(
    db,
    {
      kind: 'addSubs',
      items: [
        { name: 'One', url: subscription, active: true },
        { name: 'Two', url: 'https://two.example.test/' },
      ],
    },
    async () =>
      parseFeed(`proxies:\n  - {name: Test, type: http, server: fixture.example.test, port: ${hopPort}}`),
  )
  const sub = db.draft.airports[0]
  const line = (name, remote, front = 0) => ({
    name,
    proto: 'HTTP',
    host: 'fixture.example.test',
    remote,
    region: 'SG',
    front,
  })
  await change(db, { kind: 'line', ...line('A', aPort) })
  await change(db, { kind: 'line', ...line('B', bPort, sub.nodes[0].id) })
  await atomic('/data/tree3/network.json', db)
  const initial = await launch()
  assert.equal(initial.live.version, 'v1.19.36')
  assert.equal(initial.airports.length, 2)
  assert.equal(initial.airports[1].active, false)
  assert.equal(initial.applied.length, 0)
  assert.equal((await stat('/data/tree3/network.json')).mode & 0o777, 0o600)
  await act('apply', { confirm: true, revision: revision - 1 }, 409)
  assert.deepEqual(
    (await apply()).applied.map((a) => a.port),
    [11001, 11002],
  )
  assert(await through(11001, origin), 'first listener must use home A')
  assert(await through(11002, origin), 'second listener must use airport then home B')
  assert.deepEqual(counters, { homeA: 1, homeB: 1, airport: 1, origin: 2 })
  console.log('PASS independent listeners and optional chained route')
  await act('switch', { id: sub.id, on: false })
  assert.deepEqual(
    (await apply()).applied.map((a) => a.port),
    [11001],
  )
  assert.equal(await through(11002, origin), false)
  assert(await through(11001, origin))
  await act('switch', { id: sub.id, on: true })
  await apply()
  airport.close()
  assert.equal(await through(11002, origin), false)
  assert.equal(counters.homeB, 1)
  homeA.close()
  assert.equal(await through(11001, origin), false)
  assert.equal(counters.origin, 3)
  console.log('PASS broken hop / broken home fail closed')
  const deadPort = net.createServer()
  await listen(deadPort, 11003)
  await act('line', line('conflict', bPort + 1))
  const partial = await apply()
  assert.deepEqual(partial.degraded, [11003])
  assert.equal(partial.canRecover, true)
  await act('recover')
  assert.deepEqual(
    (await apply()).applied.map((a) => a.port),
    [11001, 11002],
  )
  const conflict = net.createServer()
  await listen(conflict, 11004)
  await act('toggle', { ids: db.draft.lines.map((a) => a.id), on: false })
  await act('line', line('conflict2', bPort + 2))
  await apply(502)
  const restored = await request('state')
  assert.deepEqual(
    restored.applied.map((a) => a.port),
    [11001, 11002],
  )
  assert.equal(restored.pending, true)
  console.log('PASS listener conflict detected and complete failure restored')
  await act('discard')
  await stop()
  const restarted = await launch()
  assert.deepEqual(
    restarted.applied.map((a) => a.port),
    [11001, 11002],
  )
  assert(restarted.reserved.includes(11004))
  assert((await readFile('/data/tree3/network.json', 'utf8')).includes(secret))
  console.log('PASS restart, stable assignments and redaction')
} finally {
  await stop()
  handles.forEach((s) => {
    s.closeAllConnections?.()
    s.close()
  })
}
