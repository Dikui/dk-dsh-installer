# Dev plugins

在页面里登记插件来源——远端 git 地址或本地 git 仓库——按所选分支跟踪来源的新内容，构建并安装到当前 DSH profile。已有的 `.tgz` 登记仍可检查和安装，但 `.tgz` 不再是新的登记来源。

## 页面结构

- **概览**：已登记仓库、可更新、需要处理和未安装的数量。
- **一键更新**：重新检查来源，只更新当前 profile 里已登记、已安装且安装来源与记录匹配的其他插件；不会检查或更新安装器。远端和本地 git 都按登记时选择的分支比较提交，旧 tgz 登记比较归档摘要；内容未变就跳过，不要求版本号变化。某项失败时继续更新其他项。结果会提示失败原因和需重启的数量。没有匹配记录的插件可以先单独更新或重装。
- **检查更新**：只检查已登记的其他插件；远端只 fetch 所选分支，本地只读所选分支的提交。
- **安装器版本**：页头显示当前运行版本。「检查安装器更新」只检查安装器本身，无需登记；仅发现更高版本时显示「更新安装器」。自动检查仍会分别检查两类更新。
- **设置**：归档目录、克隆缓存目录（checkoutRoot）、扫描目录、git/命令超时、默认构建命令、自动检测间隔（分钟，0 关闭）、Git CA 文件、HTTPS 代理、跳过 TLS 校验、安装器安装源。设置页同时显示当前 GitHub token 状态；token 只能通过文件或环境变量配置，不经过设置页，也不写入登记表。
- **登记新插件**：地址栏接受 git 地址（HTTPS/SSH）或本地 git 仓库的绝对路径，登记时选择并保存分支。
  - 远端地址可指定分支（默认 `main`）。
  - 绝对目录按本地 git 仓库登记：必须是包根即仓库根目录；分支默认是当前检出的分支，也可以选择任意已存在的本地分支。
  - `.tgz` 不是新的登记来源；输入归档路径会按本地 git 仓库校验并失败。旧登记表中的 tgz 条目继续可用。
  - 「构建命令」下拉框显示当前全局默认值，也可以选 `npm run build`、`pnpm build`、`yarn build` 或输入自定义命令。沿用默认时以安装时的设置为准；默认未设置则不额外执行构建命令。本地 git 的构建在所选分支快照中执行。
  - 网络受限时可在设置里填写 CA 文件、HTTPS 代理或显式跳过 TLS 校验；这些只影响安装器启动的 git/npm 子进程。
- **待登记建议**：扫描当前 profile 的 `file:` 依赖与常见项目目录，优先读取插件仓库的 origin，找不到时使用包清单里的仓库地址。标准 GitHub SSH 地址会建议「使用 HTTPS 登记」；只有本地 git 工作区时建议「登记本地仓库」，直接登记扫描到的路径，并把当前检出的分支作为默认值。扫描到的 `.tgz` 不再提供登记入口。手动登记仍按输入的内容处理，不修改原仓库。
- **仓库卡片**：默认显示包名、版本、更新方式徽章（远端分支 / 本地分支 / 本地归档）、状态及「安装」「更新」或「重新安装」按钮。三种方式用不同颜色的圆点区分；展开「详情与管理」可查看来源、更新方式说明、所选分支、地址或路径、克隆缓存目录、实际安装的完整提交，也可卸载或移出列表。本地 git 卡片会说明工作区改动不会被安装。

## 已安装插件 · 跟踪上游

仓库登记要求先 clone/fetch；当 Git 证书链异常但 GitHub API 仍可用时，已通过本地 `.tgz` 安装的插件也需要一个不依赖 git 的上游入口。页面因此提供「已安装插件 · 跟踪上游」：它是仓库列表下方的折叠分组，默认收起，标题右侧显示数量与「可更新」数，数据与仓库登记分开保存：

