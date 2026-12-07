# dk-dsh-installer

本地开发插件的登记、构建、安装与更新检测，集中在一个 DSH 页面里。它替代了原先写在全局 `AGENTS.md` 里的本地插件安装规则。

## 它能做什么

- **登记**本地已有的 git checkout，或从 HTTPS/SSH 地址克隆到托管目录。
- **检测**远端是否有新提交、工作区是否有未提交改动、安装内容是否与当前工作区一致。
- **安装**：构建 → `npm pack` 到新的时间戳目录 → 交给 DSH 的 `pluginManager.installBundle` 安装。
- **重装同版本**：每次使用新的 tgz 路径，复用官方安装器的 HMR/回滚能力，不依赖软链接。
- **扫描**当前 profile 里以 `file:` 安装的本地插件，以及常见项目目录里的插件仓库，给出登记建议。

## 安装本插件

开发时可以直接在 DSH 的 **Plugins → Add plugin** 里选择本目录，或者把目录打成 tgz 后安装：

```bash
cd /Users/dikui/Project/dk-dsh-intaller
npm pack --pack-destination ~/Documents/deepseek-harness/.plugin-packages/dk-dsh-installer
```

然后在 **Plugins → Add plugin** 中选择生成的 tgz，启用 `dk-dsh-installer`，在侧边栏打开 **Dev plugins** 页面。

## 使用

1. **登记**：填写本地 checkout 的绝对路径，或填写 git 地址。地址会克隆到设置中的 `checkoutRoot`。
2. **检查**：默认自动检测——页面打开时执行一次 `git fetch`，页面保持可见时按设置的间隔继续检测（默认 10 分钟；在设置中改为 0 则只在手动点“检查更新”时检测）。更新只提示，不会自动拉取。
3. **安装**：
   - 有远端更新时，点 **拉取并安装**：先 `git pull --ff-only`，再构建、打包、安装。
   - 想重装当前版本时，点 **安装**。
   - 安装前会检查工作区是否干净、tarball 是否包含 `dsh.bundle.patch`、安装后的 profile 依赖是否指向 tgz。
4. **卸载**：卸载会调用官方 `pluginManager.removeBundle`；**移出列表**只删除登记，不卸载。
5. **设置**：归档目录、checkout 目录、扫描目录、超时、默认构建命令和自动检测间隔都可以在页面里修改。

## 环境要求

- DSH `0.2.2-rc.1` 及以上、`<0.3.0`。
- Node.js 22.19 及以上。
- `git`、`npm`、`tar` 在 PATH 或常见 Homebrew 路径下可用。插件会主动解析这些命令的绝对路径。
- 私有仓库依赖本机已有的 git 凭据/SSH；插件不存储 token。

## 数据与归档

- 登记表：`$DSH_HOME/dk-dsh-installer/registry.json`（默认 `~/.dsh/dk-dsh-installer/registry.json`），原子写入。
- 每次安装的 tgz：`<archiveRoot>/<包名>-<时间戳>/`，默认在 `~/Documents/deepseek-harness/.plugin-packages/`。
- 插件不会删除旧归档，方便回滚；需要时请手动清理。

## 开发

```bash
npm run check   # 语法检查 + node:test
```

代码不依赖框架，Host 侧是原生 ESM；Client 侧通过 `window.__ModuleLoader__.load` 注册 React 页面。

## 限制

- 只管理 git 仓库；非 git 目录可以登记，但不会检测远端更新。
- 更新动作需要手动确认，不提供自动拉取；自动检测只在页面打开且可见时运行，页面关闭后停止。
- 不接受非 `http(s)`/`ssh`/`git` 的仓库地址。
- 不能管理本插件自身，也不能跨 profile 操作。
- 构建命令由用户提供，插件不推断项目该用什么构建工具。
- 页面按钮调用的是 Host 路由；Host 路由再调用官方 `pluginManager`，安装失败会回滚 profile 的 `package.json` 和锁文件。

## 许可

私有项目，未声明许可证。
