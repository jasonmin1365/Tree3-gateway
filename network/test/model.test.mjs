import test from 'node:test'
import assert from 'node:assert/strict'
import { parse } from 'yaml'
import { initial, change, usable, configOf, renderConfig, publicModel, fromLegacy } from '../lib/model.mjs'
import { host, publicIP, proxyURL, subscriptionURL } from '../lib/validate.mjs'
import { parseFeed, fetchFeed } from '../lib/subscriptions.mjs'
import { sample } from '../lib/monitor.mjs'

const line = (key, front = 0) => ({
  kind: 'line',
  name: '线路' + key,
  host: 'res' + key + '.example.test',
  remote: 1080,
  region: 'SG',
  proto: 'SOCKS5',
  front,
})
const sub = (key) => ({ name: '订阅' + key, url: 'https://sub' + key + '.example.test/token=hidden' + key })
const fixture = (name = 'Tokyo') =>
  parseFeed(`proxies:
  - {name: '${name}', type: http, server: hop.example.test, port: 7891}
rules: [MATCH,DIRECT]
external-controller: '0.0.0.0:1234'
`)

test('residential connections require no airport and cannot silently reuse retired ports', async () => {
  const db = initial()
  await change(db, line(1))
  await change(db, line(2))
  const { lines } = db.draft
  const conf = parse(renderConfig(db.draft))
  assert.deepEqual(conf.rules, ['MATCH,REJECT'])
  assert.deepEqual(
    conf.listeners.map((l) => l.proxy),
    conf.proxies.map((n) => n.name),
  )
  assert.equal(new Set(conf.listeners.map((l) => l.proxy)).size, 2)
  assert(!conf.proxies.some((n) => n['dialer-proxy']))
  const a = lines[0]
  await change(db, { ...line(1), id: a.id, name: '改名' })
  assert.equal(a.port, 11001)
  await assert.rejects(change(db, { ...line(1), id: a.id, port: 11009 }), /不可修改/)
  await change(db, { kind: 'remove', id: a.id, port: a.port })
  await change(db, line(3))
  assert.equal(lines.at(-1).port, 11003)
  await assert.rejects(change(db, { ...line(4), port: 11001 }), /保留/)
  await assert.rejects(change(db, { ...line(3), name: '重复出口' }), /独立出口/)
})

test('import native URLs, protect password and require clearing binding notes before deleting', async () => {
  const db = initial()
  await change(db, {
    kind: 'import',
    text: 'socks5://u:pass%40word@proxy.example.test:1234\nhttps://secure.example.test\nhttp://plain.example.test',
    region: 'JP',
  })
  const [a, b, c] = db.draft.lines
  assert.equal(a.password, 'pass@word')
  assert.equal(b.remote, 443)
  assert.equal(c.remote, 80)
  assert.equal(configOf(db.draft).proxies[1].tls, true)
  assert(!JSON.stringify(publicModel(db.draft)).includes(a.password))
  await change(db, { ...a, kind: 'line', password: '', refs: '有引用' })
  assert.equal(a.password, 'pass@word')
  await assert.rejects(change(db, { kind: 'remove', id: a.id, port: a.port }), /备注/)
  await change(db, { ...a, kind: 'line', clearAuth: true })
  assert.equal(a.password, '')
  assert.equal(a.username, '')
  assert.throws(() => proxyURL('socks5://secret@host.test:12'), /代理链接/)
})

test('multiple subscriptions are opt-in, with scoped node identity, stable IDs and no secret echo', async () => {
  const db = initial()
  let calls = 0
  const fetcher = async () => {
    calls++
    return fixture()
  }
  await change(db, { kind: 'addSubs', items: [sub(1), sub(2)] }, fetcher)
  assert.equal(calls, 0)
  const [s, t] = db.draft.airports
  assert(!s.active && !t.active)
  for (const v of [s, t]) await change(db, { kind: 'switch', id: v.id, on: true }, fetcher)
  assert.equal(calls, 2)
  const id = s.nodes[0].id
  assert.notEqual(id, t.nodes[0].id)
  await change(db, { kind: 'sync', id: s.id }, fetcher)
  assert.equal(id, s.nodes[0].id)
  await change(db, line(1, id))
  await change(db, line(2, t.nodes[0].id))
  await change(db, line(3))
  const cfg = configOf(db.draft)
  assert.equal(cfg.proxies.filter((p) => p['dialer-proxy']).length, 2)
  assert.equal(cfg.proxies.length, 5)
  assert(!JSON.stringify(cfg).includes('DIRECT'))
  assert(!JSON.stringify(publicModel(db.draft)).includes('hidden'))
  await assert.rejects(change(db, { kind: 'deleteSub', id: s.id }), /解除/)
  await assert.rejects(
    change(db, { kind: 'sub', id: s.id, name: s.name, url: sub(3).url, active: true }),
    /解除/,
  )
  await change(db, { kind: 'switch', id: s.id, on: false })
  assert.deepEqual(
    configOf(db.draft).listeners.map((l) => l.port),
    [11002, 11003],
  )
  assert.equal(db.draft.lines[0].front, id)
  await change(db, { kind: 'toggle', ids: [db.draft.lines[0].id], on: false })
  await change(db, { kind: 'switch', id: s.id, on: true })
  assert(!usable(db.draft, db.draft.lines[0]))
})