- 只列出当前 profile 中直接以 `file:*.tgz` 安装、包名以 `dk-dsh-` 开头且声明了 `dsh.bundle.patch` 的插件；安装器自身被排除。包清单的 `repository` 只用于预填建议，仓库和分支必须由用户确认。
- 「保存上游」只写安装器自己的登记表，不请求网络、不修改 profile 依赖、不启用插件。记录按 profile 和包名保存；换仓库或分支会清除旧候选。
- 「检查上游」先用 `api.github.com` 的 ref 接口把分支解析为完整提交 SHA，再用 contents 接口按该 SHA 读取根 `package.json`，核对包名并按 SemVer 比较。状态分为可更新、同版本来源未核实、同一提交、同版本不同提交、上游较旧、检查失败和限流；失败或限流不会保留旧候选，403 限流会显示可用的恢复时间。
- 「安装确认的提交」只接受检查阶段记录过的候选 SHA，不重新解析分支。Host 先核对登记候选、本地依赖的 spec、归档路径、摘要和版本都没变化，再从 `api.github.com` 读取该提交的递归 tree，逐个下载并校验 blob（大小与 Git blob SHA-1），已验证的 blob 会缓存在登记表旁的 `tracking-cache` 中。下载中断会保留候选，重试同一 SHA 时只补齐缺失的 blob。
- 文件在临时目录按路径重建（拒绝 `..`、符号链接和子模块），然后用 `npm pack --ignore-scripts` 离线打包，再核对归档内的包名、版本、bundle patch 和入口。上游生命周期脚本不会执行，打包过程不调用 git、raw 或 codeload，也不会关闭 TLS。
- 安装仍交给 DSH 插件管理器，`enabled` 取当前 profile 的选择，因此原先启用的插件继续保持启用，原先禁用的不会被顺手启用。返回值分开表示「新包是否已保存」和「是否已生效 / 需要重启 / 生效失败」；需要重启不会报成已热生效。

### GitHub API 配额

匿名访问 `api.github.com` 的配额是 60 次/小时（按出口 IP 计算）。检查一次上游需要 2 次请求；安装一个 N 文件的仓库需要 2 + N 次请求，因此文件较多的仓库很容易在安装中途耗尽配额。

可选 token 按以下优先级解析：

1. `$DSH_HOME/dk-dsh-installer/github-token`，纯文本，只写 token；
2. 环境变量 `DSH_INSTALLER_GITHUB_TOKEN`；
3. 环境变量 `GITHUB_TOKEN`。

token 文件在每次请求前重新读取，轮换后无需重启 DSH。值会先 `trim()`，空值、过短、含空白或看起来像 URL 的内容会被拒绝并回退匿名请求。token 只会注入 hostname 严格等于 `api.github.com` 的 HTTPS 请求；`github.com`、`raw.githubusercontent.com`、任意 `.tgz` 和构建产物地址原样透传，不携带 `Authorization`。页面与 `list` 返回值会显示当前使用的是认证配额（5,000 次/小时）还是匿名配额（60 次/小时），但永远不会返回 token 本身。

首版范围是公开 GitHub 仓库、根目录单包、手动单包更新，并要求可分发文件已提交。token 仅用于提升 API 配额，不改变仓库可见性的支持范围。不支持自动批量更新、源码构建或安装器自更新改造；也不承诺能原子阻止外部 CLI 同时替换同一个包。

## 网络与证书

CA 文件、代理和跳过校验只作用于安装器自己启动的 git/npm 子进程：

- CA 文件通过 `GIT_SSL_CAINFO`、`npm_config_cafile`、`NODE_EXTRA_CA_CERTS` 传给子进程。
- 代理写入 `HTTPS_PROXY`/`https_proxy`、`HTTP_PROXY`/`http_proxy` 以及 npm 的 `npm_config_proxy`/`npm_config_https_proxy`。
- 跳过校验通过 `GIT_SSL_NO_VERIFY=1`、`npm_config_strict_ssl=false`、`NODE_TLS_REJECT_UNAUTHORIZED=0` 传给子进程。

安装器不会执行 `git config --global`，也不会修改系统信任库或 DSH 进程的环境。跳过校验默认关闭；开启后设置页和页头会保留警示。

证书类失败会单独识别为 `tls-certificate`：页面显示「证书链校验失败，常见原因是中间设备改写了 TLS」，并给出前往设置的入口。其他网络错误仍保留原来的原因码和原始输出。

## 更新方式

| 来源 | 卡片标记 | 检查依据 | 安装/更新动作 |
| --- | --- | --- | --- |
| 远端 git | 远端分支（蓝点） | 所选远端分支的提交 | `git fetch` 所选分支后检出该提交，再构建、`npm pack`、安装 |
| 本地 git | 本地分支（黄点） | 所选本地分支的提交 | 把该提交解到临时快照，构建并打包；不读取工作区 |
| 旧 tgz 登记 | 本地归档（绿点） | 归档文件摘要 | 跳过 fetch/build/pack，直接安装该归档 |

