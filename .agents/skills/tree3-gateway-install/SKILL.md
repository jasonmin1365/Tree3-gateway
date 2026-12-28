---
name: tree3-gateway-install
description: 用户要求将 jasonmin1365/Tree3-gateway 自动部署到指定 Ubuntu amd64 新机时使用。通过 SSH 或已授权的目标终端完成新装、四服务验收和访问交接。已有安装仅做只读检查，不用于升级或迁移。
---

# 自动部署 Tree3-gateway

读取当前仓库的 [AGENTS.md](../../../AGENTS.md) 并使用其中的完整 Bash 流程。只有仓库链接时，从 [GitHub](https://github.com/jasonmin1365/Tree3-gateway/blob/main/AGENTS.md) 读取同一份指引。部署仅适用于明确授权的目标新机。

- 从用户消息和现有连接中获取 `TREE3_TARGET` 和 `TREE3_ADMIN_EMAIL`。SSH 别名已有端口配置时省略 `TREE3_SSH_PORT`。缺项一次问齐，已有明确授权和必要信息时直接执行。
- 已经在指定目标终端内才用 `@current`。没有目标机的执行通道时说明缺少的访问条件。不要在智能体的本地工作区安装，也不要要求用户把口令或密钥发到对话。
- 正常安装时由流程自动输入管理员邮箱，安装必要依赖并等待服务健康。按 [AGENTS.md 的交接要求](../../../AGENTS.md#结果交接)报告实际结果。只有用户要求手动操作时才改用 [手动安装说明](../../../README.md#在新服务器上一键安装)。
