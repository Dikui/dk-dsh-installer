# Dev plugins

在页面里登记插件仓库的远端 git 地址，跟踪远端分支的新提交，从远端构建并安装到当前 DSH profile。

## 页面结构

- **概览**：已登记仓库、可更新、需要处理和未安装的数量。
- **一键更新**：重新获取远端提交，只更新当前 profile 里已登记、已安装且安装来源与记录匹配的其他插件；不会检查或更新安装器。提交未变就跳过，不要求版本号变化；某项失败时继续更新其他项。结果会提示失败原因和需重启的数量。没有匹配记录的插件可以先单独更新或重装。
- **检查更新**：只检查已登记的其他插件。
- **安装器版本**：页头显示当前运行版本。「检查安装器更新」只检查安装器本身，无需登记；仅发现更高版本时显示「更新安装器」。自动检查仍会分别检查两类更新。
- **设置**：归档目录、克隆缓存目录（checkoutRoot）、扫描目录、git/命令超时、默认构建命令、自动检测间隔（分钟，0 关闭）、Git CA 文件、HTTPS 代理、跳过 TLS 校验、安装器安装源。
- **登记新插件**：git 地址（HTTPS/SSH，必填）；可指定分支（默认 `main`）。「构建命令」下拉框显示当前全局默认值，也可以选 `npm run build`、`pnpm build`、`yarn build` 或输入自定义命令。沿用默认时以安装时的设置为准；默认未设置则不额外执行构建命令。
- **待登记建议**：扫描当前 profile 的 `file:` 依赖与常见项目目录，优先读取插件仓库的 origin，找不到时使用包清单里的仓库地址。标准 GitHub SSH 地址会建议「使用 HTTPS 登记」；手动登记仍按输入的协议连接，不修改原仓库。
- **仓库卡片**：默认显示包名、版本、状态及「安装」「更新」或「重新安装」按钮。展开「详情与管理」可查看分支、远端地址、克隆缓存目录和安装记录，也可卸载或移出列表。

## 网络与证书

CA 文件、代理和跳过校验只作用于安装器自己启动的 git/npm 子进程：

- CA 文件通过 `GIT_SSL_CAINFO`、`npm_config_cafile`、`NODE_EXTRA_CA_CERTS` 传给子进程。
- 代理写入 `HTTPS_PROXY`/`https_proxy`、`HTTP_PROXY`/`http_proxy` 以及 npm 的 `npm_config_proxy`/`npm_config_https_proxy`。
- 跳过校验通过 `GIT_SSL_NO_VERIFY=1`、`npm_config_strict_ssl=false`、`NODE_TLS_REJECT_UNAUTHORIZED=0` 传给子进程。

安装器不会执行 `git config --global`，也不会修改系统信任库或 DSH 进程的环境。跳过校验默认关闭；开启后设置页和页头会保留警示。

证书类失败会单独识别为 `tls-certificate`：页面显示「证书链校验失败，常见原因是中间设备改写了 TLS」，并给出前往设置的入口。其他网络错误仍保留原来的原因码和原始输出。

## 状态

| 状态 | 含义 |
| --- | --- |
| 未发现远端更新 | 当前 profile 的安装记录与上次获取的远端提交一致；不代表插件已在运行中生效 |
| 远端有更新 | 上次获取的远端提交与当前安装记录不同 |
| 更新状态未知 | 没有可比对的远端提交，或当前 profile 不使用安装器记录的安装包 |
| 未安装 | 仓库已登记，但 profile 里还没有这个包 |
| 缓存缺失 | 克隆缓存目录不存在，检查或安装会重新克隆 |
| 检查失败 | git 不可用、网络失败、证书失败、克隆的 origin 与登记地址不符、缺少 git 地址等 |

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

如果插件管理器在安装阶段拒绝软件包，会恢复 profile 的包清单和锁文件。软件包保存后，启用失败不一定会回滚；插件可能仍运行旧版本或暂时不可用，此时请到 DSH 的 Plugins 页面查看。

以上第 1–11 步的 git/npm 子进程都会收到设置里的 CA 文件、代理和跳过校验开关；不会写全局 git 配置。

## 更新安装器自身

安装器只信任 GitHub 上 `Dikui/dk-dsh-installer` 的 `main`。检查先用 `api.github.com` 读取分支的完整提交哈希，再用同一个 `api.github.com` 的 contents 接口读取该提交的 `package.json`；不再请求 `raw.githubusercontent.com`。点「更新安装器」只安装最后一次检查通过的更高版本和对应提交，不使用登记表、自定义来源或构建命令。候选在安装器 Host 重载后会失效，需重新检查。

默认安装源仍是该提交的 `github:` spec。如果设置里的「安装器安装源」填了 `.tgz` 的 https 地址或本地绝对路径，安装器会先下载/读取该 tgz，校验包名、版本和 `dsh.bundle.patch`，再交给插件管理器以 `file:` 安装；这条路径不会让 pnpm 再去 `git clone`。tarball 的包名必须是 `dk-dsh-installer`，版本必须与检查到的版本一致。

更新由 DSH 官方插件管理器安装并启用；不会代为批准构建脚本。更新本地链接或归档安装也会把来源换成官方 Git 提交。若提示重启，请完全退出并重新打开 DeepSeek Harness，不只是刷新页面；若无法确认结果或启用失败，请到 DSH 的 Plugins 页面查看已保存状态。不要同时从 Plugins 或 CLI 安装安装器。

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
    "autoCheckMinutes": 10,
    "gitCaFile": "",
    "httpsProxy": "",
    "skipTlsVerify": false,
    "installerTarball": ""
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
- 登记、单个仓库安装或卸载和一键更新均不管理安装器自身的安装；自身升级只走页头独立操作。
- 只安装远端分支的内容：本地工作区的未提交改动、未 push 的提交永远不会被安装。
- 安装与更新必须手动触发；自动检测在页面打开时执行一次，页面可见时按设置间隔执行，页面关闭后停止；间隔设为 0 可关闭自动检测。
- 私有仓库用本机 git 凭据；插件不保存 token。
- 克隆缓存可随时删除；目录缺失时检查报“缓存缺失”，安装会自动重新克隆。
- 旧归档不会自动清理。
- 官方插件管理器在部分 Desktop 版本中可能由 Desktop shell 接管安装操作；失败时页面会显示原因。
