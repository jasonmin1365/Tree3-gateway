import http from 'node:http'
import https from 'node:https'
import tls from 'node:tls'
import { clash, ownedPorts } from './kernel.mjs'
import { usable } from './model.mjs'
import { publicIP, check } from './validate.mjs'

const ECHO = 'api.ipify.org'
function tunnel(listener, signal) {
  const hostname = { '0.0.0.0': '127.0.0.1', '::': '::1' }[listener.listen] ?? listener.listen
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname,
      port: listener.port,
      path: ECHO + ':443',
      method: 'CONNECT',
      headers: { Host: ECHO + ':443' },
      agent: false,
      signal,
    })
    req.once('connect', (response, socket, head) => {
      if (response.statusCode !== 200 || head.length) {
        socket.destroy()
        return reject(new Error())
      }
      resolve(socket)
    })
    req.once('error', reject)
    req.end()
  })
}

async function echo(listener) {
  const signal = AbortSignal.timeout(9000)
  const socket = listener ? await tunnel(listener, signal) : null
  try {
    const opts = { hostname: ECHO, path: '/', port: 443, signal, agent: false }
    if (socket) {
      // An isolated agent ensures requests can never reuse the host's direct socket.
      opts.agent = new https.Agent({ keepAlive: false })
      opts.agent.createConnection = () =>
        tls.connect({ socket, servername: ECHO, rejectUnauthorized: true })
    }
    return await new Promise((resolve, reject) => {
      const req = https.get(opts, (res) => {
        let body = ''
        res.on('data', (chunk) => {
          body += chunk
          if (body.length > 128) res.destroy(new Error())
        })
        res.on('error', reject)
        res.on('end', () =>
          res.statusCode === 200 && publicIP(body.trim()) ? resolve(body.trim()) : reject(new Error()),
        )
      })
      req.on('error', reject)
    })
  } finally {
    socket?.destroy()
  }
}

export async function testLines(model, ids, pid, probe = echo) {
  const lines = model.lines.filter((a) => ids.includes(a.id) && usable(model, a))
  if (!lines.length) return {}
  const ports = await ownedPorts(pid)
  const server = await probe().catch(() => null)
  check(server, '无法获得服务器的出口 IP，本次未进行线路核对。', 502)
  const result = {}
  const queue = lines.slice()
  await Promise.all(
    Array.from({ length: Math.min(queue.length, 6) }, async () => {
      while (queue.length) {
        const a = queue.shift()
        const start = Date.now()
        try {
          if (!ports.has(a.port)) throw new Error()
          const ip = await probe(a)
          result[a.id] = {
            ip,
            ms: ip === server ? -1 : Math.max(1, Date.now() - start),
            at: Date.now(),
            sameAsHost: ip === server,
          }
        } catch {
          result[a.id] = { ms: -1, at: Date.now() }
        }
      }
    }),
  )
  return result
}

export function sample(stats, now, pid, raw) {
  const stamp = new Date(now)
  const month = stamp.getFullYear() * 12 + stamp.getMonth()
  const down = Number(raw.downloadTotal) || 0,
    up = Number(raw.uploadTotal) || 0
  const last = stats.last
  const seconds = last && (now - last.time) / 1000
  const delta = (key, current) =>
    Math.max(0, last && pid === last.pid && current >= last[key] ? current - last[key] : current)
  const rx = delta('down', down),
    tx = delta('up', up)
  if (stats.month !== month) {
    stats.month = month
    stats.bytes = 0
  }
  stats.bytes += rx + tx
  stats.last = { pid, down, up, time: now }
  if (!last || seconds <= 0) return
  const minute = Math.floor(now / 60000)
  let bucket = stats.history.at(-1)
  if (bucket?.[0] !== minute) {
    bucket = [minute, 0, 0, 0]
    stats.history.push(bucket)
    if (stats.history.length > 1441) stats.history.shift()
  }
  bucket[1] += rx
  bucket[2] += tx
  bucket[3] += seconds
}

export class Monitor {
  constructor(stats) {
    this.stats = stats
    this.stats.last = null
    this.tests = {}
    this.nodes = {}
    this.current = { online: false, connections: [] }
  }

  async read(model, { pid, version, failed }) {
    const raw = await clash('/connections')
    const active = raw.connections ?? []
    const byName = new Map(model.lines.map((a) => [a.listenerName, a.id]))
    const connections = active.slice(0, 200).map((c) => ({
      line: byName.get(c.metadata?.inboundName) ?? null,
      network: c.metadata?.network,
      down: c.download,
      up: c.upload,
      start: c.start,
    }))
    sample(this.stats, Date.now(), pid, raw)
    this.current = { online: true, at: Date.now(), version, count: active.length, connections, failed }
    return this.current
  }

  view() {
    const stats = this.stats
    return {
      ...this.current,
      bytes: stats.bytes ?? 0,
      history: stats.history.map(([m, r, t, s]) => [m, (r * 8) / s / 1e6, (t * 8) / s / 1e6]),
      tests: this.tests,
      nodes: this.nodes,
    }
  }
}
