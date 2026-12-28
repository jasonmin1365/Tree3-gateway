import { readFile, mkdir, link, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { parse, stringify } from 'yaml'
import { change, fromLegacy, renderConfig } from './model.mjs'
import { check, clean, PanelError } from './validate.mjs'
import { atomic } from './panel.mjs'

// Resolve the old selector only inside the old container's network namespace.
async function currentNode() {
  const url = 'http://127.0.0.1:9090/proxies/Tree3-Airport-Hop'
  const response = await fetch(url, {
    headers: { Authorization: 'Bearer ' + process.env.CLASH_SECRET },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  })
  check(response.ok, '无法核对旧版机场节点。')
  const choice = await response.json()
  return clean(choice.now, '原机场节点', 180)
}

export async function convert(text, { selected, feed } = {}) {
  if (!text?.trim()) return fromLegacy('')
  const cfg = parse(text, { maxAliasCount: 0, logLevel: 'error' })
  if (!cfg?.['proxy-providers'] && !cfg?.['proxy-groups']) return fromLegacy(text)
  const providers = cfg['proxy-providers']
  const provider = providers?.['Tree3-Airport']
  const group = cfg['proxy-groups']?.[0]
  const p = cfg.proxies?.[0]
  const allowed = (v, keys) => v && Object.keys(v).every((k) => keys.includes(k))
  check(
    allowed(providers, ['Tree3-Airport']) &&
      allowed(provider, ['type', 'url', 'interval', 'proxy', 'header']) &&
      provider.type === 'http' &&
      (!provider.proxy || provider.proxy === 'DIRECT') &&
      cfg['proxy-groups'].length === 1 &&
      allowed(group, ['name', 'type', 'use', 'empty-fallback']) &&
      group.type === 'select' &&
      group.name === 'Tree3-Airport-Hop' &&
      group.use?.length === 1 &&
      group.use[0] === 'Tree3-Airport' &&
      group['empty-fallback'] === 'REJECT' &&
      p?.['dialer-proxy'] === group.name,
    '旧配置有额外策略，不能自动转换。',
  )
  delete cfg['proxy-groups']
  delete cfg['proxy-providers']
  delete p['dialer-proxy']
  const db = fromLegacy(stringify(cfg))
  check(selected, '旧配置使用机场选择组。确认要读取原订阅并固定当前节点后，再加 --pin-current。')
  const name = await selected()
  check(name && !['DIRECT', 'REJECT', 'GLOBAL', 'PASS'].includes(name), '原选择组没有可固定的节点。')
  await change(
    db,
    { kind: 'addSubs', items: [{ name: '原机场订阅', url: provider.url, active: true }] },
    feed,
  )
  const node = db.draft.airports[0].nodes.find((n) => n.name === name)
  check(node, '原节点已不在订阅中，或节点参数不受支持。已停止转换。')
  for (const a of db.draft.lines) a.front = node.id
  db.applied = structuredClone(db.draft)
  db.good = structuredClone(db.draft)
  return db
}

async function stage() {
  process.umask(0o077)
  const dir = '/data/tree3'
  const source = await readFile('/data/active.yaml', 'utf8').catch((e) => {
    if (e.code === 'ENOENT') return ''
    throw e
  })
  const db = await convert(source, {
    selected: process.argv.includes('--pin-current') ? currentNode : null,
  })
  const { execFileSync } = await import('node:child_process')
  const { writeFile } = await import('node:fs/promises')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const file = join(dir, '.import-' + randomUUID())
  try {
    await writeFile(file + '.yaml', renderConfig(db.applied), { mode: 0o600, flag: 'wx' })
    execFileSync(process.env.MIHOMO_BIN, ['-t', '-d', '/tmp', '-f', file + '.yaml'], {
      stdio: 'ignore',
      timeout: 20000,
    })
    db.events.push({ time: Date.now(), name: '旧版迁移', msg: '保留原有监听端口和共享关系', status: 'ok' })
    await atomic(file, db)
    // Exclusive publish, so a previous Tree3 state can never be overwritten.
    await link(file, join(dir, 'network.json'))
    console.log(`已校验 ${db.applied.lines.length} 个原监听，旧文件保持原样。`)
  } finally {
    await rm(file, { force: true })
    await rm(file + '.yaml', { force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  stage().catch((e) => {
    console.error(
      e instanceof PanelError
        ? e.message
        : e.code === 'EEXIST'
          ? '已有网络管理数据，未覆盖。'
          : '转换失败，请保留原服务并检查配置。',
    )
    process.exitCode = 1
  })
}
