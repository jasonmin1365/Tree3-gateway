'use strict'
const $ = (s) => document.querySelector(s),
  $$ = (s) => Array.from(document.querySelectorAll(s))
import { I, regions, flag, esc, brand } from './visuals.js'
const navItems = [
  ['overview', 'dash', '网络概览'],
  ['lines', 'globe', '住宅代理'],
  ['nodes', 'share', '机场节点'],
  ['ports', 'plug', '监听端口'],
  ['monitor', 'signals', '连接监控'],
  ['logs', 'logs', '事件日志'],
  ['backup', 'backup', '备份与恢复'],
  ['version', 'layers', '版本管理'],
]
const subOf = (id) => airports.find((s) => s.id === +id)
const members = (id) => Object.entries(fronts).filter(([i, n]) => n.sub === +id)
const boundLines = (id) => data.filter((a) => a.front && fronts[a.front]?.sub === +id)
const SG_JP_RE = /(新加坡|狮城|singapore|\bsg\b|🇸🇬|日本|东京|大阪|tokyo|osaka|japan|\bjp\b|🇯🇵)/i
const inAuto = (i) =>
  data.some((a) => a.proto === 'AIRPORT_AUTO' && a.enabled) && SG_JP_RE.test(fronts[i]?.name || '')
const allowedNode = (i) => +i === 0 || (!!subOf(fronts[i]?.sub)?.active && !fronts[i]?.missing)
function airportOptions(id = 0) {
  let out = `<option value="0" ${+id === 0 ? 'selected' : ''}>不使用机场（直连住宅代理）</option>`
  for (let s of airports) {
    let items = members(s.id).filter(([key]) => (s.active && !fronts[key].missing) || +id === +key)
    if (!items.length) continue
    out += `<optgroup label="${esc(s.name)}${s.active ? '' : ' · 已停用'}">${items.map(([key, n]) => `<option value="${key}" ${+key === +id ? 'selected' : ''}>${esc(n.name)} · ${n.missing ? '已失效' : s.active ? n.type.toUpperCase() : '订阅已停用'}</option>`).join('')}</optgroup>`
  }
  return out
}
function airportHint(id, proto = '') {
  if (proto === 'AIRPORT_AUTO')
    return '自动测速并在已启用的新加坡/日本节点中优选与故障切换（每 180 秒测速，容差 150 ms）。'
  if (!+id)
    return proto === 'AIRPORT'
      ? '仅机场直出模式必须选择一个已启用的机场节点（请先在「机场节点」中添加并启用订阅）。'
      : '直接连接住宅代理，无需机场订阅。'
  const s = subOf(fronts[id]?.sub)
  return fronts[id]?.missing
    ? '此节点已从订阅中移除。线路保持暂停，请选择可用节点。'
    : !s?.active
      ? '所选机场订阅已停用。可以选择其他节点，或选择「不使用机场」。'
      : '来自「' + esc(s.name) + '」 · 仅当前线路使用此节点。'
}
function blankAir(name, text, action = '') {
  return `<div class="airBlank">${I('share', 24, 'dim')}<h3>${name}</h3><span>${text}</span>${action}</div>`
}
function airportView() {
  let count = airports.filter((s) => s.active).length
  let visible = airportFilter ? airports.filter((s) => s.id === airportFilter) : airports
  const direct = countRef(0)
  const actions =
    `<button class="btn minor" data-action="subSyncAll" aria-label="更新已启用的订阅" title="更新已启用的订阅" ${count ? '' : 'disabled'}>${I('refresh', 16)}<span class="airUpdate">更新已启用订阅</span></button>` +
    btn('添加订阅', 'subAdd', 'plus', 'primary')
  let lines = airports
    .map((s) => {
      const list = members(s.id),
        refs = boundLines(s.id)
      return `<div class="airGrid" data-sid="${s.id}">
  <button class="airName" data-action="subEdit" data-id="${s.id}" title="编辑订阅"><span class="siteicon" ${!s.active ? 'style="background:var(--layer);color:var(--muted)"' : ''}>${I('link', 17)}</span><span style="min-width:0"><b class="ellipsis">${esc(s.name)}</b><span class="subtxt airSample">${I('shield', 12)} 订阅地址已隐藏${s.skipped ? ' · 跳过 ' + s.skipped + ' 个节点' : ''}</span></span></button>
  <button class="asLink" data-label="节点" data-action="subList" data-id="${s.id}" title="筛选该机场的节点">${list.length} 个 ${I('chev', 13)}</button>
  <button class="asLink" data-label="线路" data-action="subRefs" data-id="${s.id}">${refs.length} 条 ${I('chev', 13)}</button>
  <span class="updated">${s.updated ? dateText(s.updated) : '未更新'}</span>
  <button class="pillSwitch ${s.active ? 'green' : 'muted'}" type="button" role="switch" aria-label="${s.active ? '停用' : '启用'}${esc(s.name)}" aria-checked="${s.active}" data-action="subSwitch" data-id="${s.id}"><span class="track"></span>${s.active ? '已启用' : '未启用'}</button>
  <span class="ctrls">${iconbtn('refresh', '更新订阅', 'subSync', s.id)}${iconbtn('edit', '编辑订阅', 'subEdit', s.id)}${iconbtn('trash', '删除订阅', 'subDelete', s.id)}</span></div>`
    })
    .join('')
  const subs = `<div class="panel airBlock"><div class="headline"><div class="flex"><h2>机场订阅</h2><span class="tag">${airports.length}</span></div><span class="sm muted">已启用 ${count} / ${airports.length}</span></div>${lines ? '<div class="airGrid airLabels"><span>订阅名称</span><span>机场节点</span><span>关联线路</span><span>上次更新</span><span>启用状态</span><span>操作</span></div>' + lines : blankAir('暂无订阅', '住宅代理仍可正常使用。', btn('添加订阅', 'subAdd', 'plus', 'small'))}</div>`
  let nodes = visible.flatMap((s) =>
    members(s.id).map(([i, n]) => {
      const eligible = s.active && !n.missing
      const st = n.missing
        ? badge('已失效', 'red')
        : !s.active
          ? badge('已停用', 'dim')
          : n.lat < 0
            ? badge('异常', 'red')
            : n.lat > 0
              ? badge('正常')
              : badge('未检测', 'dim')
      return `<div class="airGrid airportNodes" data-nid="${i}"><span class="flex airportIdent"><span class="siteicon">${I('share', 15)}</span><b class="ellipsis" title="${esc(n.name)}">${esc(n.name)}</b></span><span class="airOrigin ellipsis" title="${esc(s.name)}">${esc(s.name)} · ${esc(n.type?.toUpperCase())}</span><span class="nodelat">${eligible && (countRef(+i) || inAuto(+i)) ? btn(n.lat > 0 ? n.lat + ' ms' : '检测', 'nodeTest', '', 'small', i) : '—'}</span><span class="nodeMode">${st}</span><span class="nodeRef muted" data-label="关联">${countRef(+i)} 条</span><span class="nodeLink">${btn('查看线路', 'showNode', '', 'small', i)}</span></div>`
    }),
  )
  let picker = `<label class="bareselect"><select id="airFilter" aria-label="按机场订阅筛选"><option value="0">全部订阅</option>${airports.map((s) => `<option value="${s.id}" ${s.id === airportFilter ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>${I('down', 14)}</label>`
  const list = `<div class="panel airBlock" id="airNodes"><div class="headline"><div class="flex"><h2>节点列表</h2><span class="tag">${nodes.length}</span></div>${picker}</div>${nodes.length ? '<div class="airGrid airportNodes airLabels"><span>节点名称</span><span>所属机场</span><span>延迟</span><span>节点状态</span><span>关联线路</span><span>操作</span></div>' + nodes.join('') : blankAir('暂无机场节点', '启用或手动更新订阅后，节点会显示在这里。')}</div>`
  return `<div class="airHeading">${title('机场节点', actions)}</div><div class="airTop">${I('info', 15)}<span>新建住宅代理默认不使用机场。启用订阅后，可按线路选择节点。</span></div><div class="column">${subs}${list}
 <div class="spread wrap mid" style="padding:3px 1px 0"><button class="textlink" data-action="showNode" data-id="0">${direct} 条住宅线路未使用机场 ${I('chev', 14)}</button><span class="sm muted">只导入节点，忽略订阅中的规则和脚本。</span></div></div>`
}

function clearFilters() {
  filter = 'all'
  query = ''
  locationFilter = ''
  page = 1
  sort = ''
  direction = 1
  selected.clear()
}
function status(a) {
  let key = stateOf(a)
  return testing.has(a.id)
    ? `<span class="state blue">${I('refresh', 13, 'spinning')}检测中</span>`
    : `<span class="state ${colors[key]}"><i class="dot"></i>${states[key]}</span>`
}
const iconbtn = (icon, title, a, id = '', cls = '') =>
  `<button type="button" class="ibox ${cls}" title="${title}" aria-label="${title}" data-action="${a}" data-id="${id}">${I(icon, 17)}</button>`
const btn = (label, a, icon = '', type = '', id = '') =>
  `<button type="button" class="btn ${type}" data-action="${a}" data-id="${id}">${icon ? I(icon, 16) : ''}${label}</button>`
const badge = (text, cl = 'green') => `<span class="state ${cl}"><i class="dot"></i>${text}</span>`
function ident(a) {
  return `<button class="ident flex" data-action="detail" data-id="${a.id}">${flag(a.region)}<div><b title="${esc(a.name)}">${esc(a.name)}</b><div class="subtxt">${a.legacy ? '旧版共享 · ' : a.isp ? esc(a.isp) + ' · ' : ''}${a.proto === 'AIRPORT_AUTO' ? '自动切换 · SG/JP' : a.proto === 'AIRPORT' ? '仅机场直出' : a.proto}</div></div></button>`
}
function title(name, actions = '') {
  return `<div class="pageTitle"><h1>${name}</h1><div class="flex">${actions}</div></div>`
}
function shell() {
  const nav = (a, b) =>
    navItems
      .slice(a, b)
      .map(
        ([k, icon, t]) =>
          `<button class="navitem ${k === current ? 'active' : ''}" data-action="nav" data-id="${k}" ${k === current ? 'aria-current="page"' : ''}>${I(icon, 18)}${t}${k === 'lines' ? '<span class="n">' + data.length + '</span>' : ''}</button>`,
      )
      .join('')
  const name = navItems.find((x) => x[0] === current)[2]
  document.title = name + ' · Tree3 Network'
  $('#side').innerHTML =
    `<div class="brand">${brand}<div class="wordmark">Tree3<span>Network</span></div></div>
 <button class="site" data-action="site"><span class="siteicon">${I('box', 18)}</span><div class="grow"><b>Tree3 网关</b><div class="sm muted">${gatewayBadge()}</div></div>${I('chev', 14, 'dim')}</button>
 <nav><div class="navlabel">网络管理</div>${nav(0, 4)}<div class="navlabel">运行监控</div>${nav(4, 6)}<div class="navlabel">系统</div>${nav(6, 8)}</nav>
 <div class="sidefoot"><button class="kern" data-action="nav" data-id="version"><span class="chipicon">${I('cpu', 17)}</span><div class="grow"><div class="mid"><b>Mihomo</b> <span class="${live.online ? 'green' : 'red'}">●</span></div><div class="smallver">${esc(live.version || '未连接')}</div></div>${I('chev', 15, 'dim')}</button></div>`
  $('#top').innerHTML =
    `<div class="flex bread">${iconbtn('side', '展开或收起导航', 'fold')}<span class="vline"></span><span class="muted envname">${['backup', 'version'].includes(current) ? '系统' : ['logs', 'monitor'].includes(current) ? '运行监控' : '网络管理'}</span>${I('chev', 13, 'dim desktop')}<span class="pageName">${name}</span></div>
 <div class="flex rightTools"><button class="applylink ${state.pending ? 'dirty' : ''}" data-action="${state.pending ? 'review' : 'reload'}">${I(state.pending ? 'check' : 'refresh', 14)}${state.pending ? '待应用' : '刷新'}</button><span class="vline"></span>${iconbtn(document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon', '切换明暗主题', 'theme')}<button class="ibox bellitem" aria-label="通知" title="通知" data-action="alerts">${I('bell', 18)}${unread ? '<span class="hintdot"></span>' : ''}</button><span class="vline"></span><button class="user" aria-label="管理菜单" data-action="profile">${I('users', 16)}</button></div>`
}

function trace(a, width, height, max) {
  return a
    .map(
      (v, i) =>
        (i ? 'L' : 'M') +
        ((i * width) / (a.length - 1)).toFixed(1) +
        ' ' +
        (height - (v / max) * height).toFixed(1),
    )
    .join(' ')
}
function graph(big = false) {
  let [d, u] = makeTraffic(),
    w = 600,
    h = 92,
    peak = Math.max(...d, ...u, 0.1) * 1.07,
    tm = new Date()
  tm.setSeconds(0, 0)
  const y = (arr, col, name) =>
    `<defs><linearGradient id="g${name}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="var(--${col})" stop-opacity=".26"/><stop offset="1" stop-color="var(--${col})" stop-opacity=".01"/></linearGradient></defs><path d="${trace(arr, w, h, peak)} L600 92 H0 Z" fill="url(#g${name})"/><path d="${trace(arr, w, h, peak)}" fill="none" stroke="var(--${col})" stroke-linejoin="round" vector-effect="non-scaling-stroke" stroke-width="1.8"/>`
  return `<div class="trendhead"><span class="hlabel">流量趋势</span><div class="trlabels">
 <span>${I('dl', 13, 'green')}<b>${d.at(-1)}</b>Mbps</span><span>${I('ul', 13, 'blue')}<b>${u.at(-1)}</b>Mbps</span></div><label class="bareselect"><select id="range" aria-label="趋势时间范围">${[1, 6, 24].map((i) => `<option ${range === i ? 'selected' : ''} value="${i}">近 ${i} 小时</option>`).join('')}</select>${I('down', 13)}</label></div>
 <figure><div id="traffic" data-end="${+tm}" class="chart" ${big ? 'style="height:184px;margin-top:15px"' : ''}><svg viewBox="0 0 600 92" preserveAspectRatio="none" role="img" aria-label="下载与上传流量趋势"><path d="M0 2H600M0 32H600M0 62H600M0 92H600" stroke="var(--control)" stroke-dasharray="3 5" fill="none" opacity=".77" vector-effect="non-scaling-stroke"/>${y(d, 'accent', 'down')}${y(u, 'blue', 'up')}</svg><span class="cursor" hidden></span><div class="popchart" hidden></div></div><div class="axis">${Array.from({ length: 5 }, (_, i) => '<span>' + new Date(+tm - (4 - i) * range * 900000).toTimeString().slice(0, 5) + '</span>').join('')}</div></figure>`
}
function health() {
  let nums = Object.keys(states).map((s) => data.filter((a) => stateOf(a) === s).length),
    total = data.length,
    offset = 0
  const arcs = nums
    .map((n, i) => {
      if (!n) return ''
      const size = (n / total) * 100,
        gap = n === total ? 0 : Math.min(1.55, size * 0.22)
      const code = `<circle cx="50" cy="50" r="43" pathLength="100" stroke="var(--${['accent', 'bad', 'off', 'blue'][i]})" stroke-width="8" stroke-dasharray="${size - gap} 100" stroke-dashoffset="${-offset}" fill="none" transform="rotate(-90 50 50)"/>`
      offset += size
      return code
    })
    .join('')
  return `<div class="health panel"><section><h3 class="hlabel">线路状态</h3><div class="breakdown"><div class="ring"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="43" fill="none" stroke="var(--edge)" stroke-width="8"/>${arcs}</svg><div style="text-align:center"><div class="num">${total}</div><span class="xs muted">总线路</span></div></div><div class="legend">${Object.keys(
    states,
  )
    .map(
      (s, i) =>
        `<button data-action="filter" data-id="${s}"><i class="dot ${colors[s]}"></i>${states[s]}<b>${nums[i]}</b></button>`,
    )
    .join('')}</div></div></section>
 <section><div class="spread"><h3 class="hlabel">本月流量</h3> <span class="green sm percent">${Math.round(usage() * 10) / 10}%</span></div><div><div class="quota"><div class="used">${(live.bytes / 1e9).toFixed(2)} <small>GB</small></div><span class="muted mid">/ 1 TB</span></div><div class="quotabar">${Array.from({ length: 40 }, (_, i) => `<i class="${i < usage() * 0.4 ? 'filled' : ''}"></i>`).join('')}</div><div class="spread muted sm"><span>估算剩余 ${Math.max(0, 1000 - live.bytes / 1e9).toFixed(1)} GB</span><span class="desktop">内核双向估算</span></div></div></section>
 <section class="trend">${graph()}</section></div>`
}
function chartEvents() {
  const el = $('#traffic')
  if (!el) return
  let [d, u] = makeTraffic(),
    tip = el.querySelector('.popchart'),
    marker = el.querySelector('.cursor')
  el.onpointermove = (e) => {
    let r = el.getBoundingClientRect(),
      f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      i = Math.round(f * (d.length - 1)),
      at = new Date(+el.dataset.end - (1 - f) * range * 3600000)
    marker.hidden = tip.hidden = false
    marker.style.left = f * 100 + '%'
    tip.style.left = Math.max(0, Math.min(r.width - 130, r.width * f + (f > 0.6 ? -127 : 9))) + 'px'
    tip.innerHTML = `<b>${at.toTimeString().slice(0, 5)}</b><div class="green">下载 ${d[i]} Mbps</div><div class="blue">上传 ${u[i]} Mbps</div>`
  }
  el.onpointerleave = () => {
    marker.hidden = tip.hidden = true
  }
}
function filtered() {
  let a = data.filter(
    (x) =>
      (filter === 'all' || stateOf(x) === filter) &&
      (!locationFilter || locationFilter === x.region) &&
      [x.name, x.ip, x.port, x.isp, x.region, regions[x.region], fronts[x.front]?.name, x.proto]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const val = (x) => (sort === 'ms' && x.ms <= 0 ? 99999 : x[sort])
  if (sort)
    a.sort(
      (x, y) =>
        direction * (typeof val(x) === 'string' ? val(x).localeCompare(val(y), 'zh-CN') : val(x) - val(y)),
    )
  return a
}
function table() {
  return `<div class="panel" id="linesPanel"><div class="toolbar"><div class="tabs" id="tabs"></div><div class="flex tableBtns">
 <label class="search">${I('search', 16)}<input aria-label="搜索线路" placeholder="搜索名称、IP 或端口" id="q" type="search" value="${esc(query)}" autocomplete="off"><kbd>/</kbd></label>
 <button class="btn ${locationFilter ? 'on' : ''}" data-action="region" title="按地区筛选">${I('filter', 15)}${locationFilter ? regions[locationFilter] : '筛选'}</button>
 <button class="btn" data-action="testAll">${I('signals', 16)}全部检测</button></div></div><div id="records"></div></div>`
}

function fill() {
  if (!$('#records')) return
  $('#tabs').innerHTML = Object.entries({ all: '全部', ...states })
    .map(
      ([k, v]) =>
        `<button data-action="filter" data-id="${k}" class="${k === filter ? 'sel' : ''}" aria-pressed="${k === filter}">${v}<em>${k === 'all' ? data.length : data.filter((a) => stateOf(a) === k).length}</em></button>`,
    )
    .join('')
  let list = filtered(),
    pages = Math.max(1, Math.ceil(list.length / size))
  page = Math.min(pages, Math.max(1, page))
  const rows = list.slice((page - 1) * size, page * size)
  const col = (label, key, cls = '') =>
    `<th class="${cls}">${key ? `<button class="sort ${sort === key ? 'sorted' : ''}" data-action="sort" data-id="${key}">${label}${I(sort === key ? (direction === 1 ? 'up' : 'down') : 'sort', 13)}</button>` : label}</th>`
  const selectedOnPage = rows.filter((a) => selected.has(a.id)).length
  $('#records').innerHTML =
    `${selected.size ? `<div class="bulk flex wrap"><span class="grow">已选 ${selected.size} 条</span>${btn('检测', 'batchTest', 'signals', 'small')}${btn('启用', 'enable', 'play', 'small')}${btn('停用', 'disable', 'pause', 'small')}${iconbtn('x', '取消选择', 'clearSel')}</div>` : ''}
 ${
   !list.length
     ? `<div class="empty">${I('search', 28)}<h3>${data.length ? '未找到符合条件的线路' : '还没有住宅代理'}</h3>${data.length ? btn('清除筛选', 'clear') : btn('添加第一条线路', 'add', 'plus', 'small')}</div>`
     : `
 <div class="tablewrap"><table class="data routetable"><thead><tr><th class="check"><input aria-label="选择本页全部" type="checkbox" id="selectPage" ${rows.length === selectedOnPage ? 'checked' : ''}></th>${col('代理名称', 'name')}${col('出口 IP')}${col('监听端口', 'port')}${col('机场节点', null, 'midOnly')}${col('延迟', 'ms')}${col('绑定备注', 'refs', 'wideOnly')}${col('状态')}${col('操作')}</tr></thead><tbody>${rows
   .map(
     (a) => `<tr data-row="${a.id}" class="${selected.has(a.id) ? 'selected' : ''}">
 <td class="check"><input type="checkbox" aria-label="选择 ${esc(a.name)}" data-select="${a.id}" ${selected.has(a.id) ? 'checked' : ''}></td><td class="identity">${ident(a)}</td>
 <td class="ipcell"><button class="mono addr" ${a.ip ? 'title="复制出口 IP"' : 'disabled'} data-action="copy" data-id="${a.id}">${a.ip ? esc(a.ip) + I('copy', 13) : '未检测'}</button></td>
 <td class="porta"><span class="mono">${a.port}</span></td>
 <td class="forward midOnly"><span class="pre">${a.proto === 'AIRPORT_AUTO' ? I('share', 14) + 'SG/JP 自动切换' : a.front ? I('share', 14) + esc(fronts[a.front]?.name) : '不使用机场'}</span></td><td class="delaycell">${delay(a)}</td>
 <td class="accountcell wideOnly"><button class="assoc" data-action="accounts" data-id="${a.id}" title="查看绑定备注">${I('users', 15)}${a.refs ? '已标记' : '—'}</button></td>
 <td class="statuscell">${status(a)}</td><td class="ops"><div class="ctrls">${iconbtn('signals', '检测线路', 'test', a.id, 'testone')}${iconbtn('edit', '编辑代理', 'edit', a.id, 'editbtn')}${iconbtn('more', '更多操作', 'more', a.id)}</div></td></tr>`,
   )
   .join('')}</tbody></table></div>`
 }
 <div class="tfoot"><span>共 ${list.length} 条线路</span><div class="flex"><label class="bareselect"><select id="perPage" aria-label="每页条数">${[5, 8, 10, 20].map((n) => `<option ${size === n ? 'selected' : ''} value="${n}">${n} 条 / 页</option>`).join('')}</select>${I('down', 13)}</label><button aria-label="上一页" class="ibox" data-action="prev" ${page <= 1 ? 'disabled' : ''}>${I('back', 15)}</button><span class="pageNo">${page}</span><button aria-label="下一页" class="ibox" data-action="next" ${page >= pages ? 'disabled' : ''}>${I('chev', 15)}</button></div></div>`
  if ($('#selectPage')) $('#selectPage').indeterminate = selectedOnPage > 0 && selectedOnPage < rows.length
}
function navigate(where) {
  current = where
  rememberPage(where)
  clearFilters()
  closeModal()
  document.body.classList.remove('nav-open')
  render()
  window.scrollTo(0, 0)
}
function notify(msg) {
  clearTimeout(timer)
  let t = $('#toast')
  t.innerHTML = I('info', 17) + esc(msg)
  t.hidden = false
  timer = setTimeout(() => {
    t.hidden = true
  }, 2700)
}
const dlg = $('#dlg')
function closeModal() {
  if (dlg.open) dlg.close()
  openedId = null
}
function windowBox(name, content, actions = '', drawer = false) {
  dlg.className = drawer ? 'drawer' : ''
  dlg.innerHTML = `<div class="dialogtop"><h2 id="dlgtitle">${name}</h2>${iconbtn('x', '关闭', 'close')}</div><div class="dialogbody">${content}</div>${actions ? '<div class="dialogfoot">' + actions + '</div>' : ''}`
  if (!dlg.open) dlg.showModal()
  dlg.querySelector('.dialogbody').scrollTop = 0
}
function popup(el, items) {
  let n = $('#menu')
  n.innerHTML = items
    .filter(Boolean)
    .map(
      ([label, a, ico, id = '', cl = '']) =>
        `<button data-action="${a}" data-id="${id}" class="${cl}">${ico ? I(ico, 15) : ''}${esc(label)}</button>`,
    )
    .join('')
  n.hidden = false
  n.anchor = el
  positionMenu()
  n.querySelector('button')?.focus({ preventScroll: true })
}
const note = (text, cl = '') => `<div class="note ${cl}">${I('info', 16)}<div>${text}</div></div>`
const section = (heading, what) =>
  `<div class="section">${heading ? '<h3>' + heading + '</h3>' : ''}${what}</div>`
const pairs = (items) =>
  `<dl class="infoPairs">${items.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>`
function route(a) {
  let bits =
    a.proto === 'AIRPORT_AUTO'
      ? [
          ['box', '网关', a.port ? '端口 ' + a.port : '内网'],
          ['share', '自动切换 (SG/JP)', '测速优选·故障切'],
        ]
      : a.proto === 'AIRPORT'
        ? [
            ['box', '网关', a.port ? '端口 ' + a.port : '内网'],
            ['share', a.front ? fronts[a.front]?.name : '请选择机场节点', regions[a.region] || '机场直出'],
          ]
        : [
            ['box', '网关', a.port ? '端口 ' + a.port : '内网'],
            ...(a.front ? [['share', fronts[a.front]?.name, '机场节点']] : []),
            ['globe', a.name || '住宅代理', regions[a.region] || '出口'],
          ]
  return `<div class="route">${bits.map(([ico, n, t], i) => `<div class="station"><span class="pin" ${(a.front && (!allowedNode(a.front) || fronts[a.front].lat < 0) && i === 1) || (a.ms === -1 && i === bits.length - 1) ? 'style="color:var(--bad);background:var(--errorbg)"' : ''}>${I(ico, 18)}</span><b>${esc(n)}</b><small>${esc(t)}</small></div>`).join('<div class="arrow"></div>')}</div>`
}
const options = (o, v) =>
  Object.entries(o)
    .map(([k, t]) => `<option value="${k}" ${String(v) === k ? 'selected' : ''}>${esc(t)}</option>`)
    .join('')
const field = (label, html, full = false) =>
  `<label class="field ${full ? 'span' : ''}"><span>${label}</span>${html}</label>`
const inp = (id, val, ph = '', n = 48) =>
  `<input autocomplete="off" id="${id}" maxlength="${n}" placeholder="${ph}" value="${esc(val)}">`
const nextPort = () => {
  let p = 11001
  while (usedPorts.has(p)) p++
  return p
}
function fail(msg, key) {
  $('#error').textContent = msg
  if (key) $(key)?.focus()
  return false
}
const block = (name, content, extra = '') =>
  `<section class="panel" style="overflow:hidden"><div class="headline"><h2>${name}</h2>${extra}</div>${content}</section>`
const row = (icon, name, subtitle, after = '') =>
  `<div class="cellLine"><span class="siteicon">${I(icon)}</span><div class="grow" style="overflow-wrap:anywhere"><b>${esc(name)}</b><div class="muted sm" style="margin-top:4px">${esc(subtitle)}</div></div><div class="flex wrap end">${after}</div></div>`
const logRows = (logs) =>
  logs
    .map((o) =>
      row(
        o.status === 'err' ? 'info' : 'logs',
        o.name,
        o.msg,
        `<span class="mono sm ${colors[o.status]}">${o.time}</span>`,
      ),
    )
    .join('')
const countRef = (i) => data.filter((a) => a.front === i).length

function airField(s) {
  return `<div class="airFields"><div class="titleLine"><b>${s ? '订阅信息' : '机场订阅'}</b><span>${s ? '' : `${iconbtn('x', '移除此条', 'subMinus')}`}</span></div>
 ${field('订阅名称', `<input class="sName" autocomplete="off" placeholder="例如 亚洲线路" maxlength="30" value="${esc(s?.name)}">`)}
 <div class="field"><span>订阅地址</span><div class="urlField"><input class="sURL" aria-label="订阅地址" type="password" autocomplete="new-password" spellcheck="false" placeholder="${s ? '留空保留已保存的地址' : 'https://…'}" maxlength="2048" ><button data-action="subReveal" type="button">显示</button></div></div>
 <div class="spread"><span class="muted mid">启用此订阅</span><button type="button" role="switch" class="pillSwitch" data-action="draftSwitch" aria-label="启用此订阅" aria-checked="${!!s?.active}"><span class="track"></span></button></div></div>`
}
function renumber() {
  let fields = $$('.airFields')
  fields.forEach((f, i) => {
    f.querySelector('b').textContent = fields.length > 1 ? '机场订阅 ' + (i + 1) : '机场订阅'
    const del = f.querySelector('[data-action="subMinus"]')
    if (del) del.hidden = fields.length === 1
  })
  const b = $('#subAddBtn')
  if (b) b.textContent = '添加' + (fields.length > 1 ? ' ' + fields.length + ' 个' : '') + '订阅'
}
function airForm(s) {
  const editing = !!s
  windowBox(
    editing ? '编辑机场订阅' : '添加机场订阅',
    `<div class="column">${note('支持 Clash / Mihomo YAML 订阅。建议使用 HTTPS。保存后，订阅地址仅存于服务器。')}<div class="airBunch">${airField(s)}</div>
 ${editing ? '' : '<button class="airFieldButton" data-action="subPlus">' + I('plus', 16) + '再添加一个订阅</button>'}
 <span class="airCaption">${editing ? '更改订阅不会改动住宅代理的端口。' : '新订阅默认关闭。'}启用后可在住宅代理中选用节点，不会自动分配。</span>
 <div class="err" role="alert" id="error"></div></div>`,
    btn('取消', 'close') +
      `<button type="button" class="btn primary" id="subAddBtn" data-action="subSave" data-id="${s?.id || ''}">${editing ? '保存更改' : '添加订阅'}</button>`,
    true,
  )
  if (!editing) renumber()
  $('.sName').focus()
}
function showAirRefs(s, removing = false) {
  let refs = boundLines(s.id)
  windowBox(
    removing ? '请先解除线路关联' : esc(s.name) + ' · 关联线路',
    (removing
      ? note('此订阅仍关联住宅线路。请先将下列线路改为「不使用机场」或选择其他机场节点。', 'warn')
      : '') +
      (refs.length
        ? refs
            .map(
              (a) =>
                `<div class="airRef spread"><div class="name"><b>${esc(a.name)}</b><p class="muted sm">${esc(fronts[a.front].name)} · ${a.port}</p></div>${btn('编辑线路', 'edit', 'edit', 'small', a.id)}</div>`,
            )
            .join('')
        : note('没有住宅代理正在使用此订阅。')),
    btn('关闭', 'close'),
  )
}
function closePopup() {
  let n = $('#menu')
  n.hidden = true
  n.anchor = null
}
function positionMenu() {
  const n = $('#menu')
  if (n.hidden) return
  if (!n.anchor?.isConnected) return closePopup()
  const r = n.anchor.getBoundingClientRect()
  if (r.bottom < 2 || r.top > innerHeight || !r.width) return closePopup()
  n.style.left = Math.max(8, Math.min(innerWidth - n.offsetWidth - 9, r.right - n.offsetWidth)) + 'px'
  n.style.top =
    Math.max(
      8,
      Math.min(
        innerHeight - n.offsetHeight - 8,
        r.bottom + n.offsetHeight + 8 > innerHeight ? r.top - n.offsetHeight - 5 : r.bottom + 6,
      ),
    ) + 'px'
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]'),
    tr = e.target.closest('[data-row]')
  closePopup()
  if (el && !el.disabled && !busy) act(el).catch(report)
  else if (tr && !e.target.closest('input,button')) detail(rowOf(tr.dataset.row))
  if (!busy && e.target === dlg) {
    let box = dlg.getBoundingClientRect()
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)
      closeModal()
  }
})
document.addEventListener('input', (e) => {
  if (e.target.closest('.airFields')) {
    e.target.removeAttribute('aria-invalid')
    $('#error').textContent = ''
  }
  if (e.target.id === 'q') {
    query = e.target.value
    page = 1
    selected.clear()
    fill()
  }
})
document.addEventListener('change', (e) => {
  let el = e.target
  if (el.id === 'airFilter') {
    airportFilter = +el.value
    render()
    $('#airFilter').focus({ preventScroll: true })
  } else if (el.id === 'range') {
    range = +el.value
    render()
  } else if (el.id === 'perPage') {
    size = +el.value
    page = 1
    selected.clear()
    fill()
  } else if (el.id === 'selectPage') {
    filtered()
      .slice((page - 1) * size, page * size)
      .forEach((a) => (el.checked ? selected.add(a.id) : selected.delete(a.id)))
    fill()
  } else if (el.dataset.select) {
    let i = +el.dataset.select
    el.checked ? selected.add(i) : selected.delete(i)
    fill()
  }
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closePopup()
    document.body.classList.remove('nav-open')
    $('#top [data-action="fold"]')?.setAttribute('aria-expanded', String(isNavOpen()))
  }
  if (!dlg.open && e.key === '/' && !e.target.closest('input,select,textarea') && $('#q')) {
    e.preventDefault()
    $('#q').focus()
  }
})
window.addEventListener('scroll', positionMenu, { passive: true })
window.addEventListener('resize', positionMenu)
function rememberPage(where) {
  try {
    history.replaceState(null, '', '#' + where)
  } catch {}
}
function hashPage() {
  return navItems.some(([k]) => k === location.hash.slice(1)) ? location.hash.slice(1) : 'lines'
}

