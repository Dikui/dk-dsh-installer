# dk-dsh-installer

把插件仓库登记为远端 git 地址，从远端分支构建并安装到当前 DSH profile，并跟踪远端是否有新提交。它替代了原先写在全局 `AGENTS.md` 里的本地插件安装规则。

## 它能做什么

- **登记**远端 git 地址（HTTPS/SSH），把仓库克隆缓存到设置中的 `checkoutRoot/<仓库名>`。
- **检测**远端分支上是否有比已安装 commit 更新的提交、克隆缓存是否缺失、检查是否失败。
- **安装**：`git fetch` → `git checkout --detach origin/<branch>` → 构建 → `npm pack` 到新的时间戳目录 → 交给 DSH 的 `pluginManager.installBundle` 安装。
- **只以远端分支为源**：本地开发目录不参与安装。工作区里的未提交改动、未 push 的提交永远不会被装进 profile。
- **重装同版本**：每次使用新的 tgz 路径，复用官方安装器的 HMR/回滚能力，不依赖软链接。
- **扫描**当前 profile 里以 `file:` 安装的插件，以及常见项目目录里的插件仓库，优先从仓库的 origin 生成登记建议。扫描到标准 GitHub SSH 地址时，点击「使用 HTTPS 登记」即可，不会改写本地 origin。只配了 SSH 密钥的私有仓库仍可手动填写 SSH 地址。

## 安装本插件

开发时可以直接在 DSH 的 **Plugins → Add plugin** 里选择本目录，或者把目录打成 tgz 后安装：

```bash
cd /Users/dikui/Project/dk-dsh-intaller
npm pack --pack-destination ~/Documents/deepseek-harness/.plugin-packages/dk-dsh-installer
```

然后在 **Plugins → Add plugin** 中选择生成的 tgz，启用 `dk-dsh-installer`，在侧边栏打开 **Dev plugins** 页面。

## 使用

1. **登记**：填写插件的 git 地址和分支（默认 `main`）。「构建命令」可沿用全局默认、选择 npm/pnpm/yarn 的构建命令，或输入自定义命令。全局默认未设置时，沿用默认不会额外执行构建命令。仓库会克隆到设置中的 `checkoutRoot`。重复登记同一包名会被拒绝。
2. **检查**：点「检查更新」只检查已登记的其他插件；点安装器版本旁的「检查安装器更新」只检查官方 `Dikui/dk-dsh-installer` 的 `main`，无需登记。默认自动检查两类更新：页面打开且可见时检查一次，之后按设置的间隔继续检查（默认 10 分钟，设为 0 可关闭）。检查不会自动安装。
3. **安装或更新**：
   - 点页面顶部的 **一键更新**，无需先点「检查更新」。它会重新检查并逐个更新当前 profile 中已登记、已安装且安装记录匹配的插件。没有对应安装记录的插件可先单独更新或重装一次；未安装的插件不会被安装。失败不会阻断其他插件，结果会提示失败原因和需要重启的数量。
   - 页头显示当前运行的安装器版本。只有检查到更高版本才会出现 **更新安装器**；点击后由 DSH 官方插件管理器安装该次检查的完整 Git 提交。一键更新既不会检查也不会更新安装器。
   - 如果想避开 `git clone`，可在设置里把「安装器安装源」指向一个 `.tgz` 的 https 地址或本地绝对路径；检查到的版本号仍以 GitHub 上的 `main` 为准，tarball 的包名和版本必须匹配。
   - 点 **安装** 或 **更新**：先 `git fetch` 并切到 `origin/<branch>` 的最新提交，再构建、打包、安装。
   - 想重装当前远端版本时，点 **重新安装**。
   - 安装前会校验克隆的 origin 与登记地址一致、tarball 是否包含 `dsh.bundle.patch`、安装后的 profile 依赖是否指向 tgz。
4. **卸载**：卸载会调用官方 `pluginManager.removeBundle`；**移出列表**只删除登记，不卸载，也不删除克隆缓存。
5. **设置**：归档目录、克隆缓存目录（`checkoutRoot`）、扫描目录、超时、默认构建命令、自动检测间隔、CA 文件、HTTPS 代理、跳过 TLS 校验和安装器安装源都可以在页面里修改。

## 网络与证书

安装器只把 CA 文件、代理和跳过校验的设置传给**它自己启动的 git/npm 子进程**；不会写全局 git 配置，也不会改变 DSH 或其他程序的信任设置。

- **CA 文件**：PEM 证书包。git 使用 `GIT_SSL_CAINFO`，npm 使用 `npm_config_cafile` / `NODE_EXTRA_CA_CERTS`。
- **HTTPS 代理**：同时设置 git/libcurl 与 npm/pnpm 读取的代理变量。
- **跳过 TLS 校验**：默认关闭。开启后设置页和页头会一直显示警示；只影响安装器启动的子进程，重新检查或安装时仍然生效。

如果证书链校验失败，页面会单独提示「证书链校验失败，常见原因是中间设备改写了 TLS」，并提供前往设置的入口，而不是把 `fetch failed` 或原始 OpenSSL 文本直接丢给用户。

自更新检查的 `package.json` 已改为通过 `api.github.com` 的 contents 接口读取，不再依赖 `raw.githubusercontent.com`。

## 环境要求

- DSH `0.2.2-rc.1` 及以上、`<0.3.0`。
- Node.js 22.19 及以上。
- `git`、`npm`、`tar` 在 PATH 或常见 Homebrew 路径下可用。插件会主动解析这些命令的绝对路径。
- 私有仓库依赖本机已有的 git 凭据/SSH；插件不存储 token，SSH 以 `BatchMode=yes`、`ConnectTimeout=15` 非交互执行。

完整的[状态说明与安装流程](docs/GUIDE.md)可按需查阅。

## 数据与归档

- 登记表：`$DSH_HOME/dk-dsh-installer/registry.json`（默认 `~/.dsh/dk-dsh-installer/registry.json`），原子写入。旧版（version 1，按本地路径登记）读入时迁移为按 URL 登记；缺少 git 地址的条目会显示为检查失败，需要重新登记。
- 克隆缓存：`<checkoutRoot>/<仓库名>`，可随时删除；缺失时检查会提示“缓存缺失”，安装会自动重新克隆。
- 每次安装的 tgz：`<archiveRoot>/<包名>-<时间戳>/`，默认在 `~/Documents/deepseek-harness/.plugin-packages/`。
- 插件不会删除旧归档，方便回滚；需要时请手动清理。

## 开发

```bash
npm ci          # 安装组件测试依赖
npm run check   # 语法检查 + node:test
```

代码不依赖框架，Host 侧是原生 ESM；Client 侧通过 `window.__ModuleLoader__.load` 注册 React 页面。

## 限制

- 只安装远端分支的内容；本地检出的工作区改动不参与安装，这是有意为之。
- 只管理带 git 地址的插件；没有地址的登记条目无法检查，也无法安装。
- 安装与更新必须手动触发；自动检测只在页面打开且可见时运行，页面关闭后停止。
- 不能跨 profile 操作。安装器自身不由登记表管理；在本页面只能用页头的「更新安装器」从官方仓库升级。
- 已登记仓库的构建命令由用户提供，插件不推断项目该用什么构建工具。
- 页面通过 Host 路由调用官方 `pluginManager`。如果软件包已保存、之后启用失败，当前运行的插件可能仍是旧版本，或暂时不可用；请到 DSH 的 Plugins 页面检查。

## 许可

私有项目，未声明许可证。
