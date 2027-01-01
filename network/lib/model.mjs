import { stringify, parse } from 'yaml'
import { isIP } from 'node:net'
import {
  check,
  clean,
  flag,
  host,
  port,
  proxyURL,
  credentials,
  regions,
  subscriptionURL,
  PanelError,
} from './validate.mjs'
import { fetchFeed } from './subscriptions.mjs'

export const empty = () => ({ lines: [], airports: [] })
export const initial = () => ({
  version: 1,
  revision: 0,
  seq: 0,
  reservations: {},
  draft: empty(),
  applied: empty(),
  good: empty(),
  snapshots: [],
  events: [],
  degraded: [],
  appliedAt: null,
})

export function nextPort(db) {
  let value = 11001
  while (Object.hasOwn(db.reservations, value)) value++
  check(value <= 65535, '没有可用的监听端口。')
  return value
}

function reserve(db, value, id, legacy = false) {
  const num = port(value || nextPort(db))
  check(
    (legacy ? num >= 1024 : num >= 11001) && ![7890, 8080, 8091, 9090].includes(num),
    '请使用 11001 到 65535 的内网监听端口。',
  )
  check(!db.reservations[num], '该端口已使用或已保留，请更换端口。')
  db.reservations[num] = id
  return num
}

function get(rows, id) {
  const row = rows.find((v) => v.id === id)
  check(row, '找不到该条目，请刷新页面。', 404)
  return row
}

export function findNode(model, id) {
  for (const sub of model.airports) {
    const node = sub.nodes.find((n) => n.id === id)
    if (node) return { sub, node }
  }
  return {}
}
const SG_JP_RE = /(新加坡|狮城|singapore|\bsg\b|🇸🇬|日本|东京|大阪|tokyo|osaka|japan|\bjp\b|🇯🇵)/i
export function autoNodes(model) {
  const out = []
  for (const sub of model.airports) {
    if (!sub.active) continue
    for (const node of sub.nodes) {
      if (!node.missing && SG_JP_RE.test(node.name)) out.push({ sub, node })
    }
  }
  return out
}
export function usable(model, a) {
  if (!a.enabled) return false
  if (a.proto === 'AIRPORT_AUTO') return autoNodes(model).length > 0
  if (a.proto === 'AIRPORT' && !a.front) return false
  if (!a.front) return true
  const { sub, node } = findNode(model, a.front)
  return Boolean(sub?.active && node && !node.missing)
}

function makeLine(db, value, old) {
  const { lines } = db.draft
  const id = old?.id ?? ++db.seq
  const name = clean(value.name, '代理名称')
  check(!lines.some((a) => a.name === name && id !== a.id), '代理名称已存在。')
  check(
    ['SOCKS5', 'HTTP', 'HTTPS', 'AIRPORT', 'AIRPORT_AUTO'].includes(value.proto) && regions.includes(value.region),
    '请选择有效的协议和地区。',
  )
  const airportAuto = value.proto === 'AIRPORT_AUTO'
  const airportOnly = value.proto === 'AIRPORT'
  const noRes = airportOnly || airportAuto
  const front = airportAuto ? 0 : (value.front ?? 0)
  check(Number.isSafeInteger(front) && front >= 0, '请选择有效的机场节点。')
  if (airportAuto) check(autoNodes(db.draft).length > 0, '未找到已启用的新加坡/日本机场节点，请先启用订阅。')
  if (airportOnly) check(front > 0, '仅机场直出模式请选择一个已启用的机场节点。')
  const auth = noRes
    ? { username: '', password: '' }
    : value.clearAuth === true
      ? credentials('', '')
      : credentials(value.username, value.password || old?.password)
  const a = {
    id,
    name,
    region: value.region,
    isp: clean(value.isp ?? '', '运营商', 80, true),
    host: noRes ? '' : host(value.host),
    remote: noRes ? 0 : port(value.remote),
    proto: value.proto,
    ...auth,
    front,
    port: old?.port ?? reserve(db, value.port, id),
    enabled: old?.enabled ?? true,
    listen: old?.listen ?? '0.0.0.0',
    listenerName: old?.listenerName ?? `line-${id}`,
    refs: clean(value.refs ?? '', '绑定备注', 256, true),
  }
  if (old) check(!value.port || Number(value.port) === old.port, '已分配的监听端口不可修改。')
  if (front && (front !== old?.front || (airportOnly && old?.proto !== 'AIRPORT')))
    check(usable(db.draft, { ...a, enabled: true }), '机场节点已停用或已失效。')
  const same = (b) => b.host === a.host && b.remote === a.remote && b.username === a.username
  if (!noRes && old?.legacy)
    a.legacy = same(old) && old.password === a.password && old.front === a.front && old.proto === a.proto
  if (!noRes && old?.password && !value.password && !value.clearAuth) {
    check(same(old) && old.proto === a.proto, '更换主机、端口、协议或用户名时请重新输入密码，或清除凭据。')
  }
  while (!old && lines.some((b) => b.listenerName === a.listenerName)) a.listenerName += '-new'
  if (airportOnly) {
    check(
      !lines.some((b) => id !== b.id && b.proto === 'AIRPORT' && b.front === a.front),
      '该机场节点已有直出线路，请勿重复绑定同一节点。',
    )
  } else if (!airportAuto) {
    check(
      !lines.some(
        (b) => id !== b.id && b.proto !== 'AIRPORT' && b.proto !== 'AIRPORT_AUTO' && same(b) && !(b.legacy && a.legacy),
      ),
      '该住宅地址、端口和用户名已有绑定。请为新线路指定独立出口。',
    )
  }
  return a
}