const states = { ok: '正常', err: '异常', off: '停用', idle: '待检' }
const colors = { ok: 'green', err: 'red', off: 'dim', idle: 'blue' }
let state,
  live,
  historyLog = [],
  data = [],
  airports = [],
  fronts = {},
  airportFilter = 0,
  usedPorts = new Set()
let current = hashPage(),
  filter = 'all',
  query = '',
  locationFilter = '',
  sort = '',
  direction = 1,
  page = 1,
  size = 8,
  range = 1,
  unread = false,
  timer,
  openedId = null,
  busy = false
let session = localStorage.getItem('tree3-session') || ''
const selected = new Set(),
  testing = new Set()
const rowOf = (id) => data.find((a) => a.id === +id)
const dateText = (t) =>
  t
    ? new Date(t).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '—'
const shortTime = (t) => (t ? new Date(t).toTimeString().slice(0, 8) : '—')
const usage = () => live.bytes / 1e10
const bytes = (n) =>
  n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB'
const stateOf = (a) =>
  !a.usable
    ? 'off'
    : !live.online || live.failed?.includes(a.port)
      ? 'err'
      : a.ms == null
        ? 'idle'
        : a.ms < 0
          ? 'err'
          : 'ok'
const gatewayBadge = () =>
  !live.online
    ? badge('内核离线', 'red')
    : live.failed?.length
      ? badge('部分异常', 'red')
      : badge('内核运行中')