test('missing node never binds to an unrelated provider or direct path', async () => {
  const db = initial()
  await change(db, { kind: 'addSubs', items: [{ ...sub(1), active: true }] }, async () => fixture())
  const [s] = db.draft.airports
  const id = s.nodes[0].id
  await change(db, line(1, id))
  await change(db, { kind: 'sync', id: s.id }, async () => fixture('Osaka'))
  assert.equal(configOf(db.draft).listeners.length, 0)
  assert.equal(s.nodes.find((n) => n.id === id).missing, true)
  assert.equal(db.draft.lines[0].front, id)
  await change(db, { kind: 'sync', id: s.id }, async () => fixture())
  assert.equal(configOf(db.draft).listeners.length, 1)
})

test('skip unsupported proxies and strip untrusted options, controls, rules and scripts', () => {
  const { nodes, skipped } = parseFeed(`proxies:
  - {name: test, type: http, server: hop.example.test, port: 1080, ca: /data/file, interface-name: eth0}
  - {name: unsafe, type: ss, server: hop.example.test, port: 1234, dialer-proxy: DIRECT}
  - {name: system, type: direct}
  - {name: local, type: socks5, server: 127.0.0.1, port: 8080}
  - {name: insecure, type: trojan, server: hop.example.test, port: 443, skip-cert-verify: true}
rules: [MATCH,DIRECT]
script: 'test'`)
  assert.equal(skipped, 4)
  assert.deepEqual(nodes, [
    { name: 'test', config: { type: 'http', server: 'hop.example.test', port: 1080 } },
  ])
  assert.throws(() => parseFeed('proxies: [{name: bad, type: direct}]'))
  assert.throws(() => parseFeed('proxies: [ &x {name: a, type: http, server: host.test, port: 80}, *x ]'))
  assert.throws(() => parseFeed('proxies: []'))
  assert.throws(() => parseFeed('x'.repeat(2 * 1024 * 1024 + 1)))
})

