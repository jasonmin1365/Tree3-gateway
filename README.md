# Tree3-gateway

Tree3 中转站有两个管理入口。Sub2API 负责账号，Tree3 Network 负责住宅代理、可选的机场节点和固定监听端口。仓库不包含真实账号、订阅、服务器凭据或运行数据。

## 交给智能体自动部署

把下面这段话发给能执行 SSH 或操作目标终端的智能体。填好尖括号里的两项，也可以先留空，让智能体一次问齐。

```text
请读取 https://github.com/jasonmin1365/Tree3-gateway 的 README.md 和 AGENTS.md，按仓库说明全自动部署。
目标新机是 <SSH 别名或用户名@服务器地址>，Sub2API 管理员邮箱是 <管理员邮箱>。
我授权你仅在这台新机安装必要依赖、Docker 和 Compose，部署并验收 Sub2API、Tree3 Network、PostgreSQL 和 Redis。
缺少必要信息时一次问齐。信息齐全后请直接执行到验收完成，不要只给我命令。
遇到已有安装只检查，不覆盖、不迁移。完成后给我两个面板的访问方式和凭据领取方法，不要在聊天中发送密码或密钥。
```

| 需要提供 | 怎么填 |
| --- | --- |
| 目标新机 | 优先使用已配置的 SSH 别名。也可以填 `ubuntu@服务器地址`，非默认端口另附端口号。若智能体已经在新机终端内，写“当前终端就是目标新机”。 |
| 管理员邮箱 | 用作 Sub2API 管理员的登录名。管理员密码和网络面板密钥由安装器在新机生成。 |

**无人值守的前提**是智能体有该新机的可信登录渠道，能直接以 root 运行或使用免交互 sudo。已配置的 SSH 密钥、端口和跳板机设置可直接复用。首次连接需核对主机指纹时，通过可信渠道完成核对。请勿把 SSH 密码或私钥贴进对话。

支持 Ubuntu 22.04 或更新版本的 amd64 新机。安装无需域名、住宅 IP、机场订阅或模型账号。默认只在服务器本机开放管理入口，部署完成后经 SSH 隧道访问。