const getValue = (key) => $(key).value.trim()
function delay(a) {
  if (!a.usable || a.ms == null) return '<span class="dim">—</span>'
  if (a.ms < 0) return `<span class="red delay">${a.sameAsHost ? '与主机相同' : '失败'}</span>`
  return `<span class="delay ${a.ms > 600 ? 'warn' : a.ms > 250 ? 'blue' : 'green'}">${a.ms} ms</span>`
}

function makeTraffic() {
  const last = Math.floor(Date.now() / 60000)
  const buckets = new Map(live.history.map(([time, d, u]) => [time, [d, u]]))
  return [0, 1].map((key) =>
    Array.from({ length: range * 60 + 1 }, (_, i) => {
      const v = buckets.get(last - range * 60 + i)
      return v ? Number(v[key].toFixed(3)) : 0
    }),
  )
}

function syncView(snapshot) {
  state = snapshot
  live = state.live
  airports = state.airports
  if (!subOf(airportFilter)) airportFilter = 0
  fronts = { 0: { name: '不使用机场' } }
  for (const sub of airports)
    for (const node of sub.nodes) {
      fronts[node.id] = { ...node, sub: sub.id, lat: state.changed ? undefined : live.nodes[node.id] }
    }
  data = state.lines.map((a) => ({ ...a, ...(!state.changed ? live.tests[a.id] : {}) }))
  usedPorts = new Set(state.reserved)
  historyLog = state.events.map((e) => ({ ...e, time: dateText(e.time) }))
  unread = live.failed?.length || !live.online || data.some((a) => a.ms < 0)
}