test('deny nonpublic URL targets and mixed DNS responses before any request', async () => {
  for (const value of [
    '127.0.0.1',
    '10.0.0.1',
    '100.64.0.1',
    '169.254.169.254',
    '::',
    '::1',
    'fc00::1',
    '::ffff:127.0.0.1',
    '192.168.5.1',
  ]) {
    assert.equal(publicIP(value), false)
    assert.throws(() => host(value))
  }
  for (const value of [
    'file:///tmp/file',
    'https://localhost/',
    'https://127.1',
    'http://0x7f000001',
    'http://x.local/path',
    'https://user:password@host.test/',
  ]) {
    assert.throws(() => subscriptionURL(value))
  }
  await assert.rejects(
    fetchFeed(sub(1).url, async () => [
      { address: '1.1.1.1', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ]),
    /拦截/,
  )
})

const legacy = `external-controller: 0.0.0.0:9090
secret: old
mixed-port: 7890
mode: rule
tun: {enable: false}
proxies:
 - {name: Tree3-Residential, type: socks5, server: res.example.test, port: 1080}
listeners:
 - {name: GPT, type: http, listen: 0.0.0.0, port: 11001, proxy: Tree3-Residential}
 - {name: Claude, type: http, listen: 0.0.0.0, port: 11002, proxy: Tree3-Residential}
rules: ['MATCH,REJECT']
`
test('known old profile preserves names, shared routes and ports, explicit change separates a route', async () => {
  const db = fromLegacy(legacy)
  const a = db.draft.lines[0]
  const original = configOf(db.draft)
  assert.equal(original.proxies.length, 1)
  await change(db, { ...a, kind: 'line', name: '改名' })
  assert.deepEqual(configOf(db.draft), original)
  await change(db, { ...a, kind: 'line', host: 'new.example.test' })
  const next = configOf(db.draft)
  assert.equal(next.proxies.length, 2)
  assert.equal(next.listeners[0].port, 11001)
  assert.equal(next.listeners[1].proxy, 'Tree3-Residential')
  assert.throws(() => fromLegacy(legacy + 'proxy-groups: []\n'))
  assert.throws(() => fromLegacy(legacy.replace('MATCH,REJECT', 'MATCH,DIRECT')))
})

test('traffic counters recover after kernel restart and roll over at local month boundary', () => {
  const stats = { history: [] }
  const start = new Date(2026, 1, 28, 23, 59, 30).getTime()
  for (const [i, pid, downloadTotal] of [
    [0, 1, 100],
    [1, 1, 180],
    [2, 2, 20],
  ]) {
    sample(stats, start + i * 5000, pid, { downloadTotal, uploadTotal: 0 })
  }
  assert.equal(stats.bytes, 200)
  sample(stats, start + 30000, 2, { downloadTotal: 50, uploadTotal: 10 })
  assert.equal(stats.bytes, 40)
})

test('old optional selector requires a confirmed matching node, never a guessed default', async () => {
  const { convert } = await import('../lib/migrate.mjs')
  const chained =
    legacy.replace('port: 1080}', 'port: 1080, dialer-proxy: Tree3-Airport-Hop}') +
    `
proxy-providers:
  Tree3-Airport: {type: http, url: 'https://feed.example.test/abc', interval: 3600, proxy: DIRECT}
proxy-groups:
  - {name: Tree3-Airport-Hop, type: select, use: [Tree3-Airport], empty-fallback: REJECT}
`
  await assert.rejects(convert(chained), /pin-current/)
  await assert.rejects(
    convert(chained, { selected: async () => 'removed', feed: async () => fixture() }),
    /原节点/,
  )
  const db = await convert(chained, { selected: async () => 'Tokyo', feed: async () => fixture() })
  const conf = configOf(db.applied)
  assert.equal(conf.proxies.length, 2)
  assert.equal(conf.proxies[1]['dialer-proxy'], conf.proxies[0].name)
  assert.deepEqual(
    conf.listeners.map((l) => l.proxy),
    ['Tree3-Residential', 'Tree3-Residential'],
  )
  assert.deepEqual(
    conf.listeners.map((l) => l.port),
    [11001, 11002],
  )
  assert(!JSON.stringify(conf).includes('DIRECT'))
})

test('editing a saved destination cannot send the old password to an unconfirmed host', async () => {
  const db = initial()
  await change(db, { ...line(1), username: 'local-user', password: 'sample' })
  const a = db.draft.lines[0]
  await assert.rejects(
    change(db, { ...a, kind: 'line', host: 'another.example.test', password: '' }),
    /重新输入密码/,
  )
  assert.equal(a.host, 'res1.example.test')
})

test('airport-only mode binds directly to a single node without residential host or duplicate binding', async () => {
  const db = initial()
  await change(db, { kind: 'addSubs', items: [{ ...sub(1), active: true }] }, async () => fixture('Tokyo 01'))
  const nodeId = db.draft.airports[0].nodes[0].id
  await assert.rejects(
    change(db, { kind: 'line', name: '缺失节点', region: 'JP', proto: 'AIRPORT', front: 0 }),
    /请选择一个已启用的机场节点/,
  )
  await change(db, { kind: 'line', name: '机场直出', region: 'JP', proto: 'AIRPORT', front: nodeId })
  const a = db.draft.lines[0]
  assert.equal(a.host, '')
  assert.equal(a.remote, 0)
  const cfg = configOf(db.draft)
  assert.equal(cfg['proxy-groups'], undefined)
  assert.equal(cfg.proxies.length, 1)
  assert.equal(cfg.proxies[0]['dialer-proxy'], undefined)
  assert.equal(cfg.listeners[0].proxy, `airport-${nodeId}`)
  await assert.rejects(
    change(db, { kind: 'line', name: '重复节点', region: 'JP', proto: 'AIRPORT', front: nodeId }),
    /请勿重复绑定同一节点/,
  )
})

test('airport-auto mode builds url-test group strictly from active SG/JP nodes', async () => {
  const db = initial()
  await assert.rejects(
    change(db, { kind: 'line', name: '自动线路', region: 'SG', proto: 'AIRPORT_AUTO' }),
    /未找到已启用的新加坡\/日本机场节点/,
  )
  await change(db, { kind: 'addSubs', items: [{ ...sub(1), active: true }] }, async () =>
    parseFeed(`proxies:
  - {name: 'Singapore 01', type: http, server: sg.example.test, port: 7891}
  - {name: '🇯🇵 Tokyo 02', type: http, server: jp.example.test, port: 7892}
  - {name: 'US West 01', type: http, server: us.example.test, port: 7893}
`),
  )
  await change(db, { kind: 'line', name: '自动线路', region: 'SG', proto: 'AIRPORT_AUTO' })
  const cfg = configOf(db.draft)
  assert.equal(cfg.proxies.length, 2)
  assert.equal(cfg['proxy-groups'].length, 1)
  assert.equal(cfg['proxy-groups'][0].type, 'url-test')
  assert.equal(cfg['proxy-groups'][0].proxies.length, 2)
  assert.equal(cfg.listeners[0].proxy, cfg['proxy-groups'][0].name)
  await change(db, { kind: 'switch', id: db.draft.airports[0].id, on: false })
  assert.equal(configOf(db.draft).listeners.length, 0)
})
