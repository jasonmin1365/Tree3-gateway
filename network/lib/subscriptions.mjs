import http from 'node:http'
import https from 'node:https'
import { lookup } from 'node:dns/promises'
import { parse } from 'yaml'
import { check, clean, host, port, publicIP, subscriptionURL, PanelError } from './validate.mjs'

const LIMIT = 2 * 1024 * 1024
const formats = {
  ss: ['cipher', 'password'],
  vmess: ['uuid'],
  vless: ['uuid'],
  trojan: ['password'],
  http: [],
  socks5: [],
  hysteria2: ['password'],
  tuic: ['uuid', 'password'],
  anytls: ['password'],
}
const fields = [
  'cipher',
  'uuid',
  'password',
  'username',
  'alterId',
  'tls',
  'network',
  'servername',
  'sni',
  'client-fingerprint',
  'flow',
  'packet-encoding',
  'udp',
  'obfs',
  'obfs-password',
  'up',
  'down',
  'congestion-controller',
  'udp-relay-mode',
  'tfo',
  'mptcp',
  'ip-version',
  'udp-over-tcp',
]

// No subscription-provided rules, scripts, local paths, dialers or controller settings.
function scalar(value) {
  check(
    ['string', 'boolean', 'number'].includes(typeof value) &&
      String(value).length <= 2048 &&
      !/[\x00-\x1f\x7f]/.test(String(value)),
    '节点包含不支持的参数。',
  )
  return value
}

function nodeConfig(raw) {
  const type = raw.type
  check(
    !raw['dialer-proxy'] &&
      !raw.plugin &&
      !raw['skip-cert-verify'] &&
      (!raw.network || ['ws', 'grpc', 'tcp'].includes(raw.network)),
    '节点使用了不支持的链路、插件或证书设置。',
  )
  const config = { type, server: host(raw.server), port: port(raw.port) }
  for (const key of fields) if (raw[key] != null) config[key] = scalar(raw[key])
  for (const key of formats[type])
    check(config[key] != null && String(config[key]).length, '订阅节点缺少认证参数。')
  if (raw.alpn != null) {
    check(Array.isArray(raw.alpn) && raw.alpn.length < 20, 'ALPN 格式错误。')
    config.alpn = raw.alpn.map(scalar)
  }
  for (const [key, keys] of Object.entries({
    'ws-opts': ['path', 'max-early-data', 'early-data-header-name'],
    'grpc-opts': ['grpc-service-name'],
    'reality-opts': ['public-key', 'short-id'],
  })) {
    if (!raw[key]) continue
    config[key] = {}
    for (const field of keys) if (raw[key][field] != null) config[key][field] = scalar(raw[key][field])
    if (key === 'ws-opts' && raw[key].headers) {
      config[key].headers = {}
      for (const [k, v] of Object.entries(raw[key].headers)) {
        check(
          /^[A-Za-z][\w-]{0,63}$/.test(k) && !['constructor', 'prototype'].includes(k),
          '订阅节点请求头无效。',
        )
        config[key].headers[k] = scalar(v)
      }
    }
  }
  return config
}

export function parseFeed(text) {
  check(typeof text === 'string' && Buffer.byteLength(text) <= LIMIT, '订阅超过 2 MiB。')
  let nodes
  try {
    nodes = parse(text, { maxAliasCount: 0, logLevel: 'error', strict: true })?.proxies
  } catch {}
  check(
    Array.isArray(nodes) && nodes.length && nodes.length <= 1000,
    '请使用含 proxies 列表的 Clash / Mihomo YAML 订阅，最多 1000 个节点。',
  )
  const names = new Set()
  const valid = []
  for (const raw of nodes) {
    if (typeof raw?.type !== 'string' || !Object.hasOwn(formats, raw.type)) continue
    const name = clean(raw.name, '机场节点名称', 180)
    check(!names.has(name), '同一份订阅存在重名节点，请先消除重名。')
    names.add(name)
    try {
      valid.push({ name, config: nodeConfig(raw) })
    } catch (error) {
      if (!(error instanceof PanelError)) throw error
    }
  }
  check(valid.length, '没有受支持的节点，请检查订阅格式、协议和证书设置。')
  return { nodes: valid, skipped: nodes.length - valid.length }
}

export async function fetchFeed(raw, resolve = lookup) {
  const url = new URL(subscriptionURL(raw))
  const hostname = host(url.hostname)
  const signal = AbortSignal.timeout(12000)
  try {
    // Resolve once, filter every answer and pin the socket. Never follow a redirect.
    const addresses = await Promise.race([
      resolve(hostname, { all: true, verbatim: true }),
      new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(new Error()), { once: true }),
      ),
    ])
    check(
      addresses.length && addresses.every((row) => publicIP(row.address)),
      '订阅地址解析到保留地址或内网，已拦截。',
    )
    const ip = addresses.find((row) => row.family === 4) ?? addresses[0]
    const client = url.protocol === 'https:' ? https : http
    const text = await new Promise((accept, reject) => {
      const req = client.get(
        url,
        {
          signal,
          agent: false,
          family: ip.family,
          autoSelectFamily: false,
          lookup: (_host, _opts, cb) => cb(null, ip.address, ip.family),
          headers: { 'user-agent': 'clash.meta', 'accept-encoding': 'identity' },
        },
        (res) => {
          if (res.statusCode !== 200 || Number(res.headers['content-length']) > LIMIT) {
            reject(new PanelError('订阅未返回有效内容。请使用最终地址，响应上限 2 MiB。'))
            return res.destroy()
          }
          const chunks = []
          let length = 0
          res.on('error', reject)
          res.on('data', (chunk) => {
            length += chunk.length
            if (length > LIMIT) return res.destroy(new PanelError('订阅超过 2 MiB。'))
            chunks.push(chunk)
          })
          res.on('end', () => accept(Buffer.concat(chunks).toString('utf8')))
        },
      )
      req.on('error', reject)
    })
    return parseFeed(text)
  } catch (error) {
    if (error instanceof PanelError) throw error
    throw new PanelError('无法读取订阅，请检查地址、网络或证书。', 502)
  }
}