function report(e) {
  if (e.code === 401 && !session) return
  const msg = e.message || '操作失败，请重试。'
  if (!dlg.open) return notify(msg)
  if (!$('#error'))
    $('.dialogbody').insertAdjacentHTML('beforeend', '<p id="error" class="err" role="alert"></p>')
  $('#error').textContent = msg
  $('#error').scrollIntoView({ block: 'nearest' })
}
async function api(path, body) {
  const req = {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-Tree3': '1', Authorization: 'Bearer ' + session },
    cache: 'no-store',
  }
  if (body) req.body = JSON.stringify(body)
  let res, json
  try {
    res = await fetch('/api/' + path, req)
    json = await res.json()
  } catch {
    throw new Error('连接中断，请检查 SSH 隧道和网络面板。')
  }
  if (!res.ok) {
    if (res.status === 401 && path !== 'login') loginScreen()
    throw Object.assign(new Error(json.error || '操作失败，请刷新重试。'), { code: res.status })
  }
  return json
}
function loginScreen() {
  session = ''
  state = null
  localStorage.removeItem('tree3-session')
  closeModal()
  closePopup()
  clearFilters()
  document.body.className = 'locked'
  for (const key of ['#top', '#main', '#side']) $(key).replaceChildren()
  $('#login').innerHTML =
    `<form class="panel loginBox"><div class="brand">${brand}<div class="wordmark">Tree3<span>Network</span></div></div>
  <h1>登录网络管理面板</h1><label class="field"><span>管理员邮箱（可选）</span><input type="email" id="email" name="username" autocomplete="username" placeholder="使用 CONTROL_TOKEN 密钥登录时留空"></label>
  <label class="field"><span>密码 / 管理密钥</span><input type="password" id="token" name="password" autocomplete="current-password" required placeholder="密码或 CONTROL_TOKEN"></label>
  <p class="muted">使用服务器 .env 中的 CONTROL_TOKEN 登录；若配置为「邮箱:密码」格式可填写邮箱与密码，会话最长 8 小时。</p><div class="err" role="alert" id="loginError"></div>
  <button type="submit" class="btn primary">登录</button></form>`
  $('#login form').onsubmit = async (event) => {
    event.preventDefault()
    const button = $('#login button')
    button.disabled = true
    const email = $('#email').value.trim().toLowerCase()
    try {
      const res = await api('login', { token: email ? email + ':' + $('#token').value : $('#token').value })
      $('#token').value = ''
      session = res.session
      localStorage.setItem('tree3-session', session)
      await reload()
    } catch (e) {
      if ($('#loginError'))
        $('#loginError').textContent = e.code === 401 ? (email ? '邮箱或密码不正确。' : '管理密钥不正确。') : e.message
      button.disabled = false
    }
  }
  $('#token').focus()
}
async function reload() {
  const next = await api('state')
  if (!session) return
  syncView(next)
  closeModal()
  document.body.classList.remove('locked')
  $('#login').replaceChildren()
  render()
}
async function submit(kind, body = {}, renderAfter = true) {
  const res = await api('action', { ...body, kind, revision: state.revision })
  syncView(res.state)
  if (renderAfter) {
    closeModal()
    selected.clear()
    render()
    notify(res.message)
  }
  return res.message
}
async function operation(run) {
  if (busy) return
  busy = true
  document.body.setAttribute('aria-busy', 'true')
  try {
    await run()
  } catch (e) {
    if (e.code === 502 && state) {
      const next = await api('state').catch(() => null)
      if (next && next.revision !== state.revision) {
        syncView(next)
        closeModal()
        render()
      }
    }
    throw e
  } finally {
    busy = false
    document.body.removeAttribute('aria-busy')
  }
}

