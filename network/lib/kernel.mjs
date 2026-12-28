import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, readFile, readdir, readlink, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { configOf, renderConfig } from './model.mjs'
import { check, PanelError } from './validate.mjs'

async function json(url, token, method = 'GET', data, timeout = 3500) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    redirect: 'error',
    signal: AbortSignal.timeout(timeout),
    body: data === undefined ? undefined : JSON.stringify(data),
  })
  if (!res.ok) throw new PanelError('网络内核未接受操作，请检查配置。', 502)
  return res.status === 204 ? null : res.json()
}

export const clash = (path, ms) =>
  json('http://127.0.0.1:9090' + path, process.env.CLASH_SECRET, 'GET', undefined, ms)
const agent = (path, method, data, ms) =>
  json('http://127.0.0.1:8091/api/control' + path, process.env.CONTROL_TOKEN, method, data, ms)

// A TCP connect alone also succeeds when another process owns the requested port.
// Match LISTEN inodes with this kernel's file descriptors for both address families.
export async function ownedPorts(pid) {
  check(Number.isSafeInteger(pid) && pid > 0, '无法确认内核进程。')
  const root = `/proc/${pid}`
  const sockets = new Set()
  const fds = await readdir(root + '/fd')
  for (let start = 0; start < fds.length; start += 64) {
    await Promise.all(
      fds.slice(start, start + 64).map(async (fd) => {
        const ref = await readlink(root + '/fd/' + fd).catch(() => '')
        if (ref.startsWith('socket:[')) sockets.add(ref.slice(8, -1))
      }),
    )
  }
  const result = new Set()
  for (const table of ['tcp', 'tcp6']) {
    const text = await readFile(root + '/net/' + table, 'utf8').catch((e) => {
      if (e.code === 'ENOENT' && table === 'tcp6') return ''
      throw e
    })
    for (const line of text.trim().split('\n').slice(1)) {
      const row = line.trim().split(/\s+/)
      if (row[3] === '0A' && sockets.has(row[9])) result.add(parseInt(row[1].split(':')[1], 16))
    }
  }
  return result
}

export async function inspect(model) {
  const [{ status, pid }, { version }] = await Promise.all([agent('/kernel/status'), clash('/version')])
  check(status === 'running', '网络内核尚未就绪。', 503)
  const owned = await ownedPorts(pid)
  const ports = configOf(model).listeners.map((row) => row.port)
  return { pid, version, ports, failed: ports.filter((p) => !owned.has(p)) }
}

export async function verify(model) {
  let stable = 0,
    last
  for (let i = 0; i < 15; i++) {
    try {
      const current = await inspect(model)
      stable =
        last && current.pid === last.pid && current.failed.join() === last.failed.join() ? stable + 1 : 1
      last = current
      if (stable >= 3) return current
    } catch {
      stable = 0
    }
    await wait(300)
  }
  throw new PanelError('内核或监听端口未稳定启动。', 503)
}

export class Kernel {
  constructor(onExit) {
    this.onExit = onExit
  }

  async start(model) {
    // Only disposable profiles are given to the upstream agent. Original /data files
    // and the durable last-known-good state never depend on its HTTP API.
    const dir = await mkdtemp('/tmp/tree3-agent-')
    await mkdir(join(dir, 'profiles'))
    await writeFile(join(dir, 'active.yaml'), renderConfig(model), { mode: 0o600 })
    const child = spawn(process.execPath, ['/app/server/index.mjs'], {
      cwd: '/app',
      stdio: 'ignore',
      detached: true,
      env: {
        ...process.env,
        DATA_DIR: dir,
        CONTROL_PORT: '8091',
        PORT: '8091',
        NITRO_PORT: '8091',
        HOST: '127.0.0.1',
        NITRO_HOST: '127.0.0.1',
        CLASH_API_PORT: '9090',
        MIXED_PORT: '0',
      },
    })
    this.dir = dir
    this.child = child
    child.once('exit', () => {
      if (this.child === child) this.onExit()
    })
    return verify(model)
  }

  async stop() {
    const child = this.child
    this.child = null
    if (!child) return
    const exited = new Promise((resolve) => child.once('exit', resolve))
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {}
    if (child.exitCode === null) await Promise.race([exited, wait(2500)])
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {}
    await rm(this.dir, { recursive: true, force: true })
  }

  async replace(model) {
    await this.stop()
    return this.start(model)
  }

  async prepare(model) {
    const { id } = await agent('/profiles', 'POST', { name: 'Tree3 Network', content: renderConfig(model) })
    const validation = await agent('/profiles/' + id + '/validate', 'POST', {}, 20000)
    if (!validation.valid) {
      await agent('/profiles/' + id, 'DELETE').catch(() => {})
      throw new PanelError('Mihomo 配置校验失败，请检查住宅代理和机场节点。')
    }
    return id
  }

  async discard(id) {
    await agent('/profiles/' + id, 'DELETE').catch(() => {})
  }

  async activate(id, model) {
    await agent('/profiles/' + id + '/activate', 'POST', {}, 30000)
    const result = await verify(model)
    const profiles = await agent('/profiles')
    for (const profile of profiles) {
      if (!profile.active && profile.id !== id)
        await agent('/profiles/' + profile.id, 'DELETE').catch(() => {})
    }
    return result
  }
}
