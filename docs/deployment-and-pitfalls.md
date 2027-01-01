# 部署改动与踩坑记录

本文汇总本次实际部署、升级、网络调优与接口验证过程中落地的代码改动及踩过的坑。所有主机名、IP、域名、隧道 ID 和邮箱均已脱敏为占位符。

## 1. 本次改造内容

### 1.1 内网管理面板 + 外网纯 API 隔离架构

参考模板见 [`deploy/compose.lan-api.example.yaml`](../deploy/compose.lan-api.example.yaml) 与 [`deploy/nginx.lan-api.example.conf`](../deploy/nginx.lan-api.example.conf)：

- **内网管理入口**（经前置 Nginx 仅暴露到公司内网 `<LAN_IP>`）：
  - `http://<LAN_IP>:18080` → Tree3 Network 面板
  - `http://<LAN_IP>:18081` → Sub2API 后台与管理面板
- **外网纯 API 入口**（`127.0.0.1:18082` → 独立 Cloudflare Tunnel → `https://<API_DOMAIN>`）：
  - 仅放行 `/v1/`、`/v1beta/`、`/backend-api/codex/`、`/antigravity/`
  - `/`、`/api/v1/*` 等管理界面与后台接口一律返回 `404`
  - `18082` 不映射至宿主机局域网

### 1.2 Tree3 Network 功能增强（已合入 `network/`）

1. **新增两种免住宅代理的出口模式**（[`network/lib/model.mjs`](../network/lib/model.mjs)、[`network/public/app.js`](../network/public/app.js)）：
   - `AIRPORT`（仅机场直出）：直接绑定单一已启用的机场节点，不配置住宅地址，不启用 `dialer-proxy`，避免同一节点被多条直出线路重复绑定。
   - `AIRPORT_AUTO`（仅机场自动切换）：按名称自动筛选已启用订阅中的新加坡/日本节点，生成 `url-test` 代理组（`interval: 180`、`timeout: 5000`、`tolerance: 150`、`lazy: false`，测速地址 `https://www.gstatic.com/generate_204`）。
2. **节点测速兼容自动组**（[`network/lib/panel.mjs`](../network/lib/panel.mjs)）：
   - `testNode` 在原有「显式绑定到线路」之外，允许检测已被 `AIRPORT_AUTO` 自动组加载的新加坡/日本节点，并补充了节点不存在时的空值防护。
3. **登录体验与向后兼容**（[`network/public/app.js`](../network/public/app.js)）：
   - 会话从 `sessionStorage` 改为 `localStorage`（最长 8 小时），刷新或新开标签页无需重复登录。
   - 登录框新增可选「管理员邮箱」字段：留空时按原版直接提交 `CONTROL_TOKEN`；填写邮箱时拼装为 `邮箱:密码` 提交，方便与 Sub2API 共用同一套 `<ADMIN_EMAIL>:<password>` 凭据并兼容浏览器密码管理器。

### 1.3 Sub2API `0.2.21` → `0.2.34` 升级

- 已更新 [`install/compose.yaml`](../install/compose.yaml) 与 [`deploy/compose.lan-api.example.yaml`](../deploy/compose.lan-api.example.yaml) 的镜像版本为 `ghcr.io/wei-shaw/sub2api:0.2.34`（历史源码归档表仍保留 `0.2.21`）。
- 升级步骤建议：先导出 PostgreSQL SQL 备份并复制 `compose.yaml`、保留旧版镜像，再执行 `docker compose up --no-deps -d --wait sub2api`，最后重载前置 Nginx。

### 1.4 端到端接口实测结论

在固定单节点出口并完成账号授权后，经 `https://<API_DOMAIN>` 验证通过以下能力：

- `/v1/models` 列表读取
- `/v1/responses`（SSE 流式、多档思考强度）与 `/v1/chat/completions`（流式 / 非流式、多轮对话）
- 两个接口的工具调用（function/tool calling）
- Base64 图片输入（`input_image` 与 `image_url` 均正常识别；前置 Nginx `18081` 与 `18082` 的 `client_max_body_size` 已设为 `50m`，避免常规截图 Base64 上传触发 `413`）
- `/` 与 `/api/v1/*` 外网访问返回 `404`

## 2. 部署与运维踩坑清单