function render() {
  if (!state) return
  shell()
  const name = navItems.find(([key]) => key === current)[2]
  const lines = () =>
    title(name, btn('批量导入', 'import', 'import') + btn('添加代理', 'add', 'plus', 'primary')) +
    health() +
    table()
  const pending = state.pending
    ? `<div class="draftbar"><div class="inline">${I('edit', 16)}<b>草稿已保存</b> <span class="desktop">${state.changed ? '生效前仍使用原线路' : '待保存设置，无需重启'}</span></div><div class="flex">${btn('撤销', 'discard', '', 'small') + btn('检查并应用', 'review', 'check', 'primary small')}</div></div>`
    : ''
  const errors = !live.online
    ? '内核未就绪，正在尝试恢复。'
    : live.failed?.length
      ? '以下端口未启动，未更新正常配置备份。' + live.failed.join('、')
      : ''
  $('#main').innerHTML =
    (errors
      ? `<div class="draftbar warn">${esc(errors)}<div class="flex">${state.canRecover ? btn('恢复正常配置', 'recover', '', 'small') : ''}${btn('重新检查', 'reload', '', 'small')}</div></div>`
      : '') +
    pending +
    (current === 'lines' ? lines() : secondary(name)) +
    `<div class="summaryline"><span class="inline">${I('refresh', 12)}更新于 <time id="syncTime">${shortTime(live.at)}</time></span><span class="version">Tree3 Network · MetaCubeXD v1.281.1</span></div>`
  fill()
  chartEvents()
  const navButton = $('#top [data-action="fold"]')
  navButton?.setAttribute('aria-expanded', String(isNavOpen()))
}
const isNavOpen = () =>
  matchMedia('(max-width:1100px)').matches
    ? document.body.classList.contains('nav-open')
    : !document.body.classList.contains('fold')

