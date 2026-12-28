import { Kernel } from './kernel.mjs'
import { loadState, Panel } from './panel.mjs'
import { buildServer } from './http.mjs'
import { PanelError, check } from './validate.mjs'

process.umask(0o077)

async function main() {
  const { CONTROL_TOKEN, CLASH_SECRET, DATA_DIR = '/data' } = process.env
  check(
    CONTROL_TOKEN?.length >= 16 &&
      /^[a-zA-Z0-9_-]{16,256}$/.test(CLASH_SECRET ?? '') &&
      CONTROL_TOKEN !== CLASH_SECRET,
    '请配置不同的 CONTROL_TOKEN 和 CLASH_SECRET，长度至少 16 字符。',
  )
  const state = await loadState(DATA_DIR)
  // An unexpected supervisor exit stops the container. Its restart policy launches
  // a fresh agent from the last committed state, never the unfinished candidate.
  const kernel = new Kernel(() => process.exit(1))
  const panel = new Panel(state, kernel)
  await panel.boot()
  const server = buildServer(panel, CONTROL_TOKEN)
  server.listen(8080, '0.0.0.0', () => console.log('Tree3 Network listening on port 8080'))
  const loop = setInterval(() => panel.tick().catch(() => console.error('网络运行检查失败。')), 5000)
  const save = setInterval(() => panel.traffic().catch(() => console.error('流量记录写入失败。')), 60000)
  let closing = false
  async function shutdown() {
    if (closing) return
    closing = true
    clearInterval(loop)
    clearInterval(save)
    server.close()
    await panel.traffic().catch(() => {})
    await kernel.stop()
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}
main().catch((e) => {
  console.error(e instanceof PanelError ? e.message : '网络面板启动失败，请检查数据和进程权限。')
  process.exit(1)
})
