window.__ModuleLoader__.load({
  id: 'dk-dsh-installer',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const NS = 'dk-dsh-installer'
    const ID = 'dk-dsh-installer'
    const BASE = '/api/dk-dsh-installer'

    const messages = {
      en: {
        title: 'Local plugin installer',
        subtitle: 'Built packages only. The installer never links a source checkout into the profile.',
        loading: 'Loading…',
        loadFailed: 'Could not load the installer registry.',
        retry: 'Retry',
        refresh: 'Refresh',
        checkAll: 'Check for updates',
        checking: 'Checking…',
        addRepo: 'Register a repository',
        addRepoTitle: 'Register a local plugin repository',
        pathLabel: 'Local checkout',
        pathHint: 'Absolute path. The package.json must be at the git repository root.',
        urlLabel: 'Git URL (used when no local checkout exists)',
        urlHint: 'The repository is cloned into the checkout directory below.',
        buildLabel: 'Build command (optional)',
        buildHint: 'Run in the checkout before npm pack, for example pnpm build. Leave empty when the package has no build step.',
        register: 'Register',
        registering: 'Registering…',
        cancel: 'Cancel',
        scan: 'Scan installed plugins',
        scanning: 'Scanning…',
        scanTitle: 'Installed local packages',
        scanEmpty: 'No file: dependencies were found in this profile.',
        scanFound: 'Found {n} local package(s) that are not registered yet.',
        scanNoCheckout: 'No matching checkout was found. Register its path manually.',
        scanAdd: 'Register this checkout',
        settings: 'Settings',
        settingsTitle: 'Installer settings',
        archiveRoot: 'Tarball archive directory',
        checkoutRoot: 'Clone directory',
        scanRoots: 'Scan roots (one per line)',
        gitTimeout: 'Git timeout (ms)',
        commandTimeout: 'Build/pack timeout (ms)',
        defaultBuild: 'Default build command',
        autoCheck: 'Auto-check interval (minutes)',
        autoCheckHint: '0 disables it. The page checks when it opens and while it stays visible; updates are still never pulled automatically.',
        save: 'Save',
        saving: 'Saving…',
        saved: 'Settings saved.',
        repos: 'Repositories',
        statUpdates: 'Updates',
        statChanges: 'Local changes',
        statMissing: 'Not installed',
        emptyTitle: 'No repositories registered',
        emptyBody: 'Register a local checkout or a git URL. The installer reads the package name, then builds and installs through the official plugin manager.',
        statusCurrent: 'Up to date',
        statusRemoteAhead: 'Remote update',
        statusLocalAhead: 'Local commits',
        statusDiverged: 'Diverged',
        statusDirty: 'Dirty worktree',
        statusLocalChanges: 'Uninstalled changes',
        statusNotInstalled: 'Not installed',
        statusMissing: 'Checkout missing',
        statusError: 'Error',
        branch: 'Branch',
        checked: 'Checked',
        never: 'Never',
        installed: 'Installed',
        notInstalled: 'Not installed yet',
        version: 'Version',
        commit: 'Commit',
        install: 'Install current checkout',
        installing: 'Installing…',
        pullInstall: 'Pull and install',
        pullHint: 'Fetches with --ff-only, then builds and installs. Blocked while the worktree is dirty.',
        uninstall: 'Uninstall',
        uninstalling: 'Uninstalling…',
        remove: 'Remove from list',
        removeTitle: 'Remove this repository from the list?',
        removeBody: 'This only removes the registry entry. The installed plugin and the checkout are left alone.',
        uninstallTitle: 'Uninstall this plugin?',
        uninstallBody: 'The package is removed from the current profile through the plugin manager. The checkout and tarball archives are kept.',
        allowDirty: 'Allow a dirty worktree',
        dirtyHint: 'The checkout has uncommitted changes. Enable this only when those changes are the ones you want to install.',
        updateHint: 'The remote branch has {n} new commit(s).',
        localChangesHint: 'The current checkout differs from the installed package.',
        error: 'Error',
        requestFailed: 'The request failed.',
        reasonInvalidRequest: 'The request was invalid.',
        reasonForbidden: 'The request was rejected for security reasons.',
        reasonBodyTooLarge: 'The request body is too large.',
        reasonMethodNotAllowed: 'That method is not allowed.',
        reasonNotFound: 'The repository was not found.',
        reasonMissingPath: 'The checkout path does not exist.',
        reasonNotDirectory: 'The checkout path is not a directory.',
        reasonNotGit: 'The checkout is not a git repository root.',
        reasonNoManifest: 'No package.json was found at the repository root.',
        reasonNotBundle: 'The package does not declare a dsh.bundle.patch file.',
        reasonDuplicate: 'This package is already registered.',
        reasonNoPluginManager: 'The profile plugin manager service is unavailable. Open this page in a profile that has plugin management enabled.',
        reasonInstallFailed: 'The plugin manager could not install the package.',
        reasonUninstallFailed: 'The plugin manager could not uninstall the package.',
        reasonBuildFailed: 'The build command failed.',
        reasonPackFailed: 'npm pack failed.',
        reasonManifestMismatch: 'The packed package does not match the registered package.',
        reasonDirtyWorktree: 'The worktree has uncommitted changes. Enable “Allow a dirty worktree” or commit them first.',
        reasonPullFailed: 'The fast-forward pull failed.',
        reasonAlreadyInstalled: 'The package is already installed.',
        reasonInvalidSettings: 'The settings are invalid.',
        reasonProfileMissing: 'The current profile directory could not be read.',
        reasonGitUnavailable: 'Git is not available on this machine.',
        reasonNpmUnavailable: 'npm is not available on this machine.',
        reasonCloneFailed: 'The git clone failed.',
        reasonBusy: 'Another operation is already running for this repository.',
        reasonTimeout: 'The command timed out.',
        reasonOperationError: 'The operation failed.',
        reasonUnknown: 'The operation failed.',
        applicationApplied: 'Applied',
        applicationRestart: 'Restart required',
        applicationOverridden: 'Overridden',
        applicationFailed: 'Failed',
        confirm: 'Confirm',
        close: 'Close',
        toastRegistered: 'Repository registered.',
        toastRemoved: 'Repository removed from the list.',
        toastInstalled: 'Package installed.',
        toastUninstalled: 'Package uninstalled.',
        toastChecked: 'Update check finished.',
        toastSettingsSaved: 'Settings saved.',
        archive: 'Archive',
        lastCheck: 'Last check',
        lastInstall: 'Last install',
        remote: 'Remote',
        buildCommand: 'Build command',
        noBuild: 'No build command',
        dirty: 'Dirty',
        clean: 'Clean',
      },
      zh: {
        title: '本地插件安装器',
        subtitle: '只安装打包产物，不会把源码目录软链进 profile。',
        loading: '加载中…',
        loadFailed: '无法读取安装器注册表。',
        retry: '重试',
        refresh: '刷新',
        checkAll: '检查更新',
        checking: '检查中…',
        addRepo: '登记仓库',
        addRepoTitle: '登记本地插件仓库',
        pathLabel: '本地检出目录',
        pathHint: '绝对路径。package.json 必须位于 git 仓库根目录。',
        urlLabel: 'Git 地址（没有本地检出时使用）',
        urlHint: '仓库会被克隆到下面的克隆目录。',
        buildLabel: '构建命令（可选）',
        buildHint: '在 npm pack 之前于检出目录执行，例如 pnpm build。没有构建步骤时留空。',
        register: '登记',
        registering: '登记中…',
        cancel: '取消',
        scan: '扫描已安装插件',
        scanning: '扫描中…',
        scanTitle: '已安装的本地包',
        scanEmpty: '当前 profile 中没有找到 file: 本地依赖。',
        scanFound: '找到 {n} 个尚未登记的本地包。',
        scanNoCheckout: '没有找到对应检出目录，请手动登记路径。',
        scanAdd: '登记这个检出目录',
        settings: '设置',
        settingsTitle: '安装器设置',
        archiveRoot: '压缩包归档目录',
        checkoutRoot: '克隆目录',
        scanRoots: '扫描根目录（每行一个）',
        gitTimeout: 'Git 超时（毫秒）',
        commandTimeout: '构建/打包超时（毫秒）',
        defaultBuild: '默认构建命令',
        autoCheck: '自动检测间隔（分钟）',
        autoCheckHint: '0 表示关闭。打开页面时检测一次，之后页面可见时按此间隔检测；只提示更新，不会自动拉取。',
        save: '保存',
        saving: '保存中…',
        saved: '设置已保存。',
        repos: '仓库',
        statUpdates: '可更新',
        statChanges: '本地改动',
        statMissing: '未安装',
        emptyTitle: '还没有登记仓库',
        emptyBody: '登记本地检出目录或 Git 地址。安装器会读取包名，再通过官方插件管理器构建并安装。',
        statusCurrent: '已是最新',
        statusRemoteAhead: '远端有更新',
        statusLocalAhead: '本地新提交',
        statusDiverged: '已分叉',
        statusDirty: '工作区有改动',
        statusLocalChanges: '改动未安装',
        statusNotInstalled: '未安装',
        statusMissing: '检出目录不存在',
        statusError: '错误',
        branch: '分支',
        checked: '检查时间',
        never: '从未',
        installed: '已安装',
        notInstalled: '尚未安装',
        version: '版本',
        commit: '提交',
        install: '安装当前检出',
        installing: '安装中…',
        pullInstall: '拉取并安装',
        pullHint: '以 --ff-only 拉取，然后构建并安装。工作区有改动时不可用。',
        uninstall: '卸载',
        uninstalling: '卸载中…',
        remove: '移出列表',
        removeTitle: '把这个仓库移出列表？',
        removeBody: '只删除注册表记录，不卸载已安装的插件，也不删除检出目录。',
        uninstallTitle: '卸载这个插件？',
        uninstallBody: '将通过插件管理器从当前 profile 移除该包。检出目录和归档都会保留。',
        allowDirty: '允许工作区有改动',
        dirtyHint: '检出目录有未提交改动。只有确认要安装这些改动时才勾选。',
        updateHint: '远端分支有 {n} 个新提交。',
        localChangesHint: '当前检出与已安装的包不一致。',
        error: '错误',
        requestFailed: '请求失败。',
        reasonInvalidRequest: '请求格式不正确。',
        reasonForbidden: '请求因安全校验被拒绝。',
        reasonBodyTooLarge: '请求体过大。',
        reasonMethodNotAllowed: '不允许该请求方法。',
        reasonNotFound: '没有找到该仓库。',
        reasonMissingPath: '检出目录不存在。',
        reasonNotDirectory: '检出路径不是目录。',
        reasonNotGit: '检出目录不是 git 仓库根目录。',
        reasonNoManifest: '仓库根目录没有 package.json。',
        reasonNotBundle: '包没有声明 dsh.bundle.patch。',
        reasonDuplicate: '这个包已经登记过了。',
        reasonNoPluginManager: '当前 profile 的插件管理服务不可用。请在启用插件管理的 profile 中打开此页面。',
        reasonInstallFailed: '插件管理器无法安装这个包。',
        reasonUninstallFailed: '插件管理器无法卸载这个包。',
        reasonBuildFailed: '构建命令执行失败。',
        reasonPackFailed: 'npm pack 执行失败。',
        reasonManifestMismatch: '打包产物与登记的包不一致。',
        reasonDirtyWorktree: '工作区有未提交改动。请勾选“允许工作区有改动”，或先提交。',
        reasonPullFailed: '快进拉取失败。',
        reasonAlreadyInstalled: '这个包已经安装。',
        reasonInvalidSettings: '设置不合法。',
        reasonProfileMissing: '无法读取当前 profile 目录。',
        reasonGitUnavailable: '本机没有可用的 git。',
        reasonNpmUnavailable: '本机没有可用的 npm。',
        reasonCloneFailed: 'git clone 失败。',
        reasonBusy: '这个仓库已有操作在执行。',
        reasonTimeout: '命令超时。',
        reasonOperationError: '操作失败。',
        reasonUnknown: '操作失败。',
        applicationApplied: '已生效',
        applicationRestart: '需要重启后生效',
        applicationOverridden: '已被覆盖',
        applicationFailed: '失败',
        confirm: '确认',
        close: '关闭',
        toastRegistered: '仓库已登记。',
        toastRemoved: '已从列表移除。',
        toastInstalled: '安装完成。',
        toastUninstalled: '已卸载。',
        toastChecked: '更新检查完成。',
        toastSettingsSaved: '设置已保存。',
        archive: '归档',
        lastCheck: '上次检查',
        lastInstall: '上次安装',
        remote: '远端',
        buildCommand: '构建命令',
        noBuild: '无构建命令',
        dirty: '有改动',
        clean: '干净',
      },
    }

    const CSS = `
      .dki-page { height: 100%; min-height: 0; display: flex; flex-direction: column; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); }
      .dki-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 20px 24px 14px; border-bottom: 1px solid var(--dsw-alias-border-l2); flex-wrap: wrap; }
      .dki-heading h1 { margin: 0; font-size: 20px; line-height: 1.3; font-weight: 600; }
      .dki-heading p { margin: 5px 0 0; font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-secondary); max-width: 720px; }
      .dki-header-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .dki-scroll { flex: 1; min-height: 0; overflow: auto; padding: 18px 24px 40px; }
      .dki-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 16px; }
      .dki-stat { border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); border-radius: var(--dsw-radius-lg); padding: 12px 14px; }
      .dki-stat-value { display: block; font-size: 22px; line-height: 1.2; font-weight: 600; }
      .dki-stat-label { display: block; margin-top: 3px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .dki-panel { border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); border-radius: var(--dsw-radius-lg); padding: 16px; margin-bottom: 16px; }
      .dki-panel-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
      .dki-panel-head h2, .dki-section-head h2 { margin: 0; font-size: 15px; font-weight: 600; }
      .dki-section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 20px 0 10px; }
      .dki-section-count { color: var(--dsw-alias-label-secondary); font-weight: 400; }
      .dki-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .dki-form-grid .dki-field-wide { grid-column: 1 / -1; }
      .dki-field { display: flex; flex-direction: column; gap: 5px; }
      .dki-field label { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
      .dki-field small { font-size: 11px; line-height: 1.45; color: var(--dsw-alias-label-tertiary); }
      .dki-input, .dki-textarea { width: 100%; box-sizing: border-box; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); padding: 8px 10px; font: inherit; font-size: 13px; outline: none; }
      .dki-input:focus, .dki-textarea:focus { border-color: var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)) 24%, transparent); }
      .dki-textarea { min-height: 72px; resize: vertical; }
      .dki-form-actions { display: flex; align-items: center; gap: 8px; margin-top: 14px; }
      .dki-btn { appearance: none; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); padding: 7px 12px; font: inherit; font-size: 13px; line-height: 1.2; cursor: pointer; white-space: nowrap; }
      .dki-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
      .dki-btn:disabled { opacity: 0.5; cursor: default; }
      .dki-btn-primary { border-color: var(--dsw-alias-button-primary-fill); background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
      .dki-btn-primary:hover:not(:disabled) { border-color: var(--dsw-alias-button-primary-hover); background: var(--dsw-alias-button-primary-hover); color: var(--dsw-alias-label-primary-foreground); }
      .dki-btn-ghost { border-color: transparent; background: transparent; color: var(--dsw-alias-label-secondary); }
      .dki-btn-ghost:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
      .dki-btn-danger { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); background: transparent; }
      .dki-list { display: grid; gap: 10px; }
      .dki-card { border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); border-radius: var(--dsw-radius-lg); padding: 14px; }
      .dki-card-head { display: flex; align-items: inline-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      .dki-card-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
      .dki-package { font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
      .dki-badge { display: inline-flex; align-items: center; border-radius: 999px; padding: 2px 8px; font-size: 11px; line-height: 1.5; border: 1px solid transparent; white-space: nowrap; }
      .dki-badge-ok { color: var(--dsw-alias-state-success-primary, #2f8a4b); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, transparent); }
      .dki-badge-update { color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); }
      .dki-badge-warn { color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent); }
      .dki-badge-danger { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 14%, transparent); }
      .dki-badge-muted { color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); }
      .dki-card-actions { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; }
      .dki-meta { display: flex; flex-wrap: wrap; gap: 6px 18px; margin-top: 8px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .dki-meta strong { font-weight: 500; color: var(--dsw-alias-label-primary); }
      .dki-path, .dki-remote { margin-top: 7px; font-size: 12px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
      .dki-path code, .dki-remote code, .dki-install-note code { font-family: var(--dsw-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); }
      .dki-note { margin-top: 9px; border-radius: 8px; padding: 7px 10px; font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
      .dki-note-warn { color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); }
      .dki-note-info { color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); }
      .dki-note-error { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); white-space: pre-wrap; }
      .dki-install-note { margin-top: 9px; display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .dki-install-note .dki-app { color: var(--dsw-alias-brand-primary); }
      .dki-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 12px; flex-wrap: wrap; }
      .dki-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); cursor: pointer; }
      .dki-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .dki-empty { border: 1px dashed var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg); padding: 42px 20px; text-align: center; color: var(--dsw-alias-label-secondary); }
      .dki-empty h2 { margin: 0 0 6px; color: var(--dsw-alias-label-primary); font-size: 15px; }
      .dki-empty p { margin: 0 auto; max-width: 560px; font-size: 13px; line-height: 1.6; }
      .dki-notice { margin-bottom: 12px; border-radius: 8px; padding: 9px 12px; font-size: 12px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
      .dki-notice-success { color: var(--dsw-alias-state-success-primary, #2f8a4b); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); }
      .dki-notice-error { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); }
      .dki-notice-info { color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); }
      .dki-suggestions { display: grid; gap: 8px; margin-top: 12px; }
      .dki-suggestion { display: flex; align-items: center; justify-content: space-between; gap: 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; padding: 10px 12px; flex-wrap: wrap; }
      .dki-suggestion-main { min-width: 0; }
      .dki-suggestion-title { font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
      .dki-suggestion-sub { margin-top: 3px; font-size: 12px; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
      .dki-overlay { position: fixed; inset: 0; z-index: 80; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, 0.36); padding: 20px; }
      .dki-dialog { width: min(460px, 100%); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-base); box-shadow: 0 18px 60px rgba(0, 0, 0, 0.28); padding: 20px; }
      .dki-dialog h2 { margin: 0 0 8px; font-size: 16px; }
      .dki-dialog p { margin: 0; font-size: 13px; line-height: 1.6; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; }
      .dki-dialog-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px; }
      .dki-muted { color: var(--dsw-alias-label-tertiary); font-size: 12px; }
      @media (max-width: 720px) {
        .dki-header { padding: 16px; }
        .dki-scroll { padding: 14px 16px 32px; }
        .dki-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        .dki-form-grid { grid-template-columns: 1fr; }
        .dki-form-grid .dki-field-wide { grid-column: auto; }
      }
    `

    function installStyles() {
      if (document.querySelector('style[data-dk-dsh-installer]') !== null) return undefined
      const style = document.createElement('style')
      style.dataset.dkDshInstaller = ''
      style.textContent = CSS
      document.head.appendChild(style)
      return () => style.remove()
    }

    function InstallerIcon({ size = 16 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
      h('path', { d: 'M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z' }),
      h('path', { d: 'M4 7.5 12 12l8-4.5M12 12v9' }),
      h('path', { d: 'M8.5 5.4 16.5 10' }),
      h('path', { d: 'M16.5 14.5v5m0 0-2.2-2.2m2.2 2.2 2.2-2.2' }))
    }

    const STATUS_META = {
      current: { key: 'statusCurrent', tone: 'ok' },
      'remote-ahead': { key: 'statusRemoteAhead', tone: 'update' },
      'local-ahead': { key: 'statusLocalAhead', tone: 'warn' },
      diverged: { key: 'statusDiverged', tone: 'danger' },
      dirty: { key: 'statusDirty', tone: 'warn' },
      'local-changes': { key: 'statusLocalChanges', tone: 'warn' },
      'not-installed': { key: 'statusNotInstalled', tone: 'muted' },
      missing: { key: 'statusMissing', tone: 'danger' },
      error: { key: 'statusError', tone: 'danger' },
    }

    const REASON_KEYS = {
      'invalid-request': 'reasonInvalidRequest',
      forbidden: 'reasonForbidden',
      'body-too-large': 'reasonBodyTooLarge',
      'method-not-allowed': 'reasonMethodNotAllowed',
      'not-found': 'reasonNotFound',
      'missing-path': 'reasonMissingPath',
      'not-directory': 'reasonNotDirectory',
      'not-git': 'reasonNotGit',
      'no-manifest': 'reasonNoManifest',
      'invalid-json': 'reasonNoManifest',
      'not-bundle': 'reasonNotBundle',
      duplicate: 'reasonDuplicate',
      'no-plugin-manager': 'reasonNoPluginManager',
      'install-failed': 'reasonInstallFailed',
      'uninstall-failed': 'reasonUninstallFailed',
      'build-failed': 'reasonBuildFailed',
      'pack-failed': 'reasonPackFailed',
      'manifest-mismatch': 'reasonManifestMismatch',
      'dirty-worktree': 'reasonDirtyWorktree',
      'pull-failed': 'reasonPullFailed',
      'already-installed': 'reasonAlreadyInstalled',
      'invalid-settings': 'reasonInvalidSettings',
      'profile-missing': 'reasonProfileMissing',
      'git-unavailable': 'reasonGitUnavailable',
      'npm-unavailable': 'reasonNpmUnavailable',
      'clone-failed': 'reasonCloneFailed',
      busy: 'reasonBusy',
      timeout: 'reasonTimeout',
      'operation-error': 'reasonOperationError',
    }

    function formatDate(value, tr) {
      if (typeof value !== 'string' || value.length === 0) return tr('never')
      const time = Date.parse(value)
      return Number.isNaN(time) ? value : new Date(time).toLocaleString()
    }

    function shortCommit(value) {
      return typeof value === 'string' ? value.slice(0, 8) : '—'
    }

    function bulletCount(template, count) {
      return String(template).replace('{n}', String(count))
    }

    function StatusBadge({ repo, tr }) {
      const meta = STATUS_META[repo.status] ?? { key: 'statusError', tone: 'danger' }
      return h('span', { className: `dki-badge dki-badge-${meta.tone}` }, tr(meta.key))
    }

    function Field({ label, hint, wide, children }) {
      return h('div', { className: `dki-field${wide ? ' dki-field-wide' : ''}` },
        h('label', null, label),
        children,
        hint !== undefined ? h('small', null, hint) : null)
    }

    function ConfirmDialog({ tr, state, onCancel, onConfirm }) {
      useEffect(() => {
        const handler = (event) => {
          if (event.key === 'Escape') onCancel()
        }
        window.addEventListener('keydown', handler)
        return () => window.removeEventListener('keydown', handler)
      }, [onCancel])
      return h('div', {
        className: 'dki-overlay',
        onMouseDown: (event) => {
          if (event.target === event.currentTarget) onCancel()
        },
      },
      h('div', { className: 'dki-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': state.title },
        h('h2', null, state.title),
        h('p', null, state.body),
        h('div', { className: 'dki-dialog-actions' },
          h('button', { type: 'button', className: 'dki-btn dki-btn-ghost', onClick: onCancel }, tr('cancel')),
          h('button', {
            type: 'button',
            className: `dki-btn${state.danger ? ' dki-btn-danger' : ' dki-btn-primary'}`,
            onClick: onConfirm,
          }, state.label))))
    }

    function RepoCard({
      repo,
      tr,
      reasonText,
      busy,
      allowDirty,
      onToggleDirty,
      onInstall,
      onUninstall,
      onRemove,
    }) {
      const flags = repo.flags ?? {}
      const installed = repo.installed === true
      const dirty = repo.dirty === true
      const hasUpdate = flags.hasUpdate === true
      const canInstall = flags.canInstall === true && (!dirty || allowDirty) && !busy
      const lastInstall = repo.lastInstall
      return h('article', { className: 'dki-card' },
        h('div', { className: 'dki-card-head' },
          h('div', { className: 'dki-card-title' },
            h('span', { className: 'dki-package' }, repo.packageName),
            h(StatusBadge, { repo, tr })),
          h('div', { className: 'dki-card-actions' },
            installed ? h('button', {
              type: 'button',
              className: 'dki-btn dki-btn-ghost dki-btn-danger',
              disabled: busy,
              onClick: onUninstall,
            }, tr('uninstall')) : null,
            h('button', {
              type: 'button',
              className: 'dki-btn dki-btn-ghost',
              disabled: busy,
              onClick: onRemove,
            }, tr('remove')))),
        h('div', { className: 'dki-meta' },
          h('span', null, `${tr('branch')}: `, h('strong', null, repo.branch === undefined || repo.branch === 'HEAD' ? '—' : repo.branch)),
          h('span', null, `${tr('version')}: `, h('strong', null, repo.packageVersion ?? repo.installedVersion ?? '—')),
          h('span', null, `${tr('lastCheck')}: `, h('strong', null, formatDate(repo.lastCheck?.at, tr))),
          repo.commit !== undefined && repo.commit.length > 0
            ? h('span', null, `${tr('commit')}: `, h('strong', null, shortCommit(repo.commit)))
            : null),
        h('div', { className: 'dki-path' }, h('code', null, repo.path)),
        repo.url !== undefined && repo.url.length > 0
          ? h('div', { className: 'dki-remote' }, `${tr('remote')}: `, h('code', null, repo.url))
          : null,

        dirty
          ? h('div', { className: 'dki-note dki-note-warn' }, `${tr('dirty')} (${repo.dirtyCount ?? 0}) — ${tr('dirtyHint')}`)
          : null,
        hasUpdate
          ? h('div', { className: 'dki-note dki-note-info' }, bulletCount(tr('updateHint'), repo.behind ?? 0))
          : null,
        repo.sourceChanged === true
          ? h('div', { className: 'dki-note dki-note-info' }, tr('localChangesHint'))
          : null,
        repo.fetchError !== undefined
          ? h('div', { className: 'dki-note dki-note-error' }, `${tr('error')}: ${repo.fetchError}`)
          : null,
        repo.error !== undefined
          ? h('div', { className: 'dki-note dki-note-error' },
            `${tr('error')}: ${reasonText(repo.error)}`,
            repo.errorDetail !== undefined ? h('div', null, repo.errorDetail) : null)
          : null,
        repo.lastCheck?.error !== undefined && repo.fetchError === undefined
          ? h('div', { className: 'dki-note dki-note-error' }, `${tr('lastCheck')}: ${repo.lastCheck.error}`)
          : null,

        lastInstall !== undefined
          ? h('div', { className: 'dki-install-note' },
            h('span', null, `${tr('lastInstall')}: v${lastInstall.version} · ${formatDate(lastInstall.at, tr)}`),
            h('span', null, `${tr('commit')}: `, h('code', null, shortCommit(lastInstall.commit))),
            h('span', null, `${tr('archive')}: `, h('code', null, lastInstall.archive ?? '—')),
            lastInstall.application !== undefined
              ? h('span', { className: 'dki-app' }, lastInstall.application)
              : null,
            lastInstall.restartReason !== undefined
              ? h('span', { className: 'dki-muted' }, `(${lastInstall.restartReason})`)
              : null)
          : h('div', { className: 'dki-install-note' }, tr('notInstalled')),

        h('div', { className: 'dki-card-foot' },
          dirty
            ? h('label', { className: 'dki-check' },
              h('input', {
                type: 'checkbox',
                checked: allowDirty,
                disabled: busy,
                onChange: (event) => onToggleDirty(event.target.checked),
              }),
              tr('allowDirty'))
            : h('span', { className: 'dki-muted' }, repo.buildCommand ? `${tr('buildCommand')}: ${repo.buildCommand}` : tr('noBuild')),
          h('div', { className: 'dki-actions' },
            hasUpdate
              ? h('button', {
                type: 'button',
                className: 'dki-btn dki-btn-primary',
                disabled: busy || flags.canPull !== true,
                title: tr('pullHint'),
                onClick: onInstall.bind(null, true),
              }, busy ? tr('installing') : tr('pullInstall'))
              : null,
            h('button', {
              type: 'button',
              className: `dki-btn${hasUpdate ? '' : ' dki-btn-primary'}`,
              disabled: !canInstall,
              onClick: onInstall.bind(null, false),
            }, busy ? tr('installing') : tr('install')))))
    }

    function InstallerPanel({ tr }) {
      const [data, setData] = useState(null)
      const [loading, setLoading] = useState(true)
      const [pageError, setPageError] = useState(null)
      const [notice, setNotice] = useState(null)
      const [checking, setChecking] = useState(false)
      const [busyId, setBusyId] = useState(null)
      const [formOpen, setFormOpen] = useState(false)
      const [formError, setFormError] = useState(null)
      const [pathValue, setPathValue] = useState('')
      const [urlValue, setUrlValue] = useState('')
      const [buildValue, setBuildValue] = useState('')
      const [scanning, setScanning] = useState(false)
      const [suggestions, setSuggestions] = useState(null)
      const [settingsOpen, setSettingsOpen] = useState(false)
      const [settingsDraft, setSettingsDraft] = useState(null)
      const [scanRootsText, setScanRootsText] = useState('')
      const [savingSettings, setSavingSettings] = useState(false)
      const [dirtyAllowed, setDirtyAllowed] = useState({})
      const [confirm, setConfirm] = useState(null)

      const reasonText = useCallback((reason) => {
        const key = REASON_KEYS[reason]
        if (key !== undefined) return tr(key)
        return reason === undefined || reason === null ? tr('reasonUnknown') : `${tr('reasonUnknown')} (${reason})`
      }, [tr])

      const post = useCallback(async (name, body) => {
        let response
        try {
          response = await fetch(`${BASE}/${name}`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-dk-dsh-installer': '1',
            },
            body: JSON.stringify(body ?? {}),
          })
        } catch {
          throw new Error(tr('requestFailed'))
        }
        let payload = null
        try {
          payload = await response.json()
        } catch {
          payload = null
        }
        if (!response.ok || payload?.ok !== true) {
          const base = reasonText(payload?.reason)
          const detail = typeof payload?.detail === 'string' && payload.detail.length > 0 ? payload.detail : ''
          const error = new Error(detail.length > 0 ? `${base}\n${detail}` : base)
          error.reason = payload?.reason
          throw error
        }
        return payload
      }, [reasonText, tr])

      const load = useCallback(async () => {
        setLoading(true)
        setPageError(null)
        try {
          const result = await post('list')
          setData(result)
        } catch (error) {
          setPageError(error instanceof Error ? error.message : String(error))
        } finally {
          setLoading(false)
        }
      }, [post])

      useEffect(() => {
        void load()
      }, [load])

      useEffect(() => {
        if (data?.settings === undefined || data.settings === null) return
        setSettingsDraft({ ...data.settings })
        setScanRootsText(Array.isArray(data.settings.scanRoots) ? data.settings.scanRoots.join('\n') : '')
      }, [data?.settings])

      useEffect(() => {
        if (notice?.tone !== 'success') return undefined
        const timer = setTimeout(() => setNotice(null), 4500)
        return () => clearTimeout(timer)
      }, [notice])

      const notify = useCallback((text, tone = 'success') => {
        setNotice({ text, tone })
      }, [])

      const reloadAfter = useCallback(async () => {
        try {
          const result = await post('list')
          setData(result)
        } catch (error) {
          setPageError(error instanceof Error ? error.message : String(error))
        }
      }, [post])

      const checkingRef = useRef(false)
      const autoStarted = useRef(false)
      const lastAutoCheckAt = useRef(0)
      const reposRef = useRef([])
      const busyRef = useRef(null)

      const runCheck = useCallback(async (silent) => {
        if (checkingRef.current) return
        checkingRef.current = true
        lastAutoCheckAt.current = Date.now()
        setChecking(true)
        if (!silent) setNotice(null)
        try {
          await post('check')
          await reloadAfter()
          if (!silent) notify(tr('toastChecked'))
        } catch (error) {
          notify(error instanceof Error ? error.message : String(error), 'error')
        } finally {
          checkingRef.current = false
          setChecking(false)
        }
      }, [notify, post, reloadAfter, tr])

      const checkAll = useCallback(() => runCheck(false), [runCheck])

      const autoCheckMinutes = Number(data?.settings?.autoCheckMinutes) || 0

      useEffect(() => {
        if (autoStarted.current || autoCheckMinutes <= 0) return
        if (!Array.isArray(data?.repos) || data.repos.length === 0) return
        autoStarted.current = true
        void runCheck(true)
      }, [autoCheckMinutes, data, runCheck])

      useEffect(() => {
        if (autoCheckMinutes <= 0 || typeof document === 'undefined') return undefined
        const intervalMs = Math.max(1, Math.round(autoCheckMinutes)) * 60_000
        const due = () => document.visibilityState === 'visible'
          && busyRef.current === null
          && reposRef.current.length > 0
          && Date.now() - lastAutoCheckAt.current >= intervalMs
        const tick = () => {
          if (due()) void runCheck(true)
        }
        const timer = setInterval(tick, intervalMs)
        document.addEventListener('visibilitychange', tick)
        return () => {
          clearInterval(timer)
          document.removeEventListener('visibilitychange', tick)
        }
      }, [autoCheckMinutes, runCheck])

      const register = useCallback(async (payload, fromForm) => {
        setBusyId('register')
        if (fromForm) setFormError(null)
        try {
          await post('register', payload)
          setFormOpen(false)
          setFormError(null)
          setPathValue('')
          setUrlValue('')
          setBuildValue('')
          setSuggestions(null)
          await reloadAfter()
          notify(tr('toastRegistered'))
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          if (fromForm) setFormError(message)
          else notify(message, 'error')
        } finally {
          setBusyId(null)
        }
      }, [notify, post, reloadAfter, tr])

      const submitForm = useCallback((event) => {
        event.preventDefault()
        if (pathValue.trim().length === 0 && urlValue.trim().length === 0) {
          setFormError(tr('pathLabel'))
          return
        }
        void register({ path: pathValue, url: urlValue, buildCommand: buildValue }, true)
      }, [buildValue, pathValue, register, tr, urlValue])

      const scan = useCallback(async () => {
        setScanning(true)
        setNotice(null)
        try {
          const result = await post('scan')
          setSuggestions(Array.isArray(result.suggestions) ? result.suggestions : [])
        } catch (error) {
          notify(error instanceof Error ? error.message : String(error), 'error')
        } finally {
          setScanning(false)
        }
      }, [notify, post])

      const saveSettings = useCallback(async () => {
        if (settingsDraft === null) return
        setSavingSettings(true)
        setNotice(null)
        try {
          await post('settings', {
            settings: {
              ...settingsDraft,
              scanRoots: scanRootsText.split('\n').map((line) => line.trim()).filter(Boolean),
              gitTimeoutMs: Number(settingsDraft.gitTimeoutMs),
              commandTimeoutMs: Number(settingsDraft.commandTimeoutMs),
              autoCheckMinutes: Number(settingsDraft.autoCheckMinutes),
            },
          })
          await reloadAfter()
          notify(tr('toastSettingsSaved'))
        } catch (error) {
          notify(error instanceof Error ? error.message : String(error), 'error')
        } finally {
          setSavingSettings(false)
        }
      }, [notify, post, reloadAfter, scanRootsText, settingsDraft, tr])

      const install = useCallback(async (repo, pull) => {
        setBusyId(repo.id)
        setNotice(null)
        try {
          const result = await post('install', {
            id: repo.id,
            pull,
            allowDirty: dirtyAllowed[repo.id] === true,
          })
          setDirtyAllowed((current) => ({ ...current, [repo.id]: false }))
          await reloadAfter()
          const application = result?.result?.application
          if (application === 'restart-required') notify(tr('applicationRestart'))
          else notify(tr('toastInstalled'))
        } catch (error) {
          notify(error instanceof Error ? error.message : String(error), 'error')
        } finally {
          setBusyId(null)
        }
      }, [dirtyAllowed, notify, post, reloadAfter, tr])

      const uninstall = useCallback(async (repo) => {
        setBusyId(repo.id)
        setNotice(null)
        try {
          await post('uninstall', { id: repo.id })
          await reloadAfter()
          notify(tr('toastUninstalled'))
        } catch (error) {
          notify(error instanceof Error ? error.message : String(error), 'error')
        } finally {
          setBusyId(null)
        }
      }, [notify, post, reloadAfter, tr])

      const remove = useCallback(async (repo) => {
        setBusyId(repo.id)
        setNotice(null)
        try {
          await post('remove', { id: repo.id })
          await reloadAfter()
          notify(tr('toastRemoved'))
        } catch (error) {
          notify(error instanceof Error ? error.message : String(error), 'error')
        } finally {
          setBusyId(null)
        }
      }, [notify, post, reloadAfter, tr])

      const requestUninstall = useCallback((repo) => {
        setConfirm({
          title: tr('uninstallTitle'),
          body: tr('uninstallBody'),
          label: tr('uninstall'),
          danger: true,
          run: () => uninstall(repo),
        })
      }, [tr, uninstall])

      const requestRemove = useCallback((repo) => {
        setConfirm({
          title: tr('removeTitle'),
          body: tr('removeBody'),
          label: tr('remove'),
          danger: true,
          run: () => remove(repo),
        })
      }, [remove, tr])

      const repos = Array.isArray(data?.repos) ? data.repos : []
      reposRef.current = repos
      busyRef.current = busyId
      const updates = repos.filter((repo) => repo.flags?.hasUpdate === true).length
      const changes = repos.filter((repo) => repo.dirty === true || repo.sourceChanged === true).length
      const missing = repos.filter((repo) => repo.installed !== true).length
      const profileName = data?.profile?.name ?? ''

      return h('div', { className: 'dki-page' },
        h('header', { className: 'dki-header' },
          h('div', { className: 'dki-heading' },
            h('h1', null, tr('title')),
            h('p', null, tr('subtitle')),
            profileName.length > 0
              ? h('p', { className: 'dki-muted' }, `Profile: ${profileName} · ${data.profile.dir}`)
              : null),
          h('div', { className: 'dki-header-actions' },
            h('button', {
              type: 'button',
              className: 'dki-btn dki-btn-ghost',
              disabled: loading,
              onClick: () => { void load() },
            }, tr('refresh')),
            h('button', {
              type: 'button',
              className: 'dki-btn',
              disabled: loading || checking || repos.length === 0,
              onClick: () => { void checkAll() },
            }, checking ? tr('checking') : tr('checkAll')),
            h('button', {
              type: 'button',
              className: 'dki-btn',
              onClick: () => setSettingsOpen((open) => !open),
            }, tr('settings')),
            h('button', {
              type: 'button',
              className: 'dki-btn dki-btn-primary',
              onClick: () => setFormOpen((open) => !open),
            }, tr('addRepo')))),

        h('div', { className: 'dki-scroll' },
          notice !== null
            ? h('div', { className: `dki-notice dki-notice-${notice.tone}` }, notice.text)
            : null,

          h('div', { className: 'dki-stats' },
            h('div', { className: 'dki-stat' }, h('span', { className: 'dki-stat-value' }, String(repos.length)), h('span', { className: 'dki-stat-label' }, tr('repos'))),
            h('div', { className: 'dki-stat' }, h('span', { className: 'dki-stat-value' }, String(updates)), h('span', { className: 'dki-stat-label' }, tr('statUpdates'))),
            h('div', { className: 'dki-stat' }, h('span', { className: 'dki-stat-value' }, String(changes)), h('span', { className: 'dki-stat-label' }, tr('statChanges'))),
            h('div', { className: 'dki-stat' }, h('span', { className: 'dki-stat-value' }, String(missing)), h('span', { className: 'dki-stat-label' }, tr('statMissing')))),

          settingsOpen
            ? h('section', { className: 'dki-panel' },
              h('div', { className: 'dki-panel-head' },
                h('h2', null, tr('settingsTitle')),
                h('button', { type: 'button', className: 'dki-btn dki-btn-ghost', onClick: () => setSettingsOpen(false) }, tr('close'))),
              h('div', { className: 'dki-form-grid' },
                h(Field, { label: tr('archiveRoot') },
                  h('input', {
                    className: 'dki-input',
                    value: settingsDraft?.archiveRoot ?? '',
                    onChange: (event) => setSettingsDraft((current) => ({ ...current, archiveRoot: event.target.value })),
                  })),
                h(Field, { label: tr('checkoutRoot') },
                  h('input', {
                    className: 'dki-input',
                    value: settingsDraft?.checkoutRoot ?? '',
                    onChange: (event) => setSettingsDraft((current) => ({ ...current, checkoutRoot: event.target.value })),
                  })),
                h(Field, { label: tr('scanRoots'), wide: true },
                  h('textarea', {
                    className: 'dki-textarea',
                    value: scanRootsText,
                    onChange: (event) => setScanRootsText(event.target.value),
                  })),
                h(Field, { label: tr('gitTimeout') },
                  h('input', {
                    className: 'dki-input',
                    type: 'number',
                    min: 1000,
                    max: 600000,
                    value: settingsDraft?.gitTimeoutMs ?? 20000,
                    onChange: (event) => setSettingsDraft((current) => ({ ...current, gitTimeoutMs: Number(event.target.value) })),
                  })),
                h(Field, { label: tr('commandTimeout') },
                  h('input', {
                    className: 'dki-input',
                    type: 'number',
                    min: 10000,
                    max: 3600000,
                    value: settingsDraft?.commandTimeoutMs ?? 600000,
                    onChange: (event) => setSettingsDraft((current) => ({ ...current, commandTimeoutMs: Number(event.target.value) })),
                  })),
                h(Field, { label: tr('autoCheck'), hint: tr('autoCheckHint') },
                  h('input', {
                    className: 'dki-input',
                    type: 'number',
                    min: 0,
                    max: 1440,
                    step: 1,
                    value: settingsDraft?.autoCheckMinutes ?? 10,
                    onChange: (event) => setSettingsDraft((current) => ({ ...current, autoCheckMinutes: Number(event.target.value) })),
                  })),
                h(Field, { label: tr('defaultBuild'), wide: true },
                  h('input', {
                    className: 'dki-input',
                    value: settingsDraft?.defaultBuildCommand ?? '',
                    placeholder: tr('buildHint'),
                    onChange: (event) => setSettingsDraft((current) => ({ ...current, defaultBuildCommand: event.target.value })),
                  }))),
              h('div', { className: 'dki-form-actions' },
                h('button', {
                  type: 'button',
                  className: 'dki-btn dki-btn-primary',
                  disabled: savingSettings,
                  onClick: () => { void saveSettings() },
                }, savingSettings ? tr('saving') : tr('save'))))
            : null,

          formOpen
            ? h('section', { className: 'dki-panel' },
              h('div', { className: 'dki-panel-head' },
                h('h2', null, tr('addRepoTitle')),
                h('button', { type: 'button', className: 'dki-btn dki-btn-ghost', onClick: () => setFormOpen(false) }, tr('cancel'))),
              h('form', { onSubmit: submitForm },
                h('div', { className: 'dki-form-grid' },
                  h(Field, { label: tr('pathLabel'), hint: tr('pathHint') },
                    h('input', {
                      className: 'dki-input',
                      value: pathValue,
                      placeholder: '~/Project/my-plugin',
                      onChange: (event) => setPathValue(event.target.value),
                    })),
                  h(Field, { label: tr('urlLabel'), hint: tr('urlHint') },
                    h('input', {
                      className: 'dki-input',
                      value: urlValue,
                      placeholder: 'https://github.com/owner/plugin.git',
                      onChange: (event) => setUrlValue(event.target.value),
                    })),
                  h(Field, { label: tr('buildLabel'), hint: tr('buildHint'), wide: true },
                    h('input', {
                      className: 'dki-input',
                      value: buildValue,
                      placeholder: 'pnpm build',
                      onChange: (event) => setBuildValue(event.target.value),
                    }))),
                formError !== null
                  ? h('div', { className: 'dki-note dki-note-error' }, formError)
                  : null,
                h('div', { className: 'dki-form-actions' },
                  h('button', {
                    type: 'submit',
                    className: 'dki-btn dki-btn-primary',
                    disabled: busyId === 'register',
                  }, busyId === 'register' ? tr('registering') : tr('register')),
                  h('button', { type: 'button', className: 'dki-btn dki-btn-ghost', onClick: () => setFormOpen(false) }, tr('cancel')))))
            : null,

          h('div', { className: 'dki-section-head' },
            h('h2', null, tr('repos'), ' ', h('span', { className: 'dki-section-count' }, `· ${repos.length}`)),
            h('button', {
              type: 'button',
              className: 'dki-btn dki-btn-ghost',
              disabled: scanning,
              onClick: () => { void scan() },
            }, scanning ? tr('scanning') : tr('scan'))),

          suggestions !== null
            ? h('section', { className: 'dki-panel' },
              h('div', { className: 'dki-panel-head' },
                h('h2', null, tr('scanTitle')),
                h('button', { type: 'button', className: 'dki-btn dki-btn-ghost', onClick: () => setSuggestions(null) }, tr('close'))),
              h('div', { className: 'dki-muted' }, suggestions.length === 0 ? tr('scanEmpty') : bulletCount(tr('scanFound'), suggestions.length)),
              h('div', { className: 'dki-suggestions' },
                suggestions.map((suggestion) => h('div', { className: 'dki-suggestion', key: `${suggestion.packageName}:${suggestion.spec}` },
                  h('div', { className: 'dki-suggestion-main' },
                    h('div', { className: 'dki-suggestion-title' }, suggestion.packageName, suggestion.version ? ` · v${suggestion.version}` : ''),
                    h('div', { className: 'dki-suggestion-sub' }, suggestion.checkout ?? suggestion.tarball ?? suggestion.spec),
                    suggestion.checkout === undefined
                      ? h('div', { className: 'dki-suggestion-sub' }, tr('scanNoCheckout'))
                      : null),
                  suggestion.found === true
                    ? h('button', {
                      type: 'button',
                      className: 'dki-btn dki-btn-primary',
                      disabled: busyId === 'register',
                      onClick: () => { void register({ path: suggestion.checkout, buildCommand: '' }, false) },
                    }, busyId === 'register' ? tr('registering') : tr('scanAdd'))
                    : null))))
            : null,

          loading
            ? h('div', { className: 'dki-empty' }, h('p', null, tr('loading')))
            : pageError !== null
              ? h('div', { className: 'dki-empty' },
                h('h2', null, tr('loadFailed')),
                h('p', null, pageError),
                h('div', { className: 'dki-form-actions' },
                  h('button', { type: 'button', className: 'dki-btn dki-btn-primary', onClick: () => { void load() } }, tr('retry'))))
              : repos.length === 0
                ? h('div', { className: 'dki-empty' },
                  h('h2', null, tr('emptyTitle')),
                  h('p', null, tr('emptyBody')))
                : h('div', { className: 'dki-list' },
                  repos.map((repo) => h(RepoCard, {
                    key: repo.id,
                    repo,
                    tr,
                    reasonText,
                    busy: busyId === repo.id,
                    allowDirty: dirtyAllowed[repo.id] === true,
                    onToggleDirty: (checked) => setDirtyAllowed((current) => ({ ...current, [repo.id]: checked })),
                    onInstall: (pull) => { void install(repo, pull) },
                    onUninstall: () => requestUninstall(repo),
                    onRemove: () => requestRemove(repo),
                  })))),

        confirm !== null
          ? h(ConfirmDialog, {
            tr,
            state: confirm,
            onCancel: () => setConfirm(null),
            onConfirm: () => {
              const action = confirm.run
              setConfirm(null)
              void action()
            },
          })
          : null)
    }

    return {
      name: NS,
      inject: ['locale', 'slots'],
      apply(ctx) {
        const effect = (register, label) => (typeof ctx.effect === 'function' ? ctx.effect(register, label) : register())
        ctx.locale.register(NS, messages)
        const translate = ctx.locale.bind(NS)
        const tr = (key) => {
          try {
            const text = translate(key)
            if (typeof text === 'string' && text.length > 0 && text !== key) return text
          } catch {
            // Fall through to the bundled English source.
          }
          return messages.en[key] ?? key
        }

        effect(installStyles, 'dk-dsh-installer: styles')
        effect(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: ID,
        }, () => h(InstallerPanel, { tr }))), 'dk-dsh-installer: main panel')
        effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: ID,
          order: 31,
          label: () => tr('title'),
        }, InstallerIcon)), 'dk-dsh-installer: sidebar entry')
      },
    }
  },
})