function secondary(name) {
  let content,
    cta = ''
  const emptyPanel = (text) => `<div class="airBlank">${text}</div>`
  switch (current) {
    case 'nodes':
      return airportView()
    case 'overview':
      cta = btn('查看住宅代理', 'nav', 'globe', 'primary', 'lines')
      content =
        health() +
        block(
          '网关状态',
          row(
            'cpu',
            'Mihomo ' + (live.version || ''),
            '上次应用 ' + dateText(state.appliedAt),
            gatewayBadge(),
          ) +
            row(
              'plug',
              state.applied.length + ' 个生效入口',
              airports.filter((s) => s.active).length +
                ' 个已启用订阅 · ' +
                countRef(0) +
                ' 条线路不使用机场',
              btn('监听端口', 'nav', '', 'small', 'ports'),
            ) +
            row(
              'network',
              (live.count ?? '—') + ' 个活动连接',
              '每 5 秒采样一次',
              btn('连接监控', 'nav', '', 'small', 'monitor'),
            ),
        ) +
        block('最近事件', logRows(historyLog.slice(0, 4)), btn('全部日志', 'nav', '', 'small', 'logs'))
      break
    case 'ports': {
      const active = state.applied.map((a) => a.port)
      const reserved = state.reserved.filter((p) => !data.some((a) => a.port === p))
      cta = btn('添加代理', 'add', 'plus', 'primary')
      content =
        block(
          '内网监听 · ' + data.length,
          [...data]
            .sort((a, b) => a.port - b.port)
            .map((a) =>
              row(
                'plug',
                'http://mihomo:' + a.port,
                a.name + ' · ' + fronts[a.front].name,
                (live.failed?.includes(a.port) || !live.online
                  ? badge('不可用', 'red')
                  : active.includes(a.port)
                    ? badge('监听中')
                    : badge('未监听', 'dim')) +
                  btn('复制地址', 'copyPort', 'copy', 'small', a.id) +
                  btn('详情', 'detail', '', 'small', a.id),
              ),
            )
            .join('') || emptyPanel('尚未分配监听端口'),
        ) +
        note('在 Sub2API 的代理设置中填写对应内网地址。删除线路后端口仍会保留，避免错绑其他线路。') +
        (reserved.length ? block('保留端口', row('shield', reserved.join('、'), '不再分配给新线路')) : '')
      break
    }
    case 'monitor':
      cta = btn('全部检测', 'testAll', 'signals', 'primary')
      content =
        `<div class="panel" style="padding:20px">${graph(true)}</div>` +
        block(
          '活动连接 · ' + (live.count ?? '—'),
          (live.connections ?? [])
            .map((c) =>
              row(
                'network',
                rowOf(c.line)?.name || '内网连接',
                (c.network || 'TCP').toUpperCase() + ' · 建立于 ' + shortTime(c.start),
                `<span class="green">↓ ${bytes(c.down)}</span><span class="blue">↑ ${bytes(c.up)}</span>`,
              ),
            )
            .join('') || emptyPanel(live.online ? '当前没有活动连接' : '暂时无法读取连接'),
        ) +
        block(
          '线路检测',
          data
            .map((a) =>
              row(
                'signals',
                a.name,
                '端口 ' + a.port + ' · ' + fronts[a.front].name,
                delay(a) + status(a) + btn('检测', 'test', '', 'small', a.id),
              ),
            )
            .join('') || emptyPanel('尚未添加住宅代理'),
        ) +
        note('流量按内核收发字节估算，最多展示 200 个活动连接。检测耗时包含 HTTPS 握手和出口查询。')
      break
    case 'logs':
      content = block(
        '网络事件 · ' + historyLog.length,
        logRows(historyLog) || emptyPanel('暂无网络事件'),
        '<span class="sm muted">最近 250 条</span>',
      )
      break
    case 'backup':
      cta = btn('创建备份', 'backup', 'plus', 'primary')
      content =
        block(
          '配置快照',
          state.snapshots
            .map((s) =>
              row(
                'backup',
                s.name + ' · ' + dateText(s.time),
                s.lines + ' 条线路 · ' + s.subs + ' 个订阅',
                btn('恢复到草稿', 'restore', '', 'small', s.id),
              ),
            )
            .join('') || emptyPanel('还没有快照'),
        ) +
        note(
          '保存最近 10 个快照。快照包含生效的住宅代理和订阅凭据，只存放在服务器数据卷。恢复时先写入草稿，检查后再应用。',
        )
      break
    case 'version':
      content =
        block(
          '网络组件',
          row('layers', 'MetaCubeXD', '内置控制服务', '<span class="mono">v1.281.1</span>') +
            row(
              'cpu',
              'Mihomo',
              '运行中的内核',
              `<span class="mono">${esc(live.version || '未连接')}</span>`,
            ) +
            row('globe', 'Tree3 Network', '独立网络管理面板', '<span class="mono">v1.0.0</span>'),
        ) + note('网络组件随镜像升级。Sub2API 单独维护，账号绑定仍在其原版界面管理。')
      break
  }
  return title(name, cta) + '<div class="column">' + content + '</div>'
}

function detail(a) {
  openedId = a.id
  const problem = a.sameAsHost
    ? '检测到出口与网关相同，请核对代理设置。'
    : !a.enabled
      ? '已手动停用，端口仍保留。'
      : !a.usable
        ? '关联订阅已停用或节点已失效。原绑定仍保留。'
        : a.ms < 0
          ? '出口检测失败，请检查住宅代理和机场节点。'
          : ''
  windowBox(
    '线路详情',
    section(
      '',
      `<div class="spread">${ident(a)}${status(a)}</div>` + (problem ? note(problem, 'warn') : ''),
    ) +
      (a.legacy ? note('旧版共享出口。更换此线路的代理后才会拆分，原监听端口保持不变。', 'warn') : '') +
      section('转发路径', route(a)) +
      section(
        '线路信息',
        pairs([
          ['出口 IP', esc(a.ip || '未检测')],
          ['内网地址', `<span class="mono">http://mihomo:${a.port}</span>`],
          ['代理主机', a.proto === 'AIRPORT_AUTO' ? '自动筛选新加坡/日本机场节点' : a.proto === 'AIRPORT' ? '直出机场节点（无住宅代理）' : esc(a.host) + ' · ' + a.remote],
          ['代理协议', a.proto === 'AIRPORT_AUTO' ? '仅机场自动切换（SG/JP测速）' : a.proto === 'AIRPORT' ? '仅机场直出' : a.proto],
          [
            '机场节点',
            a.proto === 'AIRPORT_AUTO'
              ? 'SG/JP 自动测速与故障切换'
              : a.front
                ? esc(fronts[a.front].name) + ' · ' + esc(subOf(fronts[a.front].sub).name)
                : '不使用机场',
          ],
          ['最近耗时', delay(a)],
          ['最近检测', dateText(a.at)],
          ['绑定备注', esc(a.refs || '未填写')],
        ]),
      ) +
      note('账号由 Sub2API 管理。此处只显示你填写的绑定备注。'),
    btn('复制地址', 'copyPort', 'copy', '', a.id) + btn('编辑代理', 'edit', 'edit', 'primary', a.id),
    true,
  )
}

function edit(item) {
  const a = item || {
    name: '',
    isp: '',
    region: 'SG',
    proto: 'SOCKS5',
    host: '',
    remote: 1080,
    port: nextPort(),
    front: 0,
  }
  openedId = item?.id || null
  windowBox(
    item ? '编辑代理' : '添加代理',
    (a.legacy ? note('此入口沿用旧版共享出口。改名不会拆分，更换出口时需填写独立代理。', 'warn') : '') +
      section(
        '基本信息',
        `<div class="fields">
      ${field('代理名称', inp('fName', a.name, '如 新加坡 03', 80))}
      ${field('所在地区', `<select id="fRegion">${options(regions, a.region)}</select>`)}
      ${field('运营商（可选）', inp('fIsp', a.isp, '如 Singtel', 80))}
      ${field('代理协议', `<select id="fProto">${options({ AIRPORT_AUTO: '仅机场自动切换（SG/JP测速）', AIRPORT: '仅机场直出（不配住宅）', SOCKS5: 'SOCKS5', HTTP: 'HTTP', HTTPS: 'HTTPS' }, a.proto)}</select>`)}
      ${field('代理主机', inp('fHost', a.host, '域名或公网 IP', 255))}
      ${field('远程端口', inp('fRemote', a.remote || 1080, '1080', 5))}
      ${field('用户名（可选）', inp('fUser', a.username, '无需认证时留空', 512))}
      ${field('密码', `<input id="fPass" type="password" autocomplete="new-password" maxlength="1024" placeholder="${a.hasAuth ? '留空保留现有密码' : '与用户名一起填写'}">`)}
      ${a.hasAuth ? '<label class="inline span"><input type="checkbox" id="clearAuth"> 清除已保存的用户名和密码</label>' : ''}
      ${field('绑定备注（可选）', inp('fRefs', a.refs, '填写内部标记，无需提供账号凭据', 256), true)}
    </div>`,
      ) +
      section(
        '网络路径',
        `<div class="fields">${field('内网监听端口', item ? `<input id="fPort" readonly value="${a.port}" title="已固定的入口端口">` : inp('fPort', a.port, '11001', 5))}
      ${field('机场节点（仅机场模式必选）', `<select id="fFront">${airportOptions(a.front)}</select>`)}</div>
      <div id="fHint" class="airCaption">${airportHint(a.front, a.proto)}</div><div id="fRoute">${route(a)}</div>
      ${note('端口固定。代理不可用时停止转发，不自动切换出口。')}<p class="err" role="alert" id="error"></p>`,
      ),
    btn('取消', 'close') + btn('保存草稿', 'save', 'check', 'primary', a.id || ''),
    true,
  )
  const syncMode = () => {
    const proto = getValue('#fProto')
    const auto = proto === 'AIRPORT_AUTO'
    const air = proto === 'AIRPORT' || auto
    for (const id of ['#fHost', '#fRemote', '#fUser', '#fPass', '#clearAuth']) {
      const el = $(id)?.closest('label')
      if (el) el.style.display = air ? 'none' : ''
    }
    const frontEl = $('#fFront')?.closest('label')
    if (frontEl) frontEl.style.display = auto ? 'none' : ''
    $('#fHint').innerHTML = airportHint(+getValue('#fFront'), proto)
    $('#fRoute').innerHTML = route({
      name: getValue('#fName'),
      region: getValue('#fRegion'),
      proto,
      front: +getValue('#fFront'),
      port: getValue('#fPort'),
    })
  }
  syncMode()
  $('#fName').focus()
  for (const key of ['#fName', '#fPort', '#fRegion', '#fFront', '#fProto']) $(key).oninput = syncMode
}

