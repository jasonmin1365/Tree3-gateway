import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { change, configOf, fromLegacy, publicModel, same, usable, findNode, autoNodes } from './model.mjs'
import { check, PanelError } from './validate.mjs'
import { inspect, clash } from './kernel.mjs'
import { testLines, Monitor } from './monitor.mjs'

export async function atomic(file, data) {
  const tmp = file + '.' + randomUUID()
  const handle = await open(tmp, 'wx', 0o600)
  try {
    await handle.writeFile(JSON.stringify(data))
    await handle.sync()
    await handle.close()
    await rename(tmp, file)
  } finally {
    await handle.close()
    await rm(tmp, { force: true })
  }
}

const optional = (path) =>
  readFile(path, 'utf8').catch((e) => {
    if (e.code !== 'ENOENT') throw e
    return null
  })
function log(db, name, msg, status = 'ok') {
  db.events.unshift({ time: Date.now(), name, msg, status })
  db.events.length = Math.min(db.events.length, 250)
}
function snapshot(db, name, model) {
  db.snapshots.unshift({ id: ++db.seq, name, time: Date.now(), model: structuredClone(model) })
  db.snapshots.length = Math.min(10, db.snapshots.length)
}

export async function loadState(root) {
  const path = join(root, 'tree3')
  await mkdir(path, { mode: 0o700, recursive: true })
  const raw = await optional(join(path, 'network.json'))
  const db = raw === null ? fromLegacy(await optional(join(root, 'active.yaml'))) : JSON.parse(raw)
  check(db.version === 1 && db.applied && db.good && db.draft, '无法读取网络数据，已保留原文件。')
  if (raw === null) {
    log(db, '初始化', db.applied.lines.length ? '已保留旧监听和共享出口' : '已创建空网络配置')
    await atomic(join(path, 'network.json'), db)
  }
  const stats = JSON.parse((await optional(join(path, 'traffic.json'))) ?? '{"history":[]}')
  return { db, path, stats }
}

export class Panel {
  constructor({ db, path, stats }, kernel) {
    this.db = db
    this.path = path
    this.kernel = kernel
    this.monitor = new Monitor(stats)
    this.busy = false
    this.failures = 0
  }

  view() {
    const db = this.db
    const draft = publicModel(db.draft)
    const pending = !same(db.draft, db.applied)
    const active = configOf(db.applied)
    const proposed = configOf(db.draft)
    const changed = !same(active, proposed)
    return {
      ...draft,
      revision: db.revision,
      pending,
      changed,
      appliedAt: db.appliedAt,
      busy: this.busy,
      degraded: db.degraded,
      canRecover: !same(db.good, db.applied),
      reserved: Object.keys(db.reservations).map(Number),
      applied: db.applied.lines
        .filter((a) => usable(db.applied, a))
        .map((a) => ({ id: a.id, port: a.port })),
      affected: {
        before: active.listeners.length,
        after: proposed.listeners.length,
        removed: active.listeners
          .filter((a) => !proposed.listeners.some((b) => b.port === a.port))
          .map((a) => a.port),
      },
      events: db.events,
      snapshots: db.snapshots.map(({ id, name, time, model }) => ({
        id,
        name,
        time,
        lines: model.lines.length,
        subs: model.airports.length,
      })),
      live: this.monitor.view(),
    }
  }

  async commit(db) {
    db.revision++
    await atomic(join(this.path, 'network.json'), db)
    this.db = db
  }

  async boot() {
    try {
      const state = await this.kernel.start(this.db.applied)
      this.checkState(state)
      if (!same(state.failed, this.db.degraded)) {
        const db = structuredClone(this.db)
        db.degraded = state.failed
        await this.commit(db)
      }
    } catch {
      await this.rollback('内核启动失败')
    }
    await this.tick()
  }

  checkState(state) {
    check(!state.ports.length || state.failed.length < state.ports.length, '所有监听端口启动失败。', 503)
  }

  async rollback(reason) {
    // Recreate the agent from durable data without calling its (possibly dead) API.
    const db = structuredClone(this.db)
    db.applied = structuredClone(db.good)
    this.monitor.tests = {}
    this.monitor.nodes = {}
    try {
      const state = await this.kernel.replace(db.good)
      this.checkState(state)
      db.degraded = state.failed
    } catch {
      this.monitor.current = { online: false, connections: [] }
      throw new PanelError('恢复内核失败。请检查端口或数据卷，原快照仍保留。', 503)
    }
    db.appliedAt = Date.now()
    log(db, '自动恢复', reason + '，已重新加载最近通过监听校验的配置。', 'err')
    await this.commit(db)
    this.failures = 0
  }

  async tick() {
    if (this.busy || this.sampling) return
    this.sampling = true
    const model = this.db.applied
    try {
      const state = await inspect(model)
      if (this.busy || model !== this.db.applied) return
      this.checkState(state)
      this.failures = 0
      await this.monitor.read(model, state)
      if (!this.busy && model === this.db.applied && !same(this.db.degraded, state.failed)) {
        this.busy = true
        try {
          const db = structuredClone(this.db)
          db.degraded = state.failed
          log(
            db,
            '监听检查',
            state.failed.length ? '未启动端口 ' + state.failed.join('、') : '监听端口已恢复',
            state.failed.length ? 'err' : 'ok',
          )
          await this.commit(db)
        } finally {
          this.busy = false
        }
      }
    } catch {
      if (this.busy || model !== this.db.applied) return
      this.monitor.current = { online: false, connections: [] }
      if (++this.failures >= 4) {
        this.busy = true
        this.failures = 0
        try {
          await this.rollback('连续四次未确认内核或有效监听')
        } finally {
          this.busy = false
        }
      }
    } finally {
      this.sampling = false
    }
  }

