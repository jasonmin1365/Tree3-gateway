#!/usr/bin/env bash
# For the unmodified 1.273.1 installer layout only. Never touches account services.
set -Eeuo pipefail
umask 077
die() { printf '%s\n' "$*" >&2; exit 1; }
[[ $EUID == 0 ]] || die '请使用 sudo bash。'
[[ ${1:-} == --apply && $# -le 2 && ( $# -eq 1 || $2 == --pin-current ) ]] ||
  die '请阅读 network/README.md，再使用 --apply。旧机场选择组还需 --pin-current。'

repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
target=/opt/tree3-gateway
export DOCKER_HOST=unix:///var/run/docker.sock
unset DOCKER_CONTEXT
cd "$target"
[[ -f .env && -f compose.yaml ]] || die '未找到标准安装。'
exec 9> .network-upgrade.lock
flock -n 9 || die '另一个升级正在进行。'
old=a0a38b8e45a05f4e51861a622a1fe8cea5ba67d5aa7d6457415fabd5efb471c0
[[ $(sha256sum compose.yaml | cut -d' ' -f1) == "$old" ]] || die '当前部署与原版 1.273.1 的安装配置不同，已停止。'
compose=(docker compose --project-name tree3-gateway --env-file "$target/.env" -f "$target/compose.yaml")
cid=$("${compose[@]}" ps -q mihomo)
[[ -n $cid ]] || die '未找到运行中的旧网络容器。'
volume=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$cid")
[[ $volume == tree3-gateway_mihomo_data ]] || die '网络数据卷不匹配，已停止。'
docker image inspect tree3-metacubexd-custom:1.273.1 >/dev/null
docker compose --project-name tree3-gateway --env-file "$target/.env" -f "$repo/install/compose.yaml" config --quiet
bash "$repo/install/build-network.sh"

backup=$(mktemp -d "$target/network-before-XXXXXXXX")
cp -p compose.yaml "$backup/compose.yaml"
docker run --rm --network none --read-only --cap-drop ALL \
  -v "$volume:/data:ro" --entrypoint tar tree3-network:1.0.0 -C /data -cf - . > "$backup/mihomo-data.tar"
tar -tf "$backup/mihomo-data.tar" >/dev/null
printf '旧配置与网络卷已备份至 %s\n' "$backup"

# Only the old kernel's local control credential is needed for a pinned airport.
export CLASH_SECRET
CLASH_SECRET=$(sed -n 's/^CLASH_SECRET=//p' .env)
[[ $CLASH_SECRET =~ ^[a-f0-9]{64}$ ]] || die '旧版控制密钥格式不匹配，未继续。'
docker run --rm --read-only --security-opt no-new-privileges --cap-drop ALL \
  --tmpfs /tmp:mode=1777,noexec,nosuid,size=96m --network "container:$cid" \
  -v "$volume:/data" -e CLASH_SECRET tree3-network:1.0.0 node lib/migrate.mjs "${@:2}"
unset CLASH_SECRET
install -m 0644 "$repo/install/compose.yaml" ./compose.network-new
mv -f -- ./compose.network-new compose.yaml
if ! "${compose[@]}" up --no-deps -d --wait --wait-timeout 90 mihomo; then
  printf '新面板未通过健康检查，正在恢复原网络容器。\n' >&2
  cp -p "$backup/compose.yaml" compose.yaml
  "${compose[@]}" up --no-deps -d --wait --wait-timeout 90 mihomo
  die "原网络容器已恢复。新状态仍在网络卷的 tree3 子目录，重试前请先核对。备份在 $backup"
fi
printf '网络面板已更新，入口 http://127.0.0.1:18080 。请核对线路并检测出口。\n'