function importDlg() {
  windowBox(
    '批量导入',
    section(
      '',
      note('每行一个代理链接，支持 SOCKS5、HTTP 和 HTTPS。用户名和密码中的特殊字符需要进行 URL 编码。') +
        `<label class="field"><span>代理列表</span><textarea rows="6" id="source" autocomplete="off" spellcheck="false" placeholder="socks5://用户名:密码@主机:端口"></textarea></label>
      <div class="fields">${field('所在地区', `<select id="iReg">${options(regions, 'SG')}</select>`)}${field('机场节点（可选）', `<select id="iFront">${airportOptions(0)}</select>`)}</div>
      <p class="sm muted">从 ${nextPort()} 起分配未使用的内网端口。每次最多 100 条。</p><span id="error" class="err" role="alert"></span>`,
    ),
    btn('取消', 'close') + btn('导入草稿', 'doImport', 'import', 'primary'),
  )
}

let confirmAction
function confirmBox(title, content, label, callback) {
  confirmAction = callback
  windowBox(
    title,
    content + '<p class="err" role="alert" id="error"></p>',
    btn('取消', 'close') + btn(label, 'confirm', 'check', 'primary'),
  )
}

async function review() {
  const { live: status, revision } = await api('live')
  if (revision !== state.revision) throw new Error('另一个窗口已更新配置，请刷新后检查。')
  const { before, after, removed } = state.affected
  const count = status.count
  const restart = state.changed || state.degraded.length > 0
  const affected = data.filter((a) => a.enabled && !a.usable)
  confirmBox(
    '检查并应用',
    section(
      '变更范围',
      pairs([
        ['生效监听', before + ' → ' + after],
        ['将关闭的端口', removed.join('、') || '无'],
        ['活动连接', status.online ? count : '未知'],
        ['机场订阅', airports.length],
      ]),
    ) +
      (affected.length
        ? note('以下线路因机场节点不可用而暂停。' + affected.map((a) => esc(a.name)).join('、'), 'warn')
        : '') +
      (restart
        ? note(
            '应用将重启网络内核，现有连接可能中断。系统会检查端口是否由 Mihomo 监听，实际出口可在应用后检测。',
            'warn',
          )
        : note('仅更新管理数据，无需重启网络内核。')) +
      (restart && count
        ? '<label class="inline"><input id="disconnect" type="checkbox"> 确认中断当前活动连接</label>'
        : ''),
    '立即应用',
    () => {
      if ($('#disconnect') && !$('#disconnect').checked) throw new Error('请先确认中断，或等待连接结束。')
      return submit('apply', { confirm: true, disconnect: !!$('#disconnect')?.checked })
    },
  )
}

function checkRows(ids) {
  if (state.changed) return notify('请先应用或撤销草稿中的线路变更。')
  const queue = ids.filter((i) => rowOf(i)?.usable)
  if (!queue.length) return notify('没有可检测的已启用线路。')
  confirmBox(
    '检测住宅出口',
    note(
      `将通过服务器和 ${queue.length} 个监听端口分别访问 api.ipify.org，核对出口 IP 和 HTTPS 请求耗时。`,
    ),
    '开始检测',
    async () => {
      closeModal()
      let failed = 0
      try {
        for (let i = 0; i < queue.length; i += 24) {
          const batch = queue.slice(i, i + 24)
          batch.forEach((id) => testing.add(id))
          render()
          await submit('test', { ids: batch }, false)
          failed += batch.filter((id) => live.tests[id]?.ms < 0).length
          testing.clear()
        }
        notify(`已检测 ${queue.length} 条，${failed} 条异常`)
      } finally {
        testing.clear()
        render()
      }
    },
  )
}

function editSub(s) {
  const items = $$('.airFields').map((f) => ({
    name: f.querySelector('.sName').value.trim(),
    url: f.querySelector('.sURL').value.trim(),
    active: f.querySelector('[role="switch"]').getAttribute('aria-checked') === 'true',
  }))
  for (const [index, item] of items.entries()) {
    if (!item.name || (!s && !item.url)) return fail('请填写第 ' + (index + 1) + ' 个订阅的名称和地址。')
  }
  if (s && s.active !== items[0].active && boundLines(s.id).length)
    return confirmSub(s, items[0].active, () => submit('sub', { ...items[0], id: s.id }))
  return operation(() => (s ? submit('sub', { ...items[0], id: s.id }) : submit('addSubs', { items })))
}
function confirmSub(s, on, run) {
  const affected = boundLines(s.id).filter((a) => a.enabled)
  if (!affected.length) return operation(run)
  confirmBox(
    on ? '启用订阅' : '停用订阅',
    note(
      on
        ? '应用后恢复仍有可用节点的线路，手动停用的线路保持原状。'
        : '应用后暂停以下线路，保留原有绑定，不切换到其他出口。',
      'warn',
    ) + affected.map((a) => row('plug', a.name, '端口 ' + a.port)).join(''),
    '确认保存',
    run,
  )
}
async function refreshSubs(s) {
  const list = s ? [s] : airports.filter((item) => item.active)
  const failed = []
  let message = ''
  for (const sub of list) {
    try {
      message = await submit('sync', { id: sub.id }, false)
    } catch (e) {
      if (e.code === 401 || e.code === 409 || list.length === 1) throw e
      failed.push(sub.name)
    }
  }
  render()
  notify(
    failed.length
      ? '更新失败，已保留上次节点。' + failed.join('、')
      : list.length === 1
        ? message
        : '已更新 ' + list.length + ' 个订阅',
  )
}

async function copyText(value) {
  try {
    await navigator.clipboard.writeText(value)
    if (dlg.open) closeModal()
    notify('已复制 ' + value)
  } catch {
    windowBox('复制地址', field('请手动复制', inp('manual', value)), btn('关闭', 'close'))
    $('#manual').select()
  }
}

