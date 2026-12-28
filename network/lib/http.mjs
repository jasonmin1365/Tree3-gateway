import { createServer } from 'node:http'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { PanelError, check } from './validate.mjs'

const files = {
  '/visuals.js': ['visuals.js', 'text/javascript'],
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css'],
}
const digest = (s) => createHash('sha256').update(s).digest()

async function readBody(req) {
  check(req.headers['content-type']?.split(';')[0] === 'application/json', '需要 JSON 请求。', 415)
  const chunks = []
  let n = 0
  for await (const chunk of req) {
    n += chunk.length
    check(n <= 256 * 1024, '请求过大。', 413)
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new PanelError('无法读取请求。')
  }
}

export function buildServer(panel, token) {
  const sessions = new Map()
  let failures = []
  return createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; img-src data:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
    )
    const send = (body, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(body))
    }
    try {
      const { url, method, headers } = req
      check(
        /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(headers.host || ''),
        '仅接受回环地址访问。',
        403,
      )
      check(!headers.origin || headers.origin === 'http://' + headers.host, '禁止跨站请求。', 403)
      if (method === 'GET' && url === '/health') {
        const ok = panel.monitor.current.online === true
        return send({ ok }, ok ? 200 : 503)
      }
      if (method === 'GET' && Object.hasOwn(files, url)) {
        const [file, type] = files[url]
        const html = await readFile(new URL('../public/' + file, import.meta.url))
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' })
        return res.end(html)
      }
      check(headers['x-tree3'] === '1' && ['GET', 'POST'].includes(method), '无法访问此路径。', 404)
      const now = Date.now()
      if (url === '/api/login' && method === 'POST') {
        failures = failures.filter((time) => time > now - 60000)
        check(failures.length < 10, '尝试次数过多，请一分钟后重试。', 429)
        const input = await readBody(req)
        if (typeof input?.token !== 'string' || !timingSafeEqual(digest(input.token), digest(token))) {
          failures.push(now)
          throw new PanelError('管理密钥不正确。', 401)
        }
        failures = []
        for (const [key, ttl] of sessions) if (ttl <= now) sessions.delete(key)
        if (sessions.size >= 16) sessions.delete(sessions.keys().next().value)
        const session = randomBytes(32).toString('hex')
        sessions.set(session, now + 8 * 3600000)
        return send({ session })
      }
      const session = headers.authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1]
      check(sessions.get(session) > now, '请登录网络面板。', 401)
      if (method === 'POST' && url === '/api/logout') {
        sessions.delete(session)
        return send({ ok: true })
      }
      if (method === 'GET' && url === '/api/state') return send(panel.view())
      if (method === 'GET' && url === '/api/live')
        return send({ revision: panel.db.revision, live: panel.monitor.view() })
      if (method === 'POST' && url === '/api/action') {
        const message = await panel.action(await readBody(req))
        await panel.tick()
        return send({ message, state: panel.view() })
      }
      throw new PanelError('找不到此接口。', 404)
    } catch (error) {
      if (error instanceof PanelError) return send({ error: error.message }, error.status)
      send({ error: '操作未完成。请检查内核、磁盘权限和网络状态。' }, 500)
    }
  })
}