卡片上的徽章表示它用哪种方式更新；展开「详情与管理」可看到同一方式的完整说明、所选分支和实际安装的完整提交。一键更新混合了多种来源时，结果会按方式分别计数。

## 状态

| 状态 | 含义 |
| --- | --- |
| 未发现更新 | 当前 profile 的安装记录与检查结果一致；不代表插件已在运行中生效 |
| 远端有更新 | 所选远端分支的提交与安装记录不同；其他分支变化不算更新 |
| 本地分支有更新 | 所选本地分支的最新提交与安装记录不同 |
| 归档有更新 | 旧 tgz 登记的归档摘要与安装记录不同 |
| 更新状态未知 | 没有可比对的提交/摘要，或当前 profile 不使用安装器记录的安装包 |
| 未安装 | 来源已登记，但 profile 里还没有这个包 |
| 缓存缺失 | 远端来源的克隆缓存目录不存在，检查或安装会重新克隆 |
| 归档缺失 | 旧 tgz 登记的文件被移动或删除；需要重新登记或恢复文件 |
| 检查失败 | git 不可用、网络失败、证书失败、克隆的 origin 与登记地址不符、所选分支被删除、本地路径不再是包根、包名与登记不一致、缺少 git 地址等 |

误差来源会附在错误详情里：路径不存在、不是 git 仓库根目录、包名不一致等都直接说明原因。本地 git 工作区有未提交改动时不会被安装，卡片会提示；所选分支被删除时会报错，不会回退到当前检出的分支。

安装成功后，安装器先请 DSH 的插件管理器原地应用本次变更；管理器拒绝时，安装器会按插件包自带的 patch 把它挂载进当前进程（与插件市场相同的做法），因此大多数安装不需要重启。

需要重启的情况会由卡片直接说明原因，而不是只给一句「需要重启」：

| 卡片提示 | 含义 |
| --- | --- |
| 已生效 | 本次安装已在运行中的 DSH 里生效 |
| 只能在启动时装载 | 插件包的 patch 含 `config`、`disabled`、表达式或顶层行等只能由启动流程解析的内容，重启后生效，无需重装 |
| 当前宿主不支持热挂载 | 运行环境里拿不到装载插件所需的能力，重启后生效，无需重装 |
| 本次热挂载没有成功 | 挂载报错或超时，卡片附具体原因；重启后生效，无需重装 |
| 运行中的挂载已失效 | 本次运行里挂载曾成功但随后被卸载，重启后生效，无需重装 |

一键更新不会逐个尝试热挂载，仍按「需要重启」计数。完全退出并重新打开 DeepSeek Harness（不只是刷新页面）即可；重启后卡片自动清除提示，上次安装结果、失败原因和挂载结论仍可在「详情与管理」查看。热挂载的超时默认 15 秒，可用环境变量 `DKI_ACTIVATION_TIMEOUT_MS` 调整。

## 安装流水线

### 远端来源

1. 解析 `git`/`npm`/`tar` 路径；`GIT_TERMINAL_PROMPT=0`，有构建命令时 `npm pack --ignore-scripts`；SSH 通过 `GIT_SSH_COMMAND='ssh -o BatchMode=yes -o ConnectTimeout=15'` 非交互执行。
2. 克隆缓存缺失时 `git clone` 到 `<checkoutRoot>/<仓库名>`；已有缓存则校验 origin 与登记地址一致，不一致直接失败。若同一仓库留有旧 SSH 缓存而本次要用 HTTPS，先核实报错路径确实是该仓库的克隆缓存，再将该缓存目录移走并重试；无需改动开发目录或其他仓库的缓存。
3. `git fetch origin +refs/heads/<branch>:refs/remotes/origin/<branch>` 强制刷新所选远端分支引用；不 fetch 其他分支。
4. 解析刚获取的分支提交，再用 `git checkout --quiet --force --detach <commit>` 把克隆缓存的工作区重置到该提交。一键更新会先比较已安装的提交，未变就不检出和打包。
5. 确认克隆根就是包根、`dsh.bundle.patch` 存在。
6. 可选执行仓库级构建命令（`/bin/sh -c`，cwd 为克隆缓存目录）。
7. `npm pack` 到 `<archiveRoot>/<包名>-<时间戳>/`。

### 本地 git 来源