- 智能体按[自动部署与验收指引](AGENTS.md)执行。可识别仓库技能的客户端也可使用 [`$tree3-gateway-install`](.agents/skills/tree3-gateway-install/SKILL.md)。
- 已有旧版部署请先读[仅升级网络面板](network/README.md#仅升级网络面板)。新机部署授权不含升级或迁移。

## 两个管理入口

| 管理入口 | 服务 | 用途 |
| --- | --- | --- |
| `127.0.0.1:18081` | 原版 Sub2API | 账号、权限和上游代理绑定 |
| `127.0.0.1:18080` | Tree3 Network 1.0.0 | 住宅线路、多机场订阅、监听检查、流量、事件和配置快照 |

网络面板的[源码和操作说明](network/README.md)独立于 Sub2API。它使用 [MetaCubeXD v1.281.1 控制服务](https://github.com/MetaCubeX/metacubexd/releases/tag/v1.281.1)和 [Mihomo v1.19.36](https://github.com/MetaCubeX/mihomo/releases/tag/v1.19.36)，构建时校验基础镜像和内核摘要。新线路可以直接连接住宅代理，无需添加机场。需要中转时，从已启用的机场订阅中手动选择节点。

## 访问两个面板

验收通过后，在**你的电脑**运行以下命令并保持连接。将 `user@SERVER` 换成 SSH 别名或目标登录地址。若需指定端口，在 `ssh` 后加上 `-p 端口号`。

```bash
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18081:127.0.0.1:18081 -L 127.0.0.1:18080:127.0.0.1:18080 user@SERVER
```

- 在 `http://127.0.0.1:18081` 用管理员邮箱和 `ADMIN_PASSWORD` 登录 Sub2API，按需添加上游账号。
- 在 `http://127.0.0.1:18080` 用 `CONTROL_TOKEN` 登录。添加住宅代理，检查并应用草稿。在“监听端口”复制内网地址（例如 `http://mihomo:11001`），再到 Sub2API 按账号绑定。不要把 `CLASH_SECRET` 填入网页。

首次登录时，由服务器所有者在自己的可信 SSH 终端查看所需的登录信息。以下命令仅供用户本人执行，不要将输出粘贴到聊天或工单中。

```bash
sudo grep -E '^(ADMIN_EMAIL|ADMIN_PASSWORD|CONTROL_TOKEN)=' /opt/tree3-gateway/.env
```

## 在新服务器上一键安装

如需自己安装，在 Ubuntu amd64 新机使用 root 或 sudo 执行以下命令。服务器需要能够访问 GitHub、npm、Docker 镜像仓库和所需的 APT 源。

```bash
(
  set -e
  admin=()
  if [ "$(id -u)" -ne 0 ]; then admin=(sudo); fi
  if ! command -v git >/dev/null; then
    "${admin[@]}" apt-get update
    "${admin[@]}" apt-get install -y git ca-certificates
  fi
  dir=$(mktemp -d)
  git clone --depth 1 --branch main --filter=blob:none --sparse https://github.com/jasonmin1365/Tree3-gateway.git "$dir/tree3-gateway"
  git -C "$dir/tree3-gateway" sparse-checkout set install network
  "${admin[@]}" bash "$dir/tree3-gateway/install/install.sh"
)
```

按提示输入 Sub2API 管理员邮箱。安装器校验并构建 `network/` 源码，部署 Tree3 Network 和原有服务（Sub2API 0.2.34、PostgreSQL、Redis）。Sub2API 管理员密码 `ADMIN_PASSWORD` 和网络面板登录密钥 `CONTROL_TOKEN` 在新机生成，保存在仅 root 可读的 `/opt/tree3-gateway/.env`。已有安装目录或端口冲突时停止，不覆盖旧数据。

## 内网面板与外网纯 API 隔离参考

如果需要「公司内网访问管理面板 + 外网域名仅放行 API（独立 Cloudflare Tunnel）」的部署方案，以及 Sub2API 升级、WSL2/Windows 共存与机场节点调优的踩坑记录，请参阅：

- [部署改动与踩坑记录](docs/deployment-and-pitfalls.md)
- 脱敏参考模板：[`deploy/compose.lan-api.example.yaml`](deploy/compose.lan-api.example.yaml) 与 [`deploy/nginx.lan-api.example.conf`](deploy/nginx.lan-api.example.conf)

## 历史源码归档

| 组件 | 随包版本 | 上游 |
| --- | --- | --- |
| Sub2API | 0.2.21 | [Wei-Shaw/sub2api](https://github.com/Wei-Shaw/sub2api/releases/tag/v0.2.21) |
| MetaCubeXD 定制面板 | 基于 1.273.1（上游提交 `8bbc8f5`） | [MetaCubeX/metacubexd](https://github.com/MetaCubeX/metacubexd/releases/tag/v1.273.1) |
| Mihomo | 1.19.27（原面板内置核心对应源码）、1.19.33（独立代理） | [MetaCubeX/mihomo](https://github.com/MetaCubeX/mihomo/releases) |
| Docker Engine / CLI | 29.9.3 | [Moby](https://github.com/moby/moby/releases/tag/docker-v29.9.3) / [Docker CLI](https://github.com/docker/cli/tree/v29.9.3) |
| Docker Compose | 5.7.1 | [docker/compose](https://github.com/docker/compose/releases/tag/v5.7.1) |
| PostgreSQL | 18.7 | [PostgreSQL](https://www.postgresql.org/ftp/source/v18.7/) |
| Redis | 8.10.3 | [redis/redis](https://github.com/redis/redis/releases/tag/8.10.3) |
| Docker 运行时依赖 | containerd 2.4.2、runc 1.5.2、Tini 0.19.0 | [containerd](https://github.com/containerd/containerd/tree/v2.4.2) / [runc](https://github.com/opencontainers/runc/tree/v1.5.2) / [Tini](https://github.com/krallin/tini/tree/v0.19.0) |

以上是归档版本，不代表旧服务器已升级。官方容器镜像与构建配方由上游维护：[PostgreSQL 镜像](https://github.com/docker-library/postgres)、[Redis 镜像](https://github.com/redis/docker-library-redis)。各源码包保留上游许可证。

## 使用归档

- `packages/sub2api-v0.2.21.tar.gz` 是 GitHub 标签 `v0.2.21` 的源码归档，包含 `deploy/` 中的官方 Compose 和配置示例。使用官方 Compose 示例时，把 Sub2API 的镜像固定为 `ghcr.io/wei-shaw/sub2api:0.2.21`，避免随 `latest` 漂移。
- `packages/metacubexd-custom-1.273.1-source.tar.gz` 是历史定制面板源码，包含 SOCKS5 链接自动拆分、可选链式代理和可编辑的多监听入口；支持表单编辑现有住宅代理配置，并可显示或隐藏机场订阅链接。
- `packages/metacubexd-custom-1.273.1-docker-build.tar.gz` 是历史定制面板的 Docker 构建上下文，包含已构建的前端与 Dockerfile，不是 Docker 镜像导出。可以用 `docker build -t tree3-metacubexd-custom:1.273.1 - < packages/metacubexd-custom-1.273.1-docker-build.tar.gz` 构建；需要先具备 Docker 和对应基础镜像的访问权限。
- `SHA256SUMS` 覆盖历史归档和正式网络镜像的构建输入。将实际凭据和运行配置保存在部署机器，不要提交到此仓库。