| # | 现象 | 根因 | 解决方案 |
| --- | --- | --- | --- |
| 1 | 经内网 `<LAN_IP>:18080` 访问 Tree3 Network 返回 `403` | 后端 [`network/lib/http.mjs`](../network/lib/http.mjs) 硬校验 `Host`/`Origin` 必须是回环地址 | 前置 Nginx 用白名单校验内网 `Host`/`Origin` 后，统一重写为 `127.0.0.1:18080` 再反代到 `mihomo:8080` |
| 2 | 在已有业务的 Windows + WSL2 宿主机部署担心端口/防火墙冲突 | 直接发布 `0.0.0.0` 或改动原有防火墙可能影响现有服务 | Docker 仅绑定 `127.0.0.1:18080/18081/18082`；Windows 侧用 `netsh interface portproxy` 仅转发 `18080`/`18081` 到 `<LAN_IP>`，绝不转发 `18082`；不碰既有业务端口、隧道和防火墙 |
| 3 | 多条 Cloudflare Tunnel 共存时 `cloudflared tunnel route dns` 绑定到旧隧道 | 本机 `~/.cloudflared/config.yml` 默认指向既有隧道 ID | 执行 `cloudflared --config /dev/null tunnel route dns --overwrite-dns <NEW_TUNNEL_ID> <API_DOMAIN>`，并用 Cloudflare API 分别核对新旧 CNAME；新隧道凭据放独立目录并收紧 ACL（仅 `SYSTEM` + `Administrators`），独立计划任务运行 |
| 4 | Sub2API 升级重建容器后，前置 Nginx 出现 `502` | 容器重建后 Docker 内网 IP 变更，Nginx 仍缓存旧解析结果 | 升级后务必执行 `docker exec <nginx_container> nginx -s reload` |
| 5 | `AIRPORT_AUTO`（`url-test`）模式下 Codex Team 账号触发 `401 Token revoked` | 实测 30 分钟内出口 IP 切换 3 次且落入拥挤的低倍率节点，随后出现 `401` | 对候选节点跑多轮 `api.openai.com/v1/models` 连通与抖动基准测试，选出低抖动常规倍率（1x）节点后改用 `AIRPORT` 固定单节点锁死出口（实测 32 分钟 10/10 成功、0 次报错） |
| 6 | `git sparse-checkout set install network SHA256SUMS` 报错 | `SHA256SUMS` 是根目录文件而非目录 | 只需执行 `sparse-checkout set install network`（根目录文件在稀疏检出时默认保留） |
| 7 | 临时容器运行 `nginx -t` 报 upstream `mihomo` / `sub2api` 解析失败 | 临时容器未加入 Compose 内部网络 | 加 `--network <compose_network>` 后再执行 `nginx -t` |
| 8 | 在 `mihomo` 容器内执行 `mihomo -t` 报目录只读失败 | 容器配置了 `read_only: true`，无法写入 `/root/.config/mihomo` | 校验配置时加 `-d /tmp/test-mihomo-dir` |
| 9 | 经 Cloudflare Access SSH / Windows PowerShell / WSL2 远程执行命令截断或直连失败 | `NO_PROXY` 绕过代理导致直连 Cloudflare RST；`cmd.exe` 多行引号和管道易截断 | 按单次命令覆盖 `-o ProxyCommand` 并显式传代理，不改全局 `~/.ssh/config`；Windows 多行脚本走 `powershell -NoProfile -NonInteractive -EncodedCommand <UTF-16LE Base64>`；WSL2 走 `wsl.exe -d <Distro> -- bash -s` 标准输入 |
| 10 | 客户端直连 `<API_DOMAIN>` 被重置，或后台压测中途断连 | 受限网络直连 Cloudflare 会复位；临时 IDE/会话代理端口会随重启失效 | 调用和长期压测一律走稳定常驻的本地代理，不依赖临时代理端口 |

## 3. 热补丁与镜像重建说明

线上环境最初为避免中断已运行服务，曾通过只读 bind-mount 临时挂载 `model.mjs`、`panel.mjs` 与 `tree3-app.js`。上述改动现已正式合入本仓库 `network/` 并同步更新 `SHA256SUMS`：

- 后续按 `bash install/build-network.sh` 重建 `tree3-network:1.0.0` 后，即可移除 Compose 中的临时 bind-mount 覆盖，直接参考 [`deploy/compose.lan-api.example.yaml`](../deploy/compose.lan-api.example.yaml)。
- 请勿在仓库中提交 `.env`、`api_key.secret`、订阅链接、账号 JSON 或任何隧道凭据文件。
