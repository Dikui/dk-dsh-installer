# Dev plugins

在页面里登记本地开发插件仓库，检查远端更新，构建并安装到当前 DSH profile。

## 页面结构

- **概览**：已登记仓库、可安装、可更新、需要处理的数量。
- **设置**：归档目录、checkout 目录、扫描目录、git/命令超时、默认构建命令、自动检测间隔（分钟，0 关闭）。
- **登记新插件**：本地绝对路径或 git 地址；可指定分支和构建命令。
- **待登记建议**：扫描当前 profile 的 `file:` 依赖与常见项目目录，点击“登记”即可加入。
- **仓库卡片**：状态、分支、包版本、commit、上次安装信息；按状态提供“检查/拉取并安装/安装/卸载/移出列表”。

## 状态

| 状态 | 含义 |
| --- | --- |
| 已是最新 | 已安装，且与 HEAD 一致 |
| 远端有更新 | 远端领先，尚未拉取 |
| 可拉取安装 | 只落后、工作区干净，可 ff-only 拉取 |
| 本地已领先 | 本地 commit 不在远端 |
| 本地有未提交改动 | 工作区脏 |
| 安装内容已变化 | 当前安装对应的 commit/工作区与现在不同 |
| 分叉 | 本地与远端各有提交，不能 ff-only |
| 未安装 | 仓库已登记但未安装 |
| 目录缺失 | 登记路径不存在或不是 git 根目录 |
| 检查失败 | git 不可用、网络失败等 |

## 安装流水线

1. 解析 `git`/`npm`/`tar` 路径；`GIT_TERMINAL_PROMPT=0`，避免凭据提示挂起。
2. 确认仓库根、包名、`dsh.bundle.patch`。
3. 用户选择“拉取并安装”时执行 `git pull --ff-only`；工作区脏且未勾选强制安装时拒绝。
4. 可选执行仓库级构建命令（`/bin/sh -c`，cwd 为仓库根）。
5. `npm pack` 到 `<archiveRoot>/<包名>-<时间戳>/`；有构建命令时加 `--ignore-scripts`。
6. 用 `tar` 读取 tgz 里的 `package/package.json`，校验包名、版本、`dsh.bundle.patch` 声明及文件确实存在。
7. 调用 `pluginManager.installBundle('file:<tgz>', { enabled: true, expected: { name, version } })`。
8. 校验 profile 的依赖指向该 tgz、`node_modules/<name>` 不是符号链接、真实路径不在源码目录内、安装版本与 manifest 一致、锁文件没有 `link:` 指向源码。
9. 记录 `lastInstall`（commit、dirty、worktreeHash、tarball、application）。

任何一步失败，官方插件管理器会回滚 profile 的 `package.json` 和锁文件；本插件不会留下登记之外的改动。

## 数据

```json
{
  "version": 1,
  "settings": {
    "archiveRoot": "~/Documents/deepseek-harness/.plugin-packages",
    "checkoutRoot": "~/Documents/deepseek-harness/plugin-repos",
    "scanRoots": ["~/Project", "~/Documents/deepseek-harness"],
    "gitTimeoutMs": 20000,
    "commandTimeoutMs": 600000,
    "defaultBuildCommand": "",
    "autoCheckMinutes": 10
  },
  "repos": [
    {
      "id": "uuid",
      "packageName": "example-plugin",
      "name": "example-plugin",
      "path": "/abs/path",
      "url": "https://github.com/owner/example-plugin",
      "branch": "main",
      "buildCommand": "npm run build",
      "lastCheck": {},
      "lastInstall": {
        "at": "2026-01-01T00:00:00.000Z",
        "version": "1.0.0",
        "commit": "…",
        "dirty": false,
        "worktreeHash": "…",
        "tarball": "/abs/archive/example-plugin-20260101-000000/example-plugin-1.0.0.tgz",
        "application": "applied"
      }
    }
  ]
}
```

## 限制

- 只面向当前 profile；不能跨 profile 安装。
- 不能管理本插件自身（避免安装过程中卸载正在执行的代码）。
- 更新只提示，必须手动确认，不自动拉取；自动检测在页面打开时执行一次，页面可见时按设置间隔执行，页面关闭后停止；间隔设为 0 时只保留手动检查。
- 私有仓库用本机 git 凭据；插件不保存 token。
- 旧归档不会自动清理。
- 官方插件管理器在部分 Desktop 版本中可能由 Desktop shell 接管安装操作；失败时页面会显示原因。
