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
        loading: 'Loading…',
        loadFailed: 'Could not load the installer registry.',
        retry: 'Retry',
        refresh: 'Refresh',
        checkAll: 'Check for updates',
        checking: 'Checking…',
        updateAll: 'Update all',
        updatingAll: 'Updating…',
        installerVersion: 'Installer',
        checkInstaller: 'Check for Installer updates',
        checkingInstaller: 'Checking Installer…',
        updateInstaller: 'Update Installer',
        installerInstalling: 'Updating Installer…',
        installerAvailable: 'Installer update available:',
        installerCurrent: 'No newer Installer version is available.',
        installerCheckError: 'Could not check for Installer updates.',
        installerUpdateError: 'Could not confirm the Installer update. Check again or review Plugins in DSH.',
        installerRestart: 'Restart DeepSeek Harness to use Installer',
        installerApplied: 'Installer updated to',
        installerOverridden: 'Installer is installed but overridden by another profile patch:',
        installerCheckRequired: 'Check for Installer updates again before installing.',
        installerEnableFailed: 'The package was saved but could not be enabled. Review Plugins in DSH to use Installer',
        installerBuildApproval: 'Build scripts were not approved. Review them in Plugins in DSH.',
        batchHint: 'Updates installed plugins with a matching install record. Does not install new plugins.',
        batchUntracked: 'Update or reinstall this plugin individually once to include it in Update all.',
        batchRunning: 'Checking and updating eligible plugins…',
        batchNoEligible: 'No installed plugins qualify for batch update.',
        batchAllCurrent: 'No remote updates found for eligible plugins.',
        batchUpdated: 'Updated',
        batchCurrent: 'No remote update',
        batchFailed: 'Failed',
        batchSkipped: 'Skipped',
        addRepo: 'Register a repository',
        addRepoTitle: 'Register a plugin repository',
        urlLabel: 'Git URL',
        urlHint: 'HTTPS or SSH.',
        branchLabel: 'Branch',
        buildLabel: 'Build command (optional)',
        buildHint: 'Runs during installation, before npm pack.',
        buildUseDefault: 'Use default',
        buildNoCommand: 'no extra build command',
        buildCustom: 'Custom command',
        register: 'Register',
        registering: 'Registering…',
        cancel: 'Cancel',
        scan: 'Scan installed plugins',
        scanning: 'Scanning…',
        scanTitle: 'Unregistered plugins',
        scanEmpty: 'No plugins to register.',
        scanNoCheckout: 'No remote URL. Enter the Git URL manually.',
        scanAddHttps: 'Register with HTTPS',
        settings: 'Settings',
        settingsTitle: 'Installer settings',
        archiveRoot: 'Tarball archive directory',
        checkoutRoot: 'Clone cache directory',
        scanRoots: 'Scan roots (one per line)',
        gitTimeout: 'Git timeout (ms)',
        commandTimeout: 'Build/pack timeout (ms)',
        defaultBuild: 'Default build command',
        autoCheck: 'Auto-check interval (minutes)',
        autoCheckHint: '0 disables it. The page checks when it opens and while it stays visible; nothing is installed automatically.',
        save: 'Save',
        saving: 'Saving…',
        saved: 'Settings saved.',
        repos: 'Repositories',
        statUpdates: 'Updates',
        statErrors: 'Errors',
        statMissing: 'Not installed',
        emptyTitle: 'No repositories registered',
        emptyBody: 'Enter a Git URL or scan installed plugins.',
        statusCurrent: 'No remote update found',
        statusUpdateUnknown: 'Update status unknown',
        statusRemoteAhead: 'Remote update',
        statusNotInstalled: 'Not installed',
        statusMissing: 'Clone cache missing',
        statusError: 'Error',
        branch: 'Branch',
        checked: 'Checked',
        never: 'Never',
        installed: 'Installed',
        version: 'Version',
        commit: 'Commit',
        install: 'Install',
        installing: 'Installing…',
        uninstall: 'Uninstall',
        uninstalling: 'Uninstalling…',
        remove: 'Remove from list',
        removeTitle: 'Remove this repository from the list?',
        removeBody: 'This only removes the registry entry. The installed plugin and the clone cache are left alone.',
        uninstallTitle: 'Uninstall this plugin?',
        uninstallBody: 'The package is removed from the current profile through the plugin manager. The clone cache and tarball archives are kept.',
        error: 'Error',
        requestFailed: 'The request failed.',
        reasonInvalidRequest: 'The request was invalid.',
        reasonForbidden: 'The request was rejected for security reasons.',
        reasonBodyTooLarge: 'The request body is too large.',
        reasonMethodNotAllowed: 'That method is not allowed.',
        reasonNotFound: 'The repository was not found.',
        reasonMissingPath: 'The clone cache does not exist.',
        reasonNotDirectory: 'The clone cache path is not a directory.',
        reasonNotGit: 'The clone cache is not a git repository root.',
        reasonNoManifest: 'No package.json was found at the repository root.',
        reasonNotBundle: 'The bundle’s patch files could not be validated.',
        reasonDuplicate: 'This package is already registered.',
        reasonNoPluginManager: 'The profile plugin manager service is unavailable. Open this page in a profile that has plugin management enabled.',
        reasonInstallFailed: 'The plugin manager could not install the package.',
        reasonUninstallFailed: 'The plugin manager could not uninstall the package.',
        reasonBuildFailed: 'The build command failed.',
        reasonPackFailed: 'npm pack failed.',
        reasonManifestMismatch: 'The packed package does not match the registered package.',
        reasonAlreadyInstalled: 'The package is already installed.',
        reasonInvalidSettings: 'The settings are invalid.',
        reasonProfileMissing: 'The current profile directory could not be read.',
        reasonGitUnavailable: 'Git is not available on this machine.',
        reasonNpmUnavailable: 'npm is not available on this machine.',
        reasonCloneFailed: 'The git clone failed.',
        reasonFetchFailed: 'Fetching the remote branch failed.',
        reasonBranchMissing: 'The remote branch could not be checked out.',
        reasonCloneMismatch: 'The clone cache belongs to a different repository.',
        reasonNoRemoteUrl: 'This entry has no git URL. Register it again with its URL.',
        reasonBusy: 'Another installer operation is already running.',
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
        reinstall: 'Reinstall',
        update: 'Update',
        details: 'Details and actions',
        lastRestart: 'Restart was required',
        installedPending: 'Installed. Quit and reopen DeepSeek Harness to apply the change. No reinstall needed.',
        restartBatchHint: 'Quit and reopen DeepSeek Harness to apply pending updates. No reinstall needed.',
        working: 'Working…',
      },
      zh: {
        title: '本地插件安装器',
        loading: '加载中…',
        loadFailed: '无法读取安装器注册表。',
        retry: '重试',
        refresh: '刷新',
        checkAll: '检查更新',
        checking: '检查中…',
        updateAll: '一键更新',
        updatingAll: '更新中…',
        installerVersion: '安装器',
        checkInstaller: '检查安装器更新',
        checkingInstaller: '正在检查安装器…',
        updateInstaller: '更新安装器',
        installerInstalling: '正在更新安装器…',
        installerAvailable: '安装器可更新至：',
        installerCurrent: '没有可用的更高版本。',
        installerCheckError: '无法检查安装器更新。',
        installerUpdateError: '无法确认安装器更新结果。请重新检查或查看 DSH 的插件页面。',
        installerRestart: '完全退出并重新打开 DeepSeek Harness 后使用安装器',
        installerApplied: '安装器已更新至',
        installerOverridden: '以下版本已安装，但被其他配置补丁覆盖：',
        installerCheckRequired: '安装前请重新检查安装器更新。',
        installerEnableFailed: '软件包已保存但无法启用。请在 DSH 的插件页面查看安装器',
        installerBuildApproval: '构建脚本未获批准，请在 DSH 的插件页面查看。',
        batchHint: '只更新安装记录可核对的已安装插件，不安装新插件。',
        batchUntracked: '请先单独更新或重新安装一次，此插件才会纳入一键更新。',
        batchRunning: '正在检查并更新符合条件的插件…',
        batchNoEligible: '没有符合批量更新条件的插件。',
        batchAllCurrent: '符合条件的插件未发现远端更新。',
        batchUpdated: '已更新',
        batchCurrent: '无远端更新',
        batchFailed: '失败',
        batchSkipped: '已跳过',
        addRepo: '登记仓库',
        addRepoTitle: '登记插件仓库',
        urlLabel: 'Git 地址',
        urlHint: '支持 HTTPS 或 SSH。',
        branchLabel: '分支',
        buildLabel: '构建命令（可选）',
        buildHint: '登记时不执行；安装时在 npm pack 前执行。',
        buildUseDefault: '沿用全局默认',
        buildNoCommand: '无额外构建命令',
        buildCustom: '自定义命令',
        register: '登记',
        registering: '登记中…',
        cancel: '取消',
        scan: '扫描已安装插件',
        scanning: '扫描中…',
        scanTitle: '待登记插件',
        scanEmpty: '没有待登记的插件。',
        scanNoCheckout: '无远端地址，请手动填写 Git 地址。',
        scanAddHttps: '使用 HTTPS 登记',
        settings: '设置',
        settingsTitle: '安装器设置',
        archiveRoot: '压缩包归档目录',
        checkoutRoot: '克隆缓存目录',
        scanRoots: '扫描根目录（每行一个）',
        gitTimeout: 'Git 超时（毫秒）',
        commandTimeout: '构建/打包超时（毫秒）',
        defaultBuild: '默认构建命令',
        autoCheck: '自动检测间隔（分钟）',
        autoCheckHint: '0 表示关闭。打开页面时检测一次，之后页面可见时按此间隔检测；不会自动安装。',
        save: '保存',
        saving: '保存中…',
        saved: '设置已保存。',
        repos: '仓库',
        statUpdates: '可更新',
        statErrors: '错误',
        statMissing: '未安装',
        emptyTitle: '还没有登记仓库',
        emptyBody: '输入 Git 地址，或扫描已安装插件。',
        statusCurrent: '未发现远端更新',
        statusUpdateUnknown: '更新状态未知',
        statusRemoteAhead: '远端有更新',
        statusNotInstalled: '未安装',
        statusMissing: '克隆缓存不存在',
        statusError: '错误',
        branch: '分支',
        checked: '检查时间',
        never: '从未',
        installed: '已安装',
        version: '版本',
        commit: '提交',
        install: '安装',
        installing: '安装中…',
        uninstall: '卸载',
        uninstalling: '卸载中…',
        remove: '移出列表',
        removeTitle: '把这个仓库移出列表？',
        removeBody: '只删除注册表记录，不卸载已安装的插件，也不删除克隆缓存。',
        uninstallTitle: '卸载这个插件？',
        uninstallBody: '将通过插件管理器从当前 profile 移除该包。克隆缓存和归档都会保留。',
        error: '错误',
        requestFailed: '请求失败。',
        reasonInvalidRequest: '请求格式不正确。',
        reasonForbidden: '请求因安全校验被拒绝。',
        reasonBodyTooLarge: '请求体过大。',
        reasonMethodNotAllowed: '不允许该请求方法。',
        reasonNotFound: '没有找到该仓库。',
        reasonMissingPath: '克隆缓存不存在。',
        reasonNotDirectory: '克隆缓存路径不是目录。',
        reasonNotGit: '克隆缓存不是 git 仓库根目录。',
        reasonNoManifest: '仓库根目录没有 package.json。',
        reasonNotBundle: '插件包的补丁文件校验失败。',
        reasonDuplicate: '这个包已经登记过了。',
        reasonNoPluginManager: '当前 profile 的插件管理服务不可用。请在启用插件管理的 profile 中打开此页面。',
        reasonInstallFailed: '插件管理器无法安装这个包。',
        reasonUninstallFailed: '插件管理器无法卸载这个包。',
        reasonBuildFailed: '构建命令执行失败。',
        reasonPackFailed: 'npm pack 执行失败。',
        reasonManifestMismatch: '打包产物与登记的包不一致。',
        reasonAlreadyInstalled: '这个包已经安装。',
        reasonInvalidSettings: '设置不合法。',
        reasonProfileMissing: '无法读取当前 profile 目录。',
        reasonGitUnavailable: '本机没有可用的 git。',
        reasonNpmUnavailable: '本机没有可用的 npm。',
        reasonCloneFailed: 'git clone 失败。',
        reasonFetchFailed: '拉取远端分支失败。',
        reasonBranchMissing: '无法检出远端分支。',
        reasonCloneMismatch: '缓存克隆指向另一个仓库。',
        reasonNoRemoteUrl: '这条记录没有 Git 地址，请用地址重新登记。',
        reasonBusy: '安装器已有其他操作在执行。',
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
        reinstall: '重新安装',
        update: '更新',
        details: '详情与管理',
        lastRestart: '当时需要重启',
        installedPending: '已安装。完全退出 DeepSeek Harness 再打开即可生效，无需重装。',
        restartBatchHint: '完全退出 DeepSeek Harness 再打开即可应用待生效的更新，无需重装。',
        working: '处理中…',
      },
    }

    const CSS = `
      .dki-page { height: 100%; min-height: 0; display: flex; flex-direction: column; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); }
      /* A fixed two-column header keeps the actions on the same row in every state, so checking never reflows the page. */
      .dki-header { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 6px 16px; padding: 20px 24px 14px; border-bottom: 1px solid var(--dsw-alias-border-l2); }
      .dki-heading h1 { margin: 0; font-size: 20px; line-height: 1.3; font-weight: 600; }
      .dki-heading { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; min-width: 0; }
      .dki-header-actions, .dki-update-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .dki-header-actions { justify-content: flex-end; }
      .dki-header-meta { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 3px; min-width: 0; }
      .dki-installer-status { min-height: 1.5em; overflow-wrap: anywhere; white-space: pre-wrap; }
      /* Stack the idle and busy labels so a button keeps one width while its state changes. */
      .dki-label-stack { display: inline-grid; justify-items: center; }
      .dki-label-stack-line { grid-area: 1 / 1; white-space: nowrap; }
      .dki-label-stack-reserve { visibility: hidden; }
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
      .dki-card-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      .dki-card-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
      .dki-package { font-size: 16px; font-weight: 600; overflow-wrap: anywhere; }
      .dki-version { font-size: 14px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
      .dki-badge { display: inline-flex; align-items: center; border-radius: 999px; padding: 2px 8px; font-size: 13px; line-height: 1.5; border: 1px solid transparent; white-space: nowrap; }
      .dki-badge-update { color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent); }
      .dki-badge-warn { color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent); }
      .dki-badge-danger { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 14%, transparent); }
      .dki-badge-muted { color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); }
      .dki-details { margin-top: 8px; font-size: 14px; }
      .dki-details summary { width: fit-content; cursor: pointer; color: var(--dsw-alias-label-secondary); }
      .dki-details dl { display: grid; grid-template-columns: fit-content(40%) minmax(0, 1fr); gap: 6px 16px; line-height: 1.5; overflow-wrap: anywhere; }
      .dki-details dt { color: var(--dsw-alias-label-secondary); }
      .dki-details dd { margin: 0; }
      .dki-note { margin-top: 9px; border-radius: 8px; padding: 7px 10px; font-size: 14px; line-height: 1.5; overflow-wrap: anywhere; }
      .dki-note-warn { color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); }
      .dki-note-error { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); white-space: pre-wrap; }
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
      @media (max-width: 860px) {
        .dki-header { grid-template-columns: minmax(0, 1fr); }
        .dki-header-actions { justify-content: flex-start; }
      }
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
      current: { key: 'statusCurrent', tone: 'muted' },
      'update-available': { key: 'statusRemoteAhead', tone: 'update' },
      'update-unknown': { key: 'statusUpdateUnknown', tone: 'muted' },
      'not-installed': { key: 'statusNotInstalled', tone: 'muted' },
      missing: { key: 'statusMissing', tone: 'warn' },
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
      'fetch-failed': 'reasonFetchFailed',
      'branch-missing': 'reasonBranchMissing',
      'clone-mismatch': 'reasonCloneMismatch',
      'no-remote-url': 'reasonNoRemoteUrl',
      'already-installed': 'reasonAlreadyInstalled',
      'invalid-settings': 'reasonInvalidSettings',
      'profile-missing': 'reasonProfileMissing',
      'git-unavailable': 'reasonGitUnavailable',
      'npm-unavailable': 'reasonNpmUnavailable',
      'clone-failed': 'reasonCloneFailed',
      busy: 'reasonBusy',
      'installer-check-required': 'installerCheckRequired',
      'installer-build-approval': 'installerBuildApproval',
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

    function suggestionKey({ packageName, spec }) {
      return `${packageName}:${spec}`
    }

    function StatusBadge({ repo, tr }) {
      const meta = STATUS_META[repo.status] ?? { key: 'statusError', tone: 'danger' }
      return h('span', { className: `dki-badge dki-badge-${meta.tone}` }, tr(meta.key))
    }

    function Field({ label, hint, wide, htmlFor, children }) {
      return h('div', { className: `dki-field${wide ? ' dki-field-wide' : ''}` },
        h('label', { htmlFor }, label),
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
      updatingAll,
      onInstall,
      onUninstall,
      onRemove,
    }) {
      const installed = repo.installed === true
      const version = installed ? repo.installedVersion : repo.packageVersion
      const lastInstall = repo.lastInstall
      const restartPending = repo.restartPending === true
      const installOutcome = lastInstall?.application === 'restart-required'
        ? [tr('lastRestart'), lastInstall.restartReason].filter(Boolean).join(' · ')
        : lastInstall?.application
      const action = repo.flags?.hasUpdate ? 'update' : installed ? 'reinstall' : 'install'
      const facts = [
        ['branch', repo.branch],
        ['remote', repo.url],
        ['checkoutRoot', repo.dir],
        ['commit', repo.commit && shortCommit(repo.commit)],
        ['lastCheck', formatDate(repo.lastCheck?.at, tr)],
        ['buildCommand', repo.buildCommand],
        ['lastInstall', lastInstall && [
          `v${lastInstall.version}`, formatDate(lastInstall.at, tr),
          lastInstall.commit && shortCommit(lastInstall.commit), installOutcome,
        ].filter(Boolean).join(' · ')],
        ['archive', lastInstall?.archive],
      ]
      return h('article', { className: 'dki-card' },
        h('div', { className: 'dki-card-head' },
          h('div', { className: 'dki-card-title' },
            h('span', { className: 'dki-package' }, repo.packageName),
            version ? h('span', { className: 'dki-version' }, `v${version}`) : null,
            h(StatusBadge, { repo, tr })),
          h('button', {
            type: 'button', className: restartPending && action === 'reinstall' ? 'dki-btn' : 'dki-btn dki-btn-primary',
            disabled: busy || updatingAll || repo.flags?.canInstall !== true,
            onClick: onInstall,
          }, tr(busy ? 'working' : action))),
        installed && repo.batchEligible === false && repo.packageName !== ID && repo.flags?.canInstall === true
          ? h('div', { className: 'dki-note dki-muted' }, tr('batchUntracked'))
          : null,
        restartPending
          ? h('div', { className: 'dki-note dki-note-warn' }, tr('installedPending'))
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

        h('details', { className: 'dki-details' },
          h('summary', null, tr('details')),
          h('dl', null, facts.filter(([, value]) => value).map(([key, value]) =>
            h(React.Fragment, { key }, h('dt', null, tr(key)), h('dd', null, value)))),
          h('div', { className: 'dki-actions' },
            installed ? h('button', {
              type: 'button', className: 'dki-btn dki-btn-danger', disabled: busy || updatingAll, onClick: onUninstall,
            }, tr('uninstall')) : null,
            h('button', {
              type: 'button', className: 'dki-btn', disabled: busy || updatingAll, onClick: onRemove,
            }, tr('remove')))))
    }

    function BatchStatus({ result, running, tr, reasonText }) {
      if (running) return h('div', { role: 'status', className: 'dki-notice dki-notice-info' }, tr('batchRunning'))
      if (result === null) return null
      if (result.error) return h('div', { role: 'status', className: 'dki-notice dki-notice-error' }, result.error)
      const { updated, failed, current, skipped } = result
      const restartCount = updated.filter((item) => item.application === 'restart-required').length
      const counts = [
        ['batchUpdated', updated.length], ['batchCurrent', current], ['batchFailed', failed.length],
        ['applicationRestart', restartCount],
        ['applicationOverridden', updated.filter((item) => item.application === 'overridden').length],
      ]
      const summary = updated.length || failed.length
        ? counts.filter(([, count]) => count > 0).map(([key, count]) => `${tr(key)}: ${count}`).join(' · ')
        : tr(current > 0 ? 'batchAllCurrent' : 'batchNoEligible')
      return h('div', { role: 'status', className: `dki-notice dki-notice-${failed.length ? 'error' : 'info'}` },
        h('div', null, summary),
        restartCount > 0 ? h('div', null, tr('restartBatchHint')) : null,
        failed.map(({ packageName, reason, detail }) => h('div', { key: packageName },
          `${packageName}: ${reasonText(reason)}`, detail ? `\n${detail}` : null)),
        skipped.length > 0 ? h('div', null, `${tr('batchSkipped')}: ${skipped.join(', ')}`) : null)
    }

    // Render two possible labels in the same grid cell, hiding one, so the button keeps the width of the wider label.
    function StableLabel({ current, alternate }) {
      return h('span', { className: 'dki-label-stack' },
        h('span', { className: 'dki-label-stack-line' }, current),
        h('span', { className: 'dki-label-stack-line dki-label-stack-reserve', 'aria-hidden': 'true' }, alternate))
    }

    function InstallerPanel({ tr }) {
      const [data, setData] = useState(null)
      const [loading, setLoading] = useState(true)
      const [pageError, setPageError] = useState(null)
      const [notice, setNotice] = useState(null)
      const [checking, setChecking] = useState(false)
      const [checkingInstaller, setCheckingInstaller] = useState(false)
      const [updatingAll, setUpdatingAll] = useState(false)
      const [updatingInstaller, setUpdatingInstaller] = useState(false)
      const [installerError, setInstallerError] = useState(null)
      const [batchResult, setBatchResult] = useState(null)
      const [busyId, setBusyId] = useState(null)
      const [registeringKey, setRegisteringKey] = useState(null)
      const [formOpen, setFormOpen] = useState(false)
      const [formError, setFormError] = useState(null)
      const [urlValue, setUrlValue] = useState('')
      const [branchValue, setBranchValue] = useState('main')
      const [buildChoice, setBuildChoice] = useState('')
      const [customBuild, setCustomBuild] = useState('')
      const buildFieldId = React.useId()
      const [scanning, setScanning] = useState(false)
      const [suggestions, setSuggestions] = useState(null)
      const [settingsOpen, setSettingsOpen] = useState(false)
      const [settingsDraft, setSettingsDraft] = useState(null)
      const [scanRootsText, setScanRootsText] = useState('')
      const [savingSettings, setSavingSettings] = useState(false)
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
          setPageError(null)
        } catch (error) {
          setPageError(error instanceof Error ? error.message : String(error))
        }
      }, [post])

      const checkingRef = useRef(false)
      const autoStarted = useRef(false)
      const lastAutoCheckAt = useRef(0)
      const busyRef = useRef(null)
      const updatingAllRef = useRef(false)
      const updatingInstallerRef = useRef(false)

      const updateInstaller = useCallback(async (commit) => {
        if (updatingInstallerRef.current || updatingAllRef.current || checkingRef.current || busyRef.current !== null) return
        updatingInstallerRef.current = true
        setUpdatingInstaller(true)
        setInstallerError(null)
        try {
          const { installer } = await post('update-installer', { commit })
          setData((current) => ({ ...current, installer }))
          if (installer?.lastUpdate?.status === 'applied') await reloadAfter()
        } catch (error) {
          // A Host reload can replace the handler before the old response reaches the panel.
          // Do not retry or claim success; fetch the running version and latest Host state.
          setInstallerError(error.message)
          setData((current) => ({ ...current, installer: { version: current?.installer?.version } }))
          await reloadAfter()
        } finally {
          updatingInstallerRef.current = false
          setUpdatingInstaller(false)
        }
      }, [post, reloadAfter])

      const updateAll = useCallback(async () => {
        if (updatingInstallerRef.current || updatingAllRef.current || checkingRef.current || busyRef.current !== null) return
        updatingAllRef.current = true
        setUpdatingAll(true)
        setNotice(null)
        try {
          setBatchResult(await post('update-all'))
        } catch (error) {
          setBatchResult({ error: error instanceof Error ? error.message : String(error) })
        } finally {
          await reloadAfter()
          updatingAllRef.current = false
          setUpdatingAll(false)
        }
      }, [post, reloadAfter])

      const repos = Array.isArray(data?.repos) ? data.repos : []
      const hasRegisteredRepos = repos.some((repo) => repo.packageName !== 'dk-dsh-installer')
      const runCheck = useCallback(async (scope) => {
        if (updatingInstallerRef.current || checkingRef.current || updatingAllRef.current || busyRef.current !== null) return
        const automatic = scope === 'automatic'
        const checkRepos = scope === 'repos' || (automatic && hasRegisteredRepos)
        const checkSelf = scope !== 'repos'
        checkingRef.current = true
        if (automatic) {
          autoStarted.current = true
          lastAutoCheckAt.current = Date.now()
        }
        setChecking(checkRepos)
        setCheckingInstaller(checkSelf)
        if (checkSelf) setInstallerError(null)
        if (scope === 'repos') setNotice(null)

        try {
          await Promise.all([
            checkRepos && post('check').then(({ repos: checked }) => {
              const byId = new Map(checked.map((repo) => [repo.id, repo]))
              setData((current) => ({
                ...current, repos: (current?.repos ?? []).map((repo) => byId.get(repo.id) ?? repo),
              }))
              if (!automatic) notify(tr('toastChecked'))
            }).catch((error) => notify(error.message, 'error')),
            checkSelf && post('check-installer').then(({ installer }) => {
              setData((current) => ({ ...current, installer }))
            }).catch((error) => setData((current) => ({
              ...current,
              installer: {
                version: current?.installer?.version,
                lastUpdate: current?.installer?.lastUpdate,
                status: 'check-error', detail: error.message,
              },
            }))),
          ])
        } finally {
          checkingRef.current = false
          setChecking(false)
          setCheckingInstaller(false)
        }
      }, [hasRegisteredRepos, notify, post, tr])

      const autoCheckMinutes = Number(data?.settings?.autoCheckMinutes) || 0

      useEffect(() => {
        if (autoStarted.current || autoCheckMinutes <= 0
          || (typeof document !== 'undefined' && document.visibilityState !== 'visible')) return
        void runCheck('automatic')
      }, [autoCheckMinutes, runCheck])

      useEffect(() => {
        if (autoCheckMinutes <= 0 || typeof document === 'undefined') return undefined
        const intervalMs = Math.max(1, Math.round(autoCheckMinutes)) * 60_000
        const due = () => document.visibilityState === 'visible'
          && busyRef.current === null
          && (!autoStarted.current || Date.now() - lastAutoCheckAt.current >= intervalMs)
        const tick = () => {
          if (!due()) return
          void runCheck('automatic')
        }
        const timer = setInterval(tick, intervalMs)
        document.addEventListener('visibilitychange', tick)
        return () => {
          clearInterval(timer)
          document.removeEventListener('visibilitychange', tick)
        }
      }, [autoCheckMinutes, runCheck])

      const register = useCallback(async (payload, key = 'form') => {
        if (updatingInstallerRef.current || updatingAllRef.current || registeringKey !== null || scanning) return
        const fromForm = key === 'form'
        setRegisteringKey(key)
        setNotice(null)
        if (fromForm) setFormError(null)
        try {
          const { repo } = await post('register', payload)
          if (fromForm) {
            setFormOpen(false)
            setFormError(null)
            setUrlValue('')
            setBranchValue('main')
            setBuildChoice('')
            setCustomBuild('')
          }
          setSuggestions((items) => items?.filter((item) =>
            suggestionKey(item) !== key && item.packageName !== repo.packageName) ?? null)
          await reloadAfter()
          notify(tr('toastRegistered'))
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          if (fromForm) setFormError(message)
          else notify(message, 'error')
        } finally {
          setRegisteringKey(null)
        }
      }, [notify, post, registeringKey, reloadAfter, scanning, tr])

      const submitForm = useCallback((event) => {
        event.preventDefault()
        if (urlValue.trim().length === 0) {
          setFormError(tr('urlLabel'))
          return
        }
        const buildCommand = buildChoice === 'custom' ? customBuild.trim() : buildChoice
        if (buildChoice === 'custom' && !buildCommand) return // The native required/pattern checks explain the error.
        void register({ url: urlValue, branch: branchValue, buildCommand })
      }, [branchValue, buildChoice, customBuild, register, tr, urlValue])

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
        if (updatingInstallerRef.current || updatingAllRef.current || settingsDraft === null) return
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

      const install = useCallback(async (repo) => {
        if (updatingInstallerRef.current || updatingAllRef.current) return
        setBusyId(repo.id)
        setNotice(null)
        try {
          const result = await post('install', { id: repo.id })
          await reloadAfter()
          const application = result?.result?.application
          if (application === 'restart-required') notify(tr('installedPending'), 'info')
          else notify(tr('toastInstalled'))
        } catch (error) {
          notify(error instanceof Error ? error.message : String(error), 'error')
        } finally {
          setBusyId(null)
        }
      }, [notify, post, reloadAfter, tr])

      const uninstall = useCallback(async (repo) => {
        if (updatingInstallerRef.current || updatingAllRef.current) return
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
        if (updatingInstallerRef.current || updatingAllRef.current) return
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

      busyRef.current = busyId ?? registeringKey ?? (savingSettings ? 'settings' : null)
      const installer = data?.installer
      const candidate = installer?.candidate
      const lastUpdate = installer?.lastUpdate
      const installerStatus = [
        lastUpdate?.status === 'restart-required' ? `${tr('installerRestart')} v${lastUpdate.targetVersion}.`
          : lastUpdate?.status === 'applied' ? `${tr('installerApplied')} v${lastUpdate.targetVersion}.`
            : lastUpdate?.status === 'overridden' ? `${tr('installerOverridden')} v${lastUpdate.targetVersion}.`
              : lastUpdate?.status === 'enable-failed' ? `${tr('installerEnableFailed')} v${lastUpdate.targetVersion}. ${lastUpdate.detail}` : null,
        updatingInstaller ? tr('installerInstalling')
          : installerError !== null ? `${tr('installerUpdateError')} ${installerError}`
            : installer?.status === 'check-error' ? `${tr('installerCheckError')} ${installer.detail ?? ''}`
              : candidate ? `${tr('installerAvailable')} v${candidate.version}`
                : installer?.status === 'current' && !lastUpdate ? tr('installerCurrent') : null,
      ].filter(Boolean).join('\n')
      const mutationsBlocked = updatingAll || updatingInstaller
      const updateActionsDisabled = loading || checking || checkingInstaller || mutationsBlocked || busyRef.current !== null
      const hasBatchCandidates = repos.some((repo) => repo.batchEligible === true)
      const updates = repos.filter((repo) => repo.flags?.hasUpdate === true).length
      const errors = repos.filter((repo) => repo.status === 'error').length
      const missing = repos.filter((repo) => repo.installed !== true).length
      const profileName = data?.profile?.name ?? ''

      return h('div', { className: 'dki-page' },
        h('header', { className: 'dki-header' },
          h('div', { className: 'dki-heading' },
            h('h1', null, tr('title')),
            profileName ? h('span', { className: 'dki-version', title: data.profile.dir }, `Profile: ${profileName}`) : null),
          h('div', { className: 'dki-header-actions' },
            h('button', {
              type: 'button',
              className: 'dki-btn dki-btn-ghost',
              disabled: loading || mutationsBlocked,
              onClick: () => { void load() },
            }, tr('refresh')),
            h('div', { className: 'dki-update-actions' },
              h('button', {
                type: 'button',
                className: 'dki-btn',
                disabled: updateActionsDisabled || !hasRegisteredRepos,
                onClick: () => { void runCheck('repos') },
              }, h(StableLabel, {
                current: checking ? tr('checking') : tr('checkAll'),
                alternate: checking ? tr('checkAll') : tr('checking'),
              })),
              h('button', {
                type: 'button',
                className: 'dki-btn',
                disabled: updateActionsDisabled || confirm !== null || !hasBatchCandidates,
                onClick: () => { void updateAll() },
              }, h(StableLabel, {
                current: updatingAll ? tr('updatingAll') : tr('updateAll'),
                alternate: updatingAll ? tr('updateAll') : tr('updatingAll'),
              }))),
            h('button', {
              type: 'button',
              className: 'dki-btn',
              onClick: () => setSettingsOpen((open) => !open),
            }, tr('settings')),
            h('button', {
              type: 'button',
              className: 'dki-btn dki-btn-primary',
              disabled: mutationsBlocked,
              onClick: () => setFormOpen((open) => !open),
            }, tr('addRepo'))),
          h('div', { className: 'dki-header-meta' },
            h('div', { className: 'dki-muted dki-update-hint' }, tr('batchHint')),
            h('div', { className: 'dki-update-actions' },
              installer?.version ? h('span', { className: 'dki-version' }, `${tr('installerVersion')} v${installer.version}`) : null,
              h('button', {
                type: 'button',
                className: 'dki-btn',
                disabled: updateActionsDisabled,
                onClick: () => { void runCheck('installer') },
              }, h(StableLabel, {
                current: checkingInstaller ? tr('checkingInstaller') : tr('checkInstaller'),
                alternate: checkingInstaller ? tr('checkInstaller') : tr('checkingInstaller'),
              })),
              candidate && !updatingInstaller ? h('button', {
                type: 'button',
                className: 'dki-btn',
                disabled: updateActionsDisabled || confirm !== null,
                onClick: () => { void updateInstaller(candidate.commit) },
              }, tr('updateInstaller')) : null),
            // Keep this row mounted so the header height does not change when the first status arrives.
            h('div', {
              className: 'dki-muted dki-update-hint dki-installer-status',
              ...(installerStatus ? { role: 'status' } : {}),
            }, installerStatus))),

        h('div', { className: 'dki-scroll' },
          h(BatchStatus, { result: batchResult, running: updatingAll, tr, reasonText }),
          notice !== null
            ? h('div', { role: 'status', className: `dki-notice dki-notice-${notice.tone}` }, notice.text)
            : null,

          h('div', { className: 'dki-stats' },
            h('div', { className: 'dki-stat' }, h('span', { className: 'dki-stat-value' }, String(repos.length)), h('span', { className: 'dki-stat-label' }, tr('repos'))),
            h('div', { className: 'dki-stat' }, h('span', { className: 'dki-stat-value' }, String(updates)), h('span', { className: 'dki-stat-label' }, tr('statUpdates'))),
            h('div', { className: 'dki-stat' }, h('span', { className: 'dki-stat-value' }, String(errors)), h('span', { className: 'dki-stat-label' }, tr('statErrors'))),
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
                  disabled: savingSettings || mutationsBlocked,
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
                  h(Field, { label: tr('urlLabel'), hint: tr('urlHint'), wide: true },
                    h('input', {
                      className: 'dki-input',
                      value: urlValue,
                      placeholder: 'https://github.com/owner/plugin.git',
                      onChange: (event) => setUrlValue(event.target.value),
                    })),
                  h(Field, { label: tr('branchLabel'), wide: true },
                    h('input', {
                      className: 'dki-input',
                      value: branchValue,
                      placeholder: 'main',
                      onChange: (event) => setBranchValue(event.target.value),
                    })),
                  h(Field, { label: tr('buildLabel'), htmlFor: buildFieldId, hint: tr('buildHint'), wide: true },
                    h('select', {
                      id: buildFieldId,
                      className: 'dki-input',
                      value: buildChoice,
                      onChange: (event) => setBuildChoice(event.target.value),
                    },
                    h('option', { value: '' }, `${tr('buildUseDefault')}: ${data?.settings?.defaultBuildCommand?.trim() || tr('buildNoCommand')}`),
                    ['npm run build', 'pnpm build', 'yarn build'].map((cmd) => h('option', { key: cmd, value: cmd }, cmd)),
                    h('option', { value: 'custom' }, tr('buildCustom')))),
                  buildChoice === 'custom' ? h(Field, { label: tr('buildCustom'), htmlFor: `${buildFieldId}-custom`, wide: true },
                    h('input', {
                      id: `${buildFieldId}-custom`, className: 'dki-input', value: customBuild,
                      required: true, pattern: '.*\\S.*', placeholder: 'npm run compile',
                      onChange: (event) => setCustomBuild(event.target.value),
                    })) : null),
                formError !== null
                  ? h('div', { className: 'dki-note dki-note-error' }, formError)
                  : null,
                h('div', { className: 'dki-form-actions' },
                  h('button', {
                    type: 'submit',
                    className: 'dki-btn dki-btn-primary',
                    disabled: registeringKey !== null || scanning || mutationsBlocked,
                  }, registeringKey === 'form' ? tr('registering') : tr('register')),
                  h('button', { type: 'button', className: 'dki-btn dki-btn-ghost', onClick: () => setFormOpen(false) }, tr('cancel')))))
            : null,

          h('div', { className: 'dki-section-head' },
            h('h2', null, tr('repos'), ' ', h('span', { className: 'dki-section-count' }, `· ${repos.length}`)),
            h('button', {
              type: 'button',
              className: 'dki-btn dki-btn-ghost',
              disabled: scanning || registeringKey !== null,
              onClick: () => { void scan() },
            }, scanning ? tr('scanning') : tr('scan'))),

          suggestions !== null
            ? h('section', { className: 'dki-panel' },
              h('div', { className: 'dki-panel-head' },
                h('h2', null, tr('scanTitle'), ' ', h('span', { className: 'dki-section-count' }, `· ${suggestions.length}`)),
                h('button', { type: 'button', className: 'dki-btn dki-btn-ghost', onClick: () => setSuggestions(null) }, tr('close'))),
              suggestions.length === 0 ? h('div', { className: 'dki-muted' }, tr('scanEmpty')) : null,
              h('div', { className: 'dki-suggestions' },
                suggestions.map((suggestion) => h('div', { className: 'dki-suggestion', key: suggestionKey(suggestion) },
                  h('div', { className: 'dki-suggestion-main' },
                    h('div', { className: 'dki-suggestion-title' }, suggestion.packageName, suggestion.version ? ` · v${suggestion.version}` : ''),
                    h('div', { className: 'dki-suggestion-sub' }, suggestion.checkout ?? suggestion.tarball ?? suggestion.spec),
                    !suggestion.found
                      ? h('div', { className: 'dki-suggestion-sub' }, tr('scanNoCheckout'))
                      : null),
                  suggestion.found === true
                    ? h('button', {
                      type: 'button',
                      className: 'dki-btn dki-btn-primary',
                      disabled: registeringKey !== null || scanning || mutationsBlocked,
                      onClick: () => { void register({ url: suggestion.url, buildCommand: '' }, suggestionKey(suggestion)) },
                    }, registeringKey === suggestionKey(suggestion) ? tr('registering') : tr(/^https:\/\//i.test(suggestion.url) ? 'scanAddHttps' : 'register'))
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
                    updatingAll: mutationsBlocked,
                    onInstall: () => { void install(repo) },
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
