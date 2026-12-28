const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const iconMap = {
  dash: 'M3 3h7v7H3z M14 3h7v5h-7z M3 14h7v7H3z M14 12h7v9h-7z',
  chev: 'm9 6 6 6-6 6',
  down: 'm6 9 6 6 6-6',
  back: 'm15 6-6 6 6 6',
  x: 'M6 6l12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
  check: 'm4 12 5 5L20 6',
  home: 'M3 10 12 3l9 7v10H3zM9 20v-7h6v7',
  globe:
    'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2c5.7 5.5 5.7 14.5 0 20-5.7-5.5-5.7-14.5 0-20Z',
  share:
    'M6 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm17-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm-4 14a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM6 7l11-2M5 9l9 8m3-1 2-8',
  network: 'M9 3h6v6H9zM3 16h6v5H3zM15 16h6v5h-6zM12 9v4M6 16v-3h12v3',
  plug: 'M8 3v5m8-5v5M5 8h14v2a7 7 0 0 1-14 0zM12 17v4',
  box: 'M3 4h18v6H3zM3 14h18v6H3zM6 7h.7M6 17h.7',
  signals: 'M2 12h5l3-9 4 18 3-9h5',
  shield: 'M12 2 4 5v6c0 6 5.4 9.4 8 11 2.6-1.6 8-5 8-11V5zM8 12l3 3 5-6',
  logs: 'M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 8h8M8 12h8M8 16h5',
  backup: 'M4 10V4m0 6h6M4 10a9 9 0 1 1 .4 6M12 7v5l3.5 2',
  cpu: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3M2 15h3m14-6h3m-3 6h3',
  layers: 'm12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  side: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 4v16',
  moon: 'M20.7 15.1A9 9 0 0 1 8.9 3.3a9 9 0 1 0 11.8 11.8Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  bell: 'M5.5 9a6.5 6.5 0 0 1 13 0c0 5.5 2.5 6 2.5 8H3c0-2 2.5-2.5 2.5-8ZM10 20q2 2 4 0',
  import: 'M12 15V3m-5 7 5 5 5-5M4 15v5h16v-5',
  export: 'M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  filter: 'M4 7h9m4 0h3M4 17h3m4 0h9M17 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM11 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  sort: 'M8 20V4M4 8l4-4 4 4m4-4v16m-4-4 4 4 4-4',
  up: 'm6 15 6-6 6 6',
  dl: 'M6 6v12h12M6.5 17.5 19 5',
  ul: 'M18 18V6H6m11.5.5L5 19',
  copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
  edit: 'm15 5 4 4M4 16 17 3a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  refresh: 'M3 10a9 9 0 0 1 15-5l3 3m0-5v5h-5M21 14a9 9 0 0 1-15 5l-3-3m0 5v-5h5',
  users:
    'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12.5 7.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM16 4a4 4 0 0 1 0 7.4M22 21v-2a5 5 0 0 0-4-4.6',
  pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
  play: 'M6 4v16l14-8z',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v5m0-9h.01',
  link: 'M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2',
  zap: 'm14 2-11 12h8l-1 8 11-12h-8z',
}
const I = (key, size = 17, cls = '') =>
  '<svg class="ic ' +
  cls +
  '" aria-hidden="true" width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="' +
  (key === 'more' ? 3.7 : 1.75) +
  '"><path d="' +
  iconMap[key] +
  '"/></svg>'

const regions = {
  SG: '新加坡',
  JP: '日本',
  US: '美国',
  DE: '德国',
  GB: '英国',
  CA: '加拿大',
  AU: '澳大利亚',
  NL: '荷兰',
  KR: '韩国',
  FR: '法国',
  HK: '中国香港',
  TW: '中国台湾',
  OTHER: '其他地区',
}
function flag(c) {
  const rect = (fill, y = 0, h = 20, w = 30, x = 0) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`
  let p = rect('#fff')
  const red = '#ed3442',
    navy = '#2550a2',
    cir = (x, y, r, col) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}"/>`
  if (c === 'SG')
    p +=
      rect(red, 0, 10) +
      cir(6.3, 5, 3.9, 'white') +
      cir(8.1, 5, 3.9, red) +
      [
        [8.6, 2.4],
        [6.5, 4.4],
        [11, 4.4],
        [7.1, 6.9],
        [10, 6.9],
      ]
        .map((x) => cir(...x, 0.61, 'white'))
        .join('')
  else if (c === 'JP') p += cir(15, 10, 6, '#ce1336')
  else if (c === 'US')
    p +=
      Array.from({ length: 7 }, (_, i) => rect('#c33d4f', (40 * i) / 13, 20 / 13)).join('') +
      rect('#334983', 0, 10.8, 13) +
      Array.from({ length: 20 }, (_, i) =>
        cir(1.5 + 2.5 * (i % 5), 1.7 + 2.5 * Math.floor(i / 5), 0.56, '#fff'),
      ).join('')
  else if (c === 'DE') p += rect('#25252b', 0, 7) + rect('#de3036', 7, 6.6) + rect('#ffce48', 13.5, 6.5)
  else if (c === 'FR') p += rect(navy, 0, 20, 10) + rect(red, 0, 20, 10, 20)
  else if (c === 'GB')
    p +=
      rect('#224594') +
      '<path d="M0 0 30 20M30 0 0 20" stroke="white" stroke-width="4"/><path d="M0 0 30 20M30 0 0 20" stroke="#d73242" stroke-width="1.6"/>' +
      rect('white', 6.5, 7) +
      rect('white', 0, 20, 7, 11.5) +
      rect('#d73242', 8, 4) +
      rect('#d73242', 0, 20, 4, 13)
  else if (c === 'NL') p += rect('#c83b44', 0, 6.7) + rect(navy, 13.3, 6.7)
  else if (c === 'CA')
    p +=
      rect(red, 0, 20, 7) +
      rect(red, 0, 20, 7, 23) +
      '<path d="M15 3l2 4 2-1-1 4 3-1-1 4-4 1v3h-2v-3l-4-1-1-4 3 1-1-4 2 1Z" fill="#ed3442"/>'
  else if (c === 'KR')
    p +=
      cir(15, 10, 5, red) +
      '<path d="M10 10a2.5 2.5 0 0 1 5 0 2.5 2.5 0 0 0 5 0A5 5 0 0 1 10 10" fill="#2550a2"/><path d="m4 6 3-3m-1 5 3-3m14-2 3 3m-5-1 3 3M4 14l3 3m-1-5 3 3m12 0 3-3m-1 5 3-3" stroke="#17191d" stroke-width="1.1"/>'
  else
    p =
      rect('#375372') +
      `<text x="15" y="14" fill="white" text-anchor="middle" font-size="10">${c === 'OTHER' ? 'GL' : c}</text>`
  return `<svg class="flag" viewBox="0 0 30 20" role="img" aria-label="${regions[c]}">${p}</svg>`
}
const brand = `<svg viewBox="0 0 36 36" width="34" height="34" fill="none" aria-hidden="true"><path d="m3 22 12-19q3-4 6 0l12 19h-7L18 9 10 22Z" fill="var(--accent)"/><path d="M2 28h7l9-14 9 14h7l-4 6h-7l-5-8-5 8H6Z" fill="var(--accent)"/><path d="m14 15 4-6 4 6-4-1z" opacity=".3" fill="var(--on)"/></svg>`

export { I, regions, flag, esc, brand }
