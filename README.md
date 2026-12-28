# Tree3-gateway

Tree3 中转站有两个管理入口。Sub2API 负责账号，Tree3 Network 负责住宅代理、可选的机场节点和固定监听端口。仓库不包含真实账号、订阅、服务器凭据或运行数据。

| 管理入口 | 服务 | 用途 |
| --- | --- | --- |
| `127.0.0.1:18081` | 原版 Sub2API | 账号、权限和上游代理绑定 |
| `127.0.0.1:18080` | Tree3 Network 1.0.0 | 住宅线路、多机场订阅、监听检查、流量、事件和配置快照 |

网络面板的[源码和操作说明](network/README.md)独立于 Sub2API。它使用 [MetaCubeXD v1.281.1 控制服务](https://github.com/MetaCubeX/metacubexd/releases/tag/v1.281.1)和 [Mihomo v1.19.36](https://github.com/MetaCubeX/mihomo/releases/tag/v1.19.36)，构建时校验基础镜像和内核摘要。新线路可以直接连接住宅代理，无需添加机场。需要中转时，从已启用的机场订阅中手动选择节点。

**已有旧版部署**请先读[仅升级网络面板](network/README.md#仅升级网络面板)。全新安装器不会覆盖旧环境。旧包保留在 `packages/`，现有 Sub2API、PostgreSQL 和 Redis 服务定义保持原样。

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

## 在新服务器上一键安装

适用环境：**Ubuntu 22.04 LTS 或更新版本（x86_64 / amd64）**，拥有 root 或 sudo 权限。服务器须能访问 GitHub、npm 和 Docker 镜像仓库；未装 Docker 时还须能访问 Docker 官方 APT 源。

在新服务器的 Bash 终端粘贴：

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
  git clone --depth 1 --branch main https://github.com/jasonmin1365/Tree3-gateway.git "$dir/tree3-gateway"
  "${admin[@]}" bash "$dir/tree3-gateway/install/install.sh"
)
```

按提示输入 Sub2API 管理员邮箱。安装器校验并构建 `network/` 源码，部署 Tree3 Network 和原有服务（Sub2API 0.2.21、PostgreSQL、Redis）。Sub2API 管理员密码 `ADMIN_PASSWORD` 和网络面板登录密钥 `CONTROL_TOKEN` 在新机生成，保存在仅 root 可读的 `/opt/tree3-gateway/.env`。已有安装目录或端口冲突时停止，不覆盖旧数据。

管理端口默认只绑定服务器的回环地址。在**你的电脑**运行下面的命令，将 `user@SERVER` 换成新服务器的 SSH 用户和地址：

```bash
ssh -N -L 18081:127.0.0.1:18081 -L 18080:127.0.0.1:18080 user@SERVER
```

- Sub2API：`http://127.0.0.1:18081`；登录后添加上游账号。
- 在 `http://127.0.0.1:18080` 用 `CONTROL_TOKEN` 登录。添加住宅代理，检查并应用草稿。在“监听端口”复制内网地址（例如 `http://mihomo:11001`），再到 Sub2API 按账号绑定。不要把 `CLASH_SECRET` 填入网页。
- Codex 可在项目中调用 [`$tree3-gateway-install`](.agents/skills/tree3-gateway-install/SKILL.md) 按同一流程部署。安装器不迁移旧账号、数据库或订阅。

### 给 Codex 的安装提示词

把 `<新服务器 IP>` 换成实际地址，再将下面这段发给 Codex：

> 查看 https://github.com/jasonmin1365/Tree3-gateway 的 README，按「在新服务器上一键安装」的步骤，在我已打开的 SSH 终端里安装。目标服务器是 `<新服务器 IP>`，系统是 Ubuntu 22.04 LTS 或更新版本（x86_64）。我批准在这台新服务器上执行仓库的安装命令，不要操作旧服务器，也不要迁移旧数据。如果目标不符或安装报错，就停下来告诉我。

如果还没打开 SSH，把「在我已打开的 SSH 终端里安装」改成「只发安装命令给我，我手动粘贴执行」。不要在聊天里发送 SSH 密码。

## 使用归档

- `packages/sub2api-v0.2.21.tar.gz` 是 GitHub 标签 `v0.2.21` 的源码归档，包含 `deploy/` 中的官方 Compose 和配置示例。使用官方 Compose 示例时，把 Sub2API 的镜像固定为 `ghcr.io/wei-shaw/sub2api:0.2.21`，避免随 `latest` 漂移。
- `packages/metacubexd-custom-1.273.1-source.tar.gz` 是历史定制面板源码，包含 SOCKS5 链接自动拆分、可选链式代理和可编辑的多监听入口；支持表单编辑现有住宅代理配置，并可显示或隐藏机场订阅链接。
- `packages/metacubexd-custom-1.273.1-docker-build.tar.gz` 是历史定制面板的 Docker 构建上下文，包含已构建的前端与 Dockerfile，不是 Docker 镜像导出。可以用 `docker build -t tree3-metacubexd-custom:1.273.1 - < packages/metacubexd-custom-1.273.1-docker-build.tar.gz` 构建；需要先具备 Docker 和对应基础镜像的访问权限。
- `SHA256SUMS` 覆盖历史归档和正式网络镜像的构建输入。将实际凭据和运行配置保存在部署机器，不要提交到此仓库。