async function act(el) {
  const cmd = el.dataset.action,
    id = el.dataset.id || '',
    key = Number(id),
    a = rowOf(id),
    s = subOf(id),
    b = el.closest('.airFields')
  switch (cmd) {
    case 'nav':
      navigate(id)
      break
    case 'fold':
      document.body.classList.toggle(matchMedia('(max-width:1100px)').matches ? 'nav-open' : 'fold')
      $('#top [data-action="fold"]')?.setAttribute('aria-expanded', String(isNavOpen()))
      break
    case 'theme': {
      const t = document.documentElement.dataset
      t.theme = t.theme === 'dark' ? 'light' : 'dark'
      localStorage.setItem('tree3-theme', t.theme)
      shell()
      break
    }
    case 'profile':
      popup(el, [
        ['版本管理', 'nav', 'layers', 'version'],
        ['退出登录', 'logout', 'back'],
      ])
      break
    case 'logout':
      try {
        await api('logout', {})
      } finally {
        loginScreen()
      }
      break
    case 'site':
      navigate('overview')
      break
    case 'alerts': {
      unread = false
      shell()
      const rows = data.filter((a) => stateOf(a) === 'err' || (a.enabled && !a.usable))
      windowBox(
        '通知',
        rows
          .map((a) =>
            row(
              'info',
              a.name,
              !a.usable ? '关联节点已不可用' : a.sameAsHost ? '出口与主机相同' : '请检查代理和监听端口',
              btn('查看', 'detail', '', 'small', a.id),
            ),
          )
          .join('') || '没有待处理的异常',
        btn('查看日志', 'nav', 'logs', '', 'logs'),
      )
      break
    }
    case 'close':
      closeModal()
      break
    case 'reload':
      return operation(reload)
    case 'review':
      return operation(review)
    case 'discard':
      return confirmBox('撤销草稿', note('恢复当前生效设置，已保留的端口不会重新分配。'), '撤销更改', () =>
        submit('discard'),
      )
    case 'confirm':
      return operation(confirmAction)
    case 'recover':
      return confirmBox(
        '恢复正常配置',
        note('将上次通过监听校验的配置载入草稿，替换当前未应用的修改。'),
        '载入草稿',
        () => submit('recover'),
      )
    case 'backup':
      return operation(() => submit('backup'))
    case 'restore':
      return confirmBox(
        '恢复快照',
        note('恢复会替换现有草稿。检查并应用后才会改变运行线路。'),
        '载入草稿',
        () => submit('restore', { id: key }),
      )
    case 'filter':
      if (current !== 'lines') navigate('lines')
      filter = id
      page = 1
      selected.clear()
      fill()
      break
    case 'sort':
      direction = sort === id ? -direction : 1
      sort = id
      page = 1
      fill()
      break
    case 'region':
      popup(el, [
        ['全部地区', 'setRegion', 'globe', '', !locationFilter ? 'sel' : ''],
        ...Object.entries(regions)
          .filter(([k]) => data.some((x) => x.region === k))
          .map(([k, v]) => [
            v,
            'setRegion',
            locationFilter === k ? 'check' : '',
            k,
            locationFilter === k ? 'sel' : '',
          ]),
      ])
      break
    case 'setRegion':
      locationFilter = id
      page = 1
      selected.clear()
      render()
      break
    case 'clear':
      clearFilters()
      render()
      break
    case 'prev':
      page--
      selected.clear()
      fill()
      break
    case 'next':
      page++
      selected.clear()
      fill()
      break
    case 'clearSel':
      selected.clear()
      fill()
      break
    case 'detail':
    case 'accounts':
      if (a) detail(a)
      break
    case 'copy':
      return copyText(a.ip)
    case 'copyPort':
      return copyText('http://mihomo:' + a.port)
    case 'more':
      popup(el, [
        ['线路详情', 'detail', 'globe', id],
        ['复制内网地址', 'copyPort', 'copy', id],
        a.usable && ['检测线路', 'test', 'signals', id],
        a.enabled ? ['停用线路', 'pause', 'pause', id] : ['启用线路', 'start', 'play', id],
        ['删除代理', 'delete', 'trash', id, 'red'],
      ])
      break
    case 'add':
      edit()
      break
    case 'edit':
      edit(a)
      break
    case 'import':
      importDlg()
      break
    case 'doImport':
      return operation(() =>
        submit('import', {
          text: getValue('#source'),
          region: getValue('#iReg'),
          front: +getValue('#iFront'),
        }),
      )
    case 'save':
      return operation(() =>
        submit('line', {
          id: key,
          name: getValue('#fName'),
          host: getValue('#fHost'),
          remote: getValue('#fRemote'),
          proto: getValue('#fProto'),
          username: getValue('#fUser'),
          password: $('#fPass').value,
          clearAuth: !!$('#clearAuth')?.checked,
          port: getValue('#fPort'),
          region: getValue('#fRegion'),
          isp: getValue('#fIsp'),
          front: +getValue('#fFront'),
          refs: getValue('#fRefs'),
        }),
      )
    case 'enable':
    case 'start':
      return operation(() => submit('toggle', { ids: a ? [a.id] : [...selected], on: true }))
    case 'disable':
    case 'pause': {
      const ids = a ? [a.id] : [...selected]
      return confirmBox(
        '停用线路',
        note(`应用后将暂停 ${ids.length} 条线路，保留监听端口和绑定备注。`, 'warn'),
        '确认停用',
        () => submit('toggle', { ids, on: false }),
      )
    }
    case 'delete':
      if (a.refs)
        return windowBox(
          '请先核对绑定备注',
          note(esc(a.refs), 'warn') + note('确认 Sub2API 中已无引用，再编辑并清除绑定备注。'),
          btn('编辑代理', 'edit', 'edit', 'primary', a.id),
        )
      return confirmBox(
        '删除住宅代理',
        note('请在 Sub2API 核对后再删除。原端口将永久保留，不会分配给新线路。', 'warn') +
          field('输入端口 ' + a.port + ' 确认', inp('deletePort', '', '监听端口', 5)),
        '删除代理',
        () => submit('remove', { id: key, port: Number(getValue('#deletePort')) }),
      )
    case 'test':
      return checkRows([a.id])
    case 'testAll':
      return checkRows(data.map((a) => a.id))
    case 'batchTest':
      return checkRows([...selected])

    case 'subAdd':
      airForm()
      break
    case 'subEdit':
      airForm(s)
      break
    case 'subReveal': {
      const input = b.querySelector('.sURL')
      input.type = input.type === 'password' ? 'text' : 'password'
      el.textContent = input.type === 'password' ? '显示' : '隐藏'
      break
    }
    case 'draftSwitch':
      el.setAttribute('aria-checked', String(el.getAttribute('aria-checked') !== 'true'))
      break
    case 'subPlus':
      if ($$('.airFields').length >= 20) return fail('每次最多添加 20 个订阅。')
      $('.airBunch').insertAdjacentHTML('beforeend', airField())
      renumber()
      $$('.sName').at(-1).focus()
      $('.dialogbody').scrollTop = $('.dialogbody').scrollHeight
      break
    case 'subMinus':
      if ($$('.airFields').length > 1) {
        b.remove()
        renumber()
      }
      break
    case 'subSave':
      return editSub(s)
    case 'subSwitch':
      return confirmSub(s, !s.active, () => submit('switch', { id: key, on: !s.active }))
    case 'subRefs':
      showAirRefs(s)
      break
    case 'subList':
      airportFilter = key
      render()
      $('#airNodes').scrollIntoView({ block: 'nearest' })
      break
    case 'subSync':
    case 'subSyncAll':
      return operation(() => refreshSubs(s))
    case 'subDelete':
      if (boundLines(key).length) return showAirRefs(s, true)
      return confirmBox(
        '删除订阅',
        note('确认移除「' + esc(s.name) + '」及其节点？', 'warn'),
        '确认删除',
        () => submit('deleteSub', { id: key }),
      )
    case 'showNode': {
      const lines = data.filter((a) => a.front === key)
      windowBox(
        key ? esc(fronts[key].name) : '不使用机场的线路',
        lines
          .map((a) => row('plug', a.name, '端口 ' + a.port, btn('编辑代理', 'edit', '', 'small', a.id)))
          .join('') || note('暂无关联线路。'),
        btn('关闭', 'close'),
      )
      break
    }
    case 'nodeTest': {
      if (state.changed) return notify('请先应用草稿。')
      return operation(() => submit('testNode', { id: key }))
    }
  }
}

dlg.addEventListener('cancel', (e) => {
  if (busy) e.preventDefault()
})
dlg.addEventListener('close', () => {
  if (!dlg.open) {
    dlg.replaceChildren()
    confirmAction = null
  }
})
document.documentElement.dataset.theme = localStorage.getItem('tree3-theme') === 'light' ? 'light' : 'dark'
let polling = false
async function poll() {
  if (!session || !state || busy || document.hidden || polling || dlg.open || !$('#menu').hidden) return
  polling = true
  try {
    const rev = state.revision
    const next = await api('live')
    if (!state || busy || dlg.open || rev !== state.revision || !$('#menu').hidden) return
    if (next.revision !== rev) {
      $('#syncTime').textContent = '配置已变更，请刷新'
      return
    }
    const wasOnline = live.online
    syncView({ ...state, live: next.live })
    if ((['overview', 'monitor'].includes(current) && !$('select:focus')) || wasOnline !== live.online)
      render()
    else {
      if ($('#syncTime')) $('#syncTime').textContent = shortTime(live.at)
      if (current === 'lines' && !$('.health :focus')) {
        $('.health').outerHTML = health()
        chartEvents()
      }
    }
  } catch {
    if ($('#syncTime')) $('#syncTime').textContent = '连接中断'
  } finally {
    polling = false
  }
}
setInterval(poll, 5000)
if (session)
  reload().catch((e) => {
    loginScreen()
    $('#loginError').textContent = e.message
  })
else loginScreen()
