# Tree3-gateway 智能体部署指引

仅在用户明确要求安装到指定新机时执行。代码审阅、查看仓库和讨论方案均不触发部署。用户已指定目标并授权新装时，直接完成以下流程。不要让用户逐条执行命令。

## 收集信息和确认目标

先从用户消息和已授权的连接中获取信息，缺项一次问齐。若只收到仓库链接和部署请求，可按下面的方式补齐信息。

> 请提供新机的 SSH 别名或用户名和服务器地址，以及 Sub2API 管理员邮箱。若用非默认端口且 SSH 配置未指定，请一并提供。若当前终端就是目标新机，请直接说明。请确认允许我在这台新机上安装依赖并部署四个服务。

| Bash 环境变量 | 取值 |
| --- | --- |
| `TREE3_TARGET` | 已授权的 SSH 别名或 `用户@地址`。只有用户指定当前终端所在机器时，才用 `@current`。不要把智能体所在的开发机当成默认目标。 |
| `TREE3_ADMIN_EMAIL` | 用户提供的管理员邮箱。密码由目标机生成。 |
| `TREE3_SSH_PORT` | 可选。省略时使用 SSH 配置或默认端口。 |

使用已授权的 SSH 密钥、代理或远程终端。不要索取私钥、SSH 密码、模型账号、代理密码或订阅链接。先用只读命令核对 SSH 目标、主机名和用户。首次连接遇到未知或变化的主机密钥时，先通过可信渠道核实。没有远程执行通道时说明缺少的访问条件，不在其他机器试装。

## 执行安装和验收

用执行工具的环境变量参数传入上表中的值，不把用户输入拼成命令。预留镜像下载和构建时间，保持连接直至命令退出。安装器只读取一次管理员邮箱，流程会自动传入。

**本地有已核对的仓库时**，在仓库根目录运行下方两行。它从本文件提取完整 Bash 流程，并用当前提交核对新机拉取的版本。无需再执行第二段。

```sh
flow=$(awk '/^`+bash$/{copy=1;next} copy && /^`+$/{exit} copy' AGENTS.md)
test -n "$flow" && rev=$(git rev-parse --verify HEAD) && TREE3_REVIEWED_SHA="$rev" bash -c "$flow"
```

**仅通过链接读取仓库时**，直接执行下面的完整 Bash 流程。若已取得所读版本的完整提交号，可将其作为 `TREE3_REVIEWED_SHA` 传入。提交号由智能体获取，无需用户提供。若仓库主分支已变化，先核对更新后再继续。