function checkSub(db, name, url, id) {
  check(
    !db.draft.airports.some((s) => s.id !== id && (s.name === name || s.url === url)),
    '订阅名或地址已存在。',
  )
}

async function sync(db, s, fetcher) {
  const feed = await fetcher(s.url)
  const old = new Map(s.nodes.map((n) => [n.name, n]))
  const nodes = feed.nodes.map((n) => {
    const id = old.get(n.name)?.id ?? ++db.seq
    old.delete(n.name)
    return { ...n, id }
  })
  for (const n of old.values()) {
    if (db.draft.lines.some((a) => a.front === n.id)) nodes.push({ id: n.id, name: n.name, missing: true })
  }
  Object.assign(s, { nodes, skipped: feed.skipped, updated: Date.now() })
}

// Call on a clone. The service persists one atomic write only after the entire batch succeeds.
export async function change(db, input, fetcher = fetchFeed) {
  const { lines, airports } = db.draft
  const { id, kind } = input
  switch (kind) {
    case 'line': {
      if (id) Object.assign(get(lines, id), makeLine(db, input, get(lines, id)))
      else lines.push(makeLine(db, input))
      return id ? '编辑住宅代理' : '添加住宅代理'
    }
    case 'import': {
      check(typeof input.text === 'string', '请填写代理列表。')
      const entries = input.text
        .trim()
        .split(/\r?\n/)
        .filter((v) => v.trim())
      check(entries.length && entries.length <= 100, '一次可导入 1 至 100 条代理。')
      for (const [index, line] of entries.entries()) {
        try {
          const value = proxyURL(line)
          lines.push(
            makeLine(db, {
              ...value,
              name: `住宅 ${nextPort(db)}`,
              region: input.region,
              front: input.front,
            }),
          )
        } catch (e) {
          throw new PanelError(`第 ${index + 1} 行，${e.message}`)
        }
      }
      return `批量导入 ${entries.length} 条住宅代理`
    }
    case 'toggle': {
      check(Array.isArray(input.ids) && input.ids.length, '请选择线路。')
      for (const key of input.ids) {
        const a = get(lines, key)
        a.enabled = flag(input.on)
        if (a.enabled) check(usable(db.draft, a), '请先恢复关联的机场节点，或手动更改线路。')
      }
      return `${input.on ? '启用' : '停用'} ${input.ids.length} 条线路`
    }
    case 'remove': {
      const a = get(lines, id)
      check(!a.refs, '请先核对并清除绑定备注。')
      check(input.port === a.port, '请确认要删除的监听端口。')
      lines.splice(lines.indexOf(a), 1)
      return `移除住宅代理，保留端口 ${a.port}`
    }
    case 'addSubs': {
      check(
        Array.isArray(input.items) && input.items.length > 0 && input.items.length <= 20,
        '一次可添加 1 至 20 个订阅。',
      )
      for (const item of input.items) {
        const name = clean(item.name, '订阅名称'),
          url = subscriptionURL(item.url)
        checkSub(db, name, url)
        const s = { id: ++db.seq, name, url, active: flag(item.active ?? false), nodes: [] }
        if (s.active) await sync(db, s, fetcher)
        airports.push(s)
      }
      return `添加 ${input.items.length} 个机场订阅`
    }
    case 'sub': {
      const s = get(airports, id),
        name = clean(input.name, '订阅名称'),
        url = input.url ? subscriptionURL(input.url) : s.url
      checkSub(db, name, url, id)
      const active = flag(input.active)
      if (s.url !== url) {
        check(
          !lines.some((a) => s.nodes.some((n) => n.id === a.front)),
          '更换订阅地址前，请先解除关联线路。',
        )
        s.nodes = []
        s.updated = null
        s.skipped = 0
      }
      Object.assign(s, { name, url, active })
      if (active && !s.nodes.length) await sync(db, s, fetcher)
      return '编辑机场订阅'
    }
    case 'switch': {
      const s = get(airports, id)
      s.active = flag(input.on)
      if (s.active && !s.nodes.length) await sync(db, s, fetcher)
      return s.active ? '启用机场订阅' : '停用机场订阅'
    }
    case 'sync': {
      const s = get(airports, id)
      await sync(db, s, fetcher)
      return `已更新订阅，跳过 ${s.skipped} 个不支持的节点`
    }
    case 'deleteSub': {
      const s = get(airports, id)
      check(!lines.some((a) => s.nodes.some((n) => n.id === a.front)), '该订阅仍有关联线路，请先解除绑定。')
      airports.splice(airports.indexOf(s), 1)
      return '删除机场订阅'
    }
    case 'discard':
      db.draft = structuredClone(db.applied)
      return '已撤销未应用的更改'
    case 'restore':
      db.draft = structuredClone(get(db.snapshots, id).model)
      return '已将快照载入草稿'
    case 'recover':
      db.draft = structuredClone(db.good)
      return '已将最近验证通过的配置载入草稿'
    default:
      throw new PanelError('不支持的操作。')
  }
}