1. 只读校验：`git rev-parse` 确认路径仍是仓库根目录，解析所选分支的最新提交；不 fetch、不 checkout、不切换当前分支。
2. 确认该提交里的 `package.json` 包名与登记一致、`dsh.bundle.patch` 存在；路径在登记时已经过 `realpath` 解析。
3. 用 `git archive` 把该提交解到系统临时目录；已暂存、未暂存和未跟踪文件不会被复制。
4. 可选执行仓库级构建命令（cwd 为临时快照）。
5. `npm pack --pack-destination` 到 `<archiveRoot>/<包名>-<时间戳>/`；打包完成后删除临时快照。

开发者当前检出的分支、暂存区、工作区和未跟踪文件都保持原样。

### 旧 tgz 登记

1. 直接校验归档存在、包名与登记一致，并读取文件摘要。
2. 跳过 fetch / checkout / build / pack，直接把该 tgz 交给插件管理器。

### 共同的安装与校验

1. 用 `tar` 读取 tgz 里的 `package/package.json`，校验包名、版本和 `dsh.bundle.patch` 声明。该字段可以是一个路径，也可以是非空路径列表；每个补丁都必须出现在包内声明的位置。
2. 调用 `pluginManager.installBundle('file:<tgz>', { enabled, expected: { name, version } })`。单独安装会启用插件；一键更新不改变现有启用状态。
3. 校验 profile 的依赖指向该 tgz、`node_modules/<name>` 是目录或符号链接、真实路径不在源码目录内（远端为克隆缓存，本地 git 为登记目录）、安装版本与 manifest 一致、锁文件没有 `link:` 指向源码目录。
4. 记录 `lastInstall`：远端和本地 git 记录 commit、tarball、application；本地 git 不再记录工作区是否脏，因为工作区内容不参与安装；旧 tgz 记录 digest、tarball 和 application。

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
      "source": "git",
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
    },
    {
      "id": "uuid",
      "packageName": "local-plugin",
      "name": "local-plugin",
      "source": "local-git",
      "path": "/abs/default-workspace/local-plugin",
      "branch": "main",
      "buildCommand": "",
      "lastInstall": {
        "at": "2026-01-01T00:00:00.000Z",
        "version": "1.0.0",
        "commit": "…",
        "tarball": "/abs/archive/local-plugin-20260101-000000/local-plugin-1.0.0.tgz",
        "application": "applied"
      }
    },
    {
      "id": "uuid",
      "packageName": "archived-plugin",
      "name": "archived-plugin",
      "source": "tgz",
      "path": "/abs/plugin-update/out/archived-plugin-1.0.0.tgz",
      "lastInstall": {
        "at": "2026-01-01T00:00:00.000Z",
        "version": "1.0.0",
        "digest": "sha256…",
        "tarball": "/abs/plugin-update/out/archived-plugin-1.0.0.tgz",
        "application": "applied"
      }
    }
  ]
}
```

旧的 `version: 1` 登记表以及没有 `source` 字段的条目仍按远端 `git` 读入：其中按本地路径登记的旧条目会保留，但没有 git 地址时状态为“检查失败”，需要重新登记。`url` 与 `path` 不会同时作为来源；本地条目和远端条目都保存所选 `branch`，旧本地条目缺少 `branch` 时继续使用当前检出的分支。

## 限制

- 只面向当前 profile；不能跨 profile 安装。
- 登记、单个仓库安装或卸载和一键更新均不管理安装器自身的安装；自身升级只走页头独立操作。
- 远端来源只安装所选远端分支的内容；本地 git 来源安装所选本地分支最新提交的快照，不包含已暂存、未暂存或未跟踪改动；旧 tgz 来源安装该归档本身。
- 本地目录必须是包根即仓库根目录的 git 仓库；没有 `.git` 的普通目录需要先初始化。新的登记流程不接收 `.tgz` 文件。
- 安装与更新必须手动触发；自动检测在页面打开时执行一次，页面可见时按设置间隔执行，页面关闭后停止；间隔设为 0 可关闭自动检测。
- 私有仓库用本机 git 凭据；插件不保存 token。
- 克隆缓存可随时删除；目录缺失时检查报“缓存缺失”，安装会自动重新克隆。
- 本地 git 目录只做读取和 `git archive`；构建和 `npm pack` 都在临时快照中进行，不会在该目录检出、重置或复制源码。构建命令本身仍可能写入快照内的构建产物。
- 旧归档不会自动清理。
- 官方插件管理器在部分 Desktop 版本中可能由 Desktop shell 接管安装操作；失败时页面会显示原因。