```bash
(
  set -Eeuo pipefail
  target=${TREE3_TARGET:?缺少目标新机}
  email=${TREE3_ADMIN_EMAIL:?缺少管理员邮箱}
  port=${TREE3_SSH_PORT:-}
  [[ $email =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] ||
    { echo '请核对管理员邮箱。' >&2; exit 2; }
  root_shell='if [ "$(id -u)" = 0 ]; then exec bash -se; else exec sudo -n bash -se; fi'
  if [[ $target == @current ]]; then
    run=(sh -c "$root_shell")
  else
    [[ $target != -* && $target != *[[:space:]]* && $target != *'<'* && $target != *'>'* ]] ||
      { echo '请核对 SSH 目标。' >&2; exit 2; }
    run=(ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15 -o ServerAliveInterval=30)
    if [[ -n $port ]]; then
      [[ $port =~ ^[0-9]{1,5}$ ]] && (( 10#$port >= 1 && 10#$port <= 65535 )) ||
        { echo '请核对 SSH 端口。' >&2; exit 2; }
      run+=(-p "$port")
    fi
    run+=(-- "$target" "$root_shell")
  fi

  {
    printf 'admin_email=%q\nreviewed_sha=%q\n' "$email" "${TREE3_REVIEWED_SHA:-}"
    cat <<'TREE3_REMOTE'
set -Eeuo pipefail
umask 077
fail() { printf '%s\n' "$*" >&2; exit 1; }
deploy_tree3_gateway() {
  [[ $EUID == 0 ]] || fail '需要 root 或非交互 sudo。'
  . /etc/os-release
  [[ $ID == ubuntu && $(dpkg --print-architecture) == amd64 ]] &&
    dpkg --compare-versions "$VERSION_ID" ge 22.04 || fail '目标须为 Ubuntu 22.04 或更高版本的 amd64 新机。'
  printf '目标 %s，系统 %s\n' "$(hostname)" "$PRETTY_NAME"
  export DOCKER_HOST=unix:///var/run/docker.sock DEBIAN_FRONTEND=noninteractive GIT_TERMINAL_PROMPT=0
  unset DOCKER_CONTEXT DOCKER_TLS_VERIFY DOCKER_CERT_PATH
  home=/opt/tree3-gateway
  project=com.docker.compose.project=tree3-gateway
  if [[ -e $home || -L $home ]]; then
    echo '检测到安装目录，跳过安装，仅进行只读验收。'
  else
    if command -v docker >/dev/null; then
      docker info >/dev/null
      docker compose up --help | grep -E -- '(^|[[:space:]])--wait([[:space:]]|$)' >/dev/null || fail '现有 Docker Compose 不支持 --wait。'
      containers=$(docker ps -aq --filter "label=$project")
      volumes=$(docker volume ls -q --filter "label=$project")
      names=$(docker volume ls --format '{{.Name}}')
      [[ -z $containers && -z $volumes ]] || fail '发现同名项目或数据卷，未覆盖。'
      if grep -Eq '^tree3-gateway_(app|postgres|redis|mihomo)_data$' <<< "$names"; then
        fail '发现与安装目标重名的数据卷，未覆盖。'
      fi
    fi
    deps=()
    for item in git:git curl:curl openssl:openssl ss:iproute2 diff:diffutils; do
      command -v "${item%:*}" >/dev/null || deps+=("${item#*:}")
    done
    if (( ${#deps[@]} )) || [[ ! -s /etc/ssl/certs/ca-certificates.crt ]]; then
      apt-get update
      apt-get install -y ca-certificates "${deps[@]}"
    fi
    listeners=$(ss -H -ltn '( sport = :18080 or sport = :18081 )')
    [[ -z $listeners ]] || fail '18080 或 18081 已有监听，未停止其他服务。'
    work=$(mktemp -d /tmp/tree3-install.XXXXXXXX)
    trap 'rm -rf -- "$work"' EXIT
    git clone --depth 1 --branch main --filter=blob:none --sparse \
      https://github.com/jasonmin1365/Tree3-gateway.git "$work/repo"
    git -C "$work/repo" sparse-checkout set install network
    selected_sha=$(git -C "$work/repo" rev-parse HEAD)
    [[ -z $reviewed_sha || $selected_sha == "$reviewed_sha" ]] || fail 'main 已更新，请核对变更后重新部署。'
    printf '部署提交 %s\n' "$selected_sha"
    printf '%s\n' "$admin_email" | bash "$work/repo/install/install.sh"
  fi

  [[ -d $home && ! -L $home && -f $home/compose.yaml && -f $home/.env && ! -L $home/.env ]] ||
    fail '安装目录不完整或为符号链接，未重装。'
  [[ $(stat -c '%u:%a' "$home") == 0:700 && $(stat -c '%u:%a' "$home/.env") == 0:600 ]] ||
    fail '请检查安装目录或凭据文件的所有者和权限。'
  for service in postgres redis sub2api mihomo; do
    cid=$(docker ps -aq --filter "label=$project" --filter "label=com.docker.compose.service=$service")
    [[ -n $cid && $cid != *$'\n'* ]] || fail "$service 缺失或存在多个实例。"
    status=$(docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$cid")
    printf '%s %s\n' "$service" "$status"
    [[ $status == 'running healthy' ]] || fail "$service 未通过健康检查。"
    expected=''
    case "$service" in
      sub2api) expected='8080/tcp -> 127.0.0.1:18081' ;;
      mihomo)  expected='8080/tcp -> 127.0.0.1:18080' ;;
    esac
    mapping=$(docker port "$cid")
    [[ $mapping == "$expected" ]] || fail "$service 端口映射与仓库默认配置不符。"
  done
  for p in 18080 18081; do
    code=$(curl --noproxy '*' -sS -o /dev/null -w '%{http_code}' --max-time 10 "http://127.0.0.1:$p/health")
    printf '127.0.0.1:%s/health HTTP %s\n' "$p" "$code"
    [[ $code == 200 ]] || fail "$p 健康接口异常。"
  done
  echo '验收通过。管理凭据保存在目标机 /opt/tree3-gateway/.env。'
}
deploy_tree3_gateway </dev/null
TREE3_REMOTE
  } | "${run[@]}"
)
```

## 结果交接

- **验收通过**后，说明目标、新装或已有实例、实际部署提交（仅新装）、四个服务状态、两次健康检查结果和端口绑定。根据用户的 SSH 别名和端口生成[访问命令](README.md#访问两个面板)。只告知凭据位置及由用户在可信终端查看的方法，不发送密钥、密码或 `.env` 内容。
- **验收失败**时，报告失败步骤、已完成的修改与脱敏错误。SSH 断开后先检查已有进程和安装目录。仅在确认没有运行中的安装、没有残留资源且属于临时网络故障时重试。不得删除数据卷、重置凭据、替换现有 Docker、放开公网管理口或把新装改为升级。
- 默认到服务健康并可经 SSH 隧道访问为止。账号登录、订阅导入、域名、反向代理和数据迁移按用户另行指定的范围处理。