export function configOf(model) {
  const proxies = [],
    groups = [],
    listeners = []
  const used = new Set()
  // Only a bound, enabled airport node can enter the configuration.
  for (const a of model.lines) {
    if (!usable(model, a)) continue
    if (a.proto === 'AIRPORT_AUTO') {
      const nodes = autoNodes(model)
      if (!nodes.length) continue
      const members = []
      for (const { node } of nodes) {
        const hop = `airport-${node.id}`
        if (!used.has(hop)) {
          proxies.push({ ...node.config, name: hop })
          used.add(hop)
        }
        members.push(hop)
      }
      const groupName = `auto-${a.id}`
      groups.push({
        name: groupName,
        type: 'url-test',
        proxies: members,
        url: 'https://www.gstatic.com/generate_204',
        interval: 180,
        timeout: 5000,
        tolerance: 150,
        lazy: false,
      })
      listeners.push({ name: a.listenerName, type: 'http', listen: a.listen, port: a.port, proxy: groupName })
      continue
    }
    if (a.proto === 'AIRPORT') {
      const { node } = findNode(model, a.front)
      const hop = `airport-${node.id}`
      if (!used.has(hop)) {
        proxies.push({ ...node.config, name: hop })
        used.add(hop)
      }
      listeners.push({ name: a.listenerName, type: 'http', listen: a.listen, port: a.port, proxy: hop })
      continue
    }
    const key = a.legacy ? 'Tree3-Residential' : `home-${a.id}`
    const outbound = {
      name: key,
      type: a.proto === 'SOCKS5' ? 'socks5' : 'http',
      server: a.host,
      port: a.remote,
    }
    if (a.username) Object.assign(outbound, { username: a.username, password: a.password })
    if (a.proto === 'HTTPS') outbound.tls = true
    if (a.front) {
      const { node } = findNode(model, a.front)
      const hop = `airport-${node.id}`
      if (!used.has(hop)) {
        proxies.push({ ...node.config, name: hop })
        used.add(hop)
      }
      outbound['dialer-proxy'] = hop
    }
    if (!used.has(key)) {
      proxies.push(outbound)
      used.add(key)
    }
    listeners.push({ name: a.listenerName, type: 'http', listen: a.listen, port: a.port, proxy: key })
  }
  return {
    mode: 'rule',
    tun: { enable: false },
    'allow-lan': false,
    proxies,
    ...(groups.length ? { 'proxy-groups': groups } : {}),
    listeners,
    rules: ['MATCH,REJECT'],
  }
}

