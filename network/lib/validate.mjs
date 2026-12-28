import { isIP } from 'node:net'
import { domainToASCII } from 'node:url'
import ipaddr from 'ipaddr.js'

export class PanelError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

export function check(ok, message, status) {
  if (!ok) throw new PanelError(message, status)
}

export function clean(value, label, max = 80, optional = false) {
  check(
    typeof value === 'string' &&
      !/[\x00-\x1f\x7f-\x9f]/.test(value) &&
      (optional || value.trim()) &&
      value.length <= max,
    `请检查${label}，最多 ${max} 个字符。`,
  )
  return value.trim()
}

export function port(value) {
  check(/^\d{1,5}$/.test(String(value)) && +value > 0 && +value <= 65535, '端口需在 1 到 65535 之间。')
  return Number(value)
}

export function flag(value) {
  check(typeof value === 'boolean', '请指定启用状态。')
  return value
}

export function publicIP(value) {
  if (!isIP(value)) return false
  const addr = ipaddr.process(value)
  return addr.range() === 'unicast' && (addr.kind() === 'ipv4' || addr.match(ipaddr.parse('2000::'), 3))
}

export function host(value) {
  const raw = clean(value, '主机地址', 255).replace(/^\[(.*)\]$/, '$1')
  check(!/[\s\\/?#@%]/.test(raw), '请填写有效的主机名或 IP。')
  const name = isIP(raw) ? raw : domainToASCII(raw).replace(/\.$/, '').toLowerCase()
  const labels = name.split('.')
  check(
    isIP(name)
      ? publicIP(name)
      : labels.length >= 2 &&
          labels.every((v) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(v)) &&
          !/^\d+$/.test(labels.at(-1)) &&
          !/\.(?:localhost|local|internal|lan|home|arpa)$/.test(name),
    '请使用公网 IP 或完整的公网域名。',
  )
  return name
}

export function subscriptionURL(raw) {
  const value = clean(raw, '订阅地址', 4096)
  let url
  try {
    url = new URL(value)
  } catch {}
  check(
    url &&
      /^https?:$/.test(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.hash &&
      !/\s/.test(value),
    '请输入完整的 HTTP(S) 订阅地址。',
  )
  host(url.hostname)
  return url.href
}

export const regions = ['SG', 'JP', 'US', 'DE', 'GB', 'CA', 'AU', 'NL', 'KR', 'FR', 'HK', 'TW', 'OTHER']
export function credentials(name, password) {
  const username = clean(name ?? '', '用户名', 512, true)
  clean(password ?? '', '密码', 1024, true)
  check(!!username === !!password, '用户名和密码须同时填写，或同时留空。')
  return { username, password: password ?? '' }
}

export function proxyURL(raw) {
  try {
    const value = raw.trim()
    const url = new URL(value)
    const proto = url.protocol.slice(0, -1).toUpperCase()
    if (
      !['SOCKS5', 'HTTP', 'HTTPS'].includes(proto) ||
      /[\s\\?#]/.test(value) ||
      (url.pathname && url.pathname !== '/')
    )
      throw new Error()
    return {
      proto,
      host: host(url.hostname),
      remote: port(url.port || { HTTP: 80, HTTPS: 443 }[proto]),
      ...credentials(decodeURIComponent(url.username), decodeURIComponent(url.password)),
    }
  } catch {
    throw new PanelError('请检查代理链接、地址、端口和凭据。支持 SOCKS5、HTTP、HTTPS。')
  }
}
