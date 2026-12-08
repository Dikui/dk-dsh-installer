# Dev plugins

在页面里登记插件仓库的远端 git 地址，跟踪远端分支的新提交，从远端构建并安装到当前 DSH profile。

## 页面结构

- **概览**：已登记仓库、可更新、需要处理和未安装的数量。
- **一键更新**：重新获取远端提交，只更新当前 profile 里已登记、已安装且安装来源与记录匹配的插件。提交未变就跳过，不要求版本号变化；某项失败时继续更新其他项。结果会提示失败原因和需重启的数量。没有匹配记录的插件可以先单独更新或重装。
- **设置**：归档目录、克隆缓存目录（checkoutRoot）、扫描目录、git/命令超时、默认构建命令、自动检测间隔（分钟，0 关闭）。
- **登记新插件**：git 地址（HTTPS/SSH，必填）；可指定分支（默认 `main`）。「构建命令」下拉框显示当前全局默认值，也可以选 `npm run build`、`pnpm build`、`yarn build` 或输入自定义命令。沿用默认时以安装时的设置为准；默认未设置则不额外执行构建命令。
- **待登记建议**：扫描当前 profile 的 `file:` 依赖与常见项目目录，优先读取插件仓库的 origin，找不到时使用包清单里的仓库地址。标准 GitHub SSH 地址会建议「使用 HTTPS 登记」；手动登记仍按输入的协议连接，不修改原仓库。
- **仓库卡片**：默认显示包名、版本、状态及「安装」「更新」或「重新安装」按钮。展开「详情与管理」可查看分支、远端地址、克隆缓存目录和安装记录，也可卸载或移出列表。

## 状态

| 状态 | 含义 |
| --- | --- |
| 未发现远端更新 | 当前 profile 的安装记录与上次获取的远端提交一致；不代表插件已在运行中生效 |
| 远端有更新 | 上次获取的远端提交与当前安装记录不同 |
| 更新状态未知 | 没有可比对的远端提交，或当前 profile 不使用安装器记录的安装包 |
| 未安装 | 仓库已登记，但 profile 里还没有这个包 |
| 缓存缺失 | 克隆缓存目录不存在，检查或安装会重新克隆 |
| 检查失败 | git 不可用、网络失败、克隆的 origin 与登记地址不符、缺少 git 地址等 |

如果本次运行中安装的包需要重启才能生效，卡片会提醒完全退出并重新打开 DeepSeek Harness，无需重装。重启后卡片不再提示，上次安装结果和原因仍可在「详情与管理」查看。

## 安装流水线

1. 解析 `git`/`npm`/`tar` 路径；`GIT_TERMINAL_PROMPT=0`，有构建命令时 `npm pack --ignore-scripts`；SSH 通过 `GIT_SSH_COMMAND='ssh -o BatchMode=yes -o ConnectTimeout=15'` 非交互执行。
2. 克隆缓存缺失时 `git clone` 到 `<checkoutRoot>/<仓库名>`；已有缓存则校验 origin 与登记地址一致，不一致直接失败。若同一仓库留有旧 SSH 缓存而本次要用 HTTPS，先核实报错路径确实是该仓库的克隆缓存，再将该缓存目录移走并重试；无需改动开发目录或其他仓库的缓存。
3. `git fetch origin +refs/heads/<branch>:refs/remotes/origin/<branch>` 强制刷新远端分支引用。
4. 解析刚获取的分支提交，再用 `git checkout --quiet --force --detach <commit>` 把工作区重置到该提交。一键更新会先比较已安装的提交，未变就不检出和打包。
5. 确认克隆根就是包根、`dsh.bundle.patch` 存在。
6. 可选执行仓库级构建命令（`/bin/sh -c`，cwd 为克隆缓存目录）。
7. `npm pack` 到 `<archiveRoot>/<包名>-<时间戳>/`。
8. 用 `tar` 读取 tgz 里的 `package/package.json`，校验包名、版本和 `dsh.bundle.patch` 声明。该字段可以是一个路径，也可以是非空路径列表；每个补丁都必须出现在包内声明的位置。
9. 调用 `pluginManager.installBundle('file:<tgz>', { enabled, expected: { name, version } })`。单独安装会启用插件；一键更新不改变现有启用状态。
10. 校验 profile 的依赖指向该 tgz、`node_modules/<name>` 不是符号链接、真实路径不在克隆缓存目录内、安装版本与 manifest 一致、锁文件没有 `link:` 指向克隆缓存。
11. 记录 `lastInstall`（远端 commit、tarball、application）。

任何一步失败，官方插件管理器会回滚 profile 的 `package.json` 和锁文件；本插件不会留下登记之外的改动。

## 数据

```json
{
  "version": 2,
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
      "url": "https://github.com/owner/example-plugin",
      "branch": "main",
      "buildCommand": "npm run build",
      "lastCheck": {},
      "lastInstall": {
        "at": "2026-01-01T00:00:00.000Z",
        "version": "1.0.0",
        "commit": "…",
        "tarball": "/abs/archive/example-plugin-20260101-000000/example-plugin-1.0.0.tgz",
        "application": "applied"
      }
    }
  ]
}
```

旧的 `version: 1` 登记表仍可读入：其中按本地路径登记的条目会保留，但没有 git 地址时状态为“检查失败”，需要填写地址后重新登记。

## 限制

- 只面向当前 profile；不能跨 profile 安装。
- 不能管理本插件自身（避免安装过程中卸载正在执行的代码）。
- 只安装远端分支的内容：本地工作区的未提交改动、未 push 的提交永远不会被安装。
- 安装与更新必须手动触发；自动检测在页面打开时执行一次，页面可见时按设置间隔执行，页面关闭后停止；间隔设为 0 可关闭自动检测。
- 私有仓库用本机 git 凭据；插件不保存 token。
- 克隆缓存可随时删除；目录缺失时检查报“缓存缺失”，安装会自动重新克隆。
- 旧归档不会自动清理。
- 官方插件管理器在部分 Desktop 版本中可能由 Desktop shell 接管安装操作；失败时页面会显示原因。