export const renderConfig = (model) =>
  stringify(configOf(model), { lineWidth: 0, defaultStringType: 'QUOTE_DOUBLE', defaultKeyType: 'PLAIN' })
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export function publicModel(model) {
  return {
    lines: model.lines.map(({ password, ...a }) => ({
      ...a,
      hasAuth: Boolean(password),
      usable: usable(model, a),
    })),
    airports: model.airports.map(({ id, name, active, nodes, updated, skipped }) => ({
      id,
      name,
      active,
      updated,
      skipped,
      nodes: nodes.map(({ id, name, config, missing }) => ({
        id,
        name,
        type: config?.type,
        missing: !!missing,
      })),
    })),
  }
}

// Import only the known legacy template. Do not reinterpret arbitrary rules, selectors or tun settings.
export function fromLegacy(text) {
  const db = initial()
  if (!text?.trim()) return db
  const fail = '检测到自定义或带机场选择组的旧配置。请保留原部署，按迁移文档逐条核对。'
  let cfg
  try {
    cfg = parse(text, { maxAliasCount: 0, logLevel: 'error' })
  } catch {
    throw new PanelError(fail)
  }
  check(cfg && typeof cfg === 'object', fail)
  const keys = Object.keys(cfg).filter((k) => !['external-controller', 'secret', 'mixed-port'].includes(k))
  if (!keys.length) return db
  check(
    keys.every((k) => ['mode', 'tun', 'proxies', 'listeners', 'rules'].includes(k)) &&
      cfg.mode === 'rule' &&
      cfg.tun?.enable === false &&
      same(cfg.rules, ['MATCH,REJECT']) &&
      cfg.proxies?.length === 1 &&
      Array.isArray(cfg.listeners) &&
      cfg.listeners.length,
    fail,
  )
  const p = cfg.proxies[0]
  check(
    p.name === 'Tree3-Residential' &&
      p.type === 'socks5' &&
      Object.keys(p).every((k) => ['name', 'type', 'server', 'port', 'username', 'password'].includes(k)),
    fail,
  )
  for (const row of cfg.listeners) {
    check(
      row?.type === 'http' &&
        row.proxy === p.name &&
        isIP(row.listen) &&
        Object.keys(row).every((k) => ['name', 'type', 'listen', 'port', 'proxy'].includes(k)),
      fail,
    )
    const id = ++db.seq,
      name = clean(row.name, '原监听名称', 80)
    check(!db.draft.lines.some((a) => a.name === name), fail)
    db.draft.lines.push({
      id,
      name,
      region: 'OTHER',
      isp: '',
      host: host(p.server),
      remote: port(p.port),
      proto: 'SOCKS5',
      ...credentials(p.username, p.password),
      front: 0,
      port: reserve(db, row.port, id, true),
      enabled: true,
      listen: row.listen,
      listenerName: name,
      refs: '',
      legacy: true,
    })
  }
  db.applied = structuredClone(db.draft)
  db.good = structuredClone(db.draft)
  return db
}