  async traffic() {
    await atomic(join(this.path, 'traffic.json'), this.monitor.stats)
  }

  async apply(db, input) {
    check(input.confirm === true, '请先确认应用范围。')
    const model = db.draft
    const changed = !same(configOf(model), configOf(db.applied))
    check(!same(model, db.applied) || db.degraded.length, '没有待应用的修改。')
    const restart = changed || db.degraded.length > 0
    let state
    if (restart) {
      const id = await this.kernel.prepare(model)
      try {
        const live = await clash('/connections')
        check(
          !live.connections?.length || input.disconnect === true,
          '仍有活动连接，请刷新后确认中断或等待空闲。',
          409,
        )
      } catch (e) {
        await this.kernel.discard(id)
        throw e
      }
      try {
        state = await this.kernel.activate(id, model)
        this.checkState(state)
      } catch {
        await this.rollback('候选配置未通过运行检查')
        throw new PanelError('启用失败，已恢复最近通过监听校验的配置。草稿仍保留。', 502)
      }
    } else state = await inspect(model)
    const previous = db.applied
    snapshot(db, '应用前的配置', previous)
    db.applied = structuredClone(model)
    db.appliedAt = Date.now()
    db.degraded = state.failed
    if (!state.failed.length) db.good = structuredClone(model)
    const msg = state.failed.length
      ? '部分端口未启动，已保留上次正常配置。请检查 ' + state.failed.join('、')
      : restart
        ? '配置已应用，监听校验通过'
        : '已保存，无需重启内核'
    log(db, '应用更改', msg, state.failed.length ? 'err' : 'ok')
    try {
      await this.commit(db)
    } catch (e) {
      if (restart) await this.rollback('新配置未能写入磁盘')
      throw e
    }
    if (restart) {
      this.monitor.tests = {}
      this.monitor.nodes = {}
    }
    this.failures = 0
    return msg
  }

  async action(input) {
    check(!this.busy, '正在处理上一项操作，请稍后再试。', 409)
    check(input?.revision === this.db.revision, '配置已在其他窗口更新，请刷新后再试。', 409)
    this.busy = true
    try {
      const db = structuredClone(this.db)
      if (input.kind === 'apply') return await this.apply(db, input)
      if (input.kind === 'test') {
        check(
          Array.isArray(input.ids) && input.ids.length && input.ids.length <= 24,
          '一次检测 1 至 24 条线路。',
        )
        check(same(configOf(db.applied), configOf(db.draft)), '请先应用或撤销线路变更。')
        const { pid } = await inspect(db.applied)
        const rows = await testLines(db.applied, input.ids, pid)
        check(Object.keys(rows).length, '所选线路均未启用。')
        Object.assign(this.monitor.tests, rows)
        const fail = Object.values(rows).filter((v) => v.ms < 0).length
        const msg = `已检测 ${Object.keys(rows).length} 条线路，${fail} 条异常`
        log(db, '出口检测', msg, fail ? 'err' : 'ok')
        // Test results and IP addresses stay in memory. History does not change the edit revision.
        await atomic(join(this.path, 'network.json'), db)
        this.db = db
        return msg
      }
      if (input.kind === 'testNode') {
        const { node, sub } = findNode(db.applied, input.id)
        const loadedInAuto =
          Boolean(node) &&
          db.applied.lines.some((a) => a.proto === 'AIRPORT_AUTO' && usable(db.applied, a)) &&
          autoNodes(db.applied).some((x) => x.node.id === node.id)
        check(
          sub?.active &&
            node &&
            !node.missing &&
            (db.applied.lines.some((a) => a.front === node.id && usable(db.applied, a)) || loadedInAuto),
          '请先将此节点绑定到已应用的线路。',
        )
        const url = encodeURIComponent('https://www.gstatic.com/generate_204')
        let delay
        try {
          delay = (await clash(`/proxies/airport-${node.id}/delay?timeout=7000&url=${url}`, 8500)).delay
        } catch {}
        this.monitor.nodes[node.id] = delay || -1
        return delay ? `节点延迟 ${delay} ms` : '未能通过该节点连通检测地址'
      }
      let msg
      if (input.kind === 'backup') {
        snapshot(db, '手动备份', db.applied)
        msg = '已备份当前生效配置'
      } else {
        msg = await change(db, input)
        check(
          db.draft.lines.length <= 1000 &&
            db.draft.airports.length <= 100 &&
            db.draft.airports.reduce((sum, s) => sum + s.nodes.length, 0) <= 5000,
          '超过单机限制，最多 1000 条线路、100 个订阅和 5000 个节点。',
        )
        check(Buffer.byteLength(JSON.stringify(db.draft)) <= 8 * 1024 * 1024, '网络配置超过 8 MiB。')
      }
      log(db, input.kind === 'backup' ? '备份' : '草稿', msg)
      await this.commit(db)
      return msg
    } finally {
      this.busy = false
    }
  }
}
