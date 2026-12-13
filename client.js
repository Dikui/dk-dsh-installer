window.__ModuleLoader__.load({
  id: 'dk-dsh-installer',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } = React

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
        batchAllCurrent: 'No updates found for eligible plugins.',
        batchUpdated: 'Updated',
        batchCurrent: 'No update',
        batchFailed: 'Failed',
        batchSkipped: 'Skipped',
        batchSkippedDevelopmentLinks: 'Skipped (development links)',
        batchDevelopmentLink: 'Update all skips development links.',
        addRepo: 'Register a repository',
        addRepoTitle: 'Register a plugin repository',
        urlLabel: 'Git URL or local repository path',
        urlHint: 'HTTPS or SSH URL, or an absolute path to a local git repository. Both git sources install the selected branch’s latest commit; staged, unstaged and untracked working-tree changes are never included.',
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
        scanNoCheckout: 'No git checkout was found. Enter the Git URL or a local repository path manually.',
        scanAddHttps: 'Register with HTTPS',
        scanRegisterLocal: 'Register local repository',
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
        gitCaFile: 'Git CA file (optional)',
        gitCaFileHint: 'A PEM bundle passed only to the git/npm commands this installer starts. The system trust store and global git config are not changed.',
        httpsProxy: 'HTTPS proxy (optional)',
        httpsProxyHint: 'Applied only to the git/npm commands this installer starts.',
        skipTlsVerify: 'Skip TLS verification for installer commands',
        skipTlsVerifyHint: 'Off by default. Only the git/npm processes started by this installer accept any certificate; nothing else on the machine changes.',
        skipTlsVerifyWarning: 'TLS verification is off for this installer. Its git/npm traffic can be intercepted. Turn this off when the network is trusted again.',
        installerTarball: 'Installer package source (optional)',
        installerTarballHint: 'An .tgz URL or an absolute local path. Leave empty to install the checked Git commit.',
        githubAuthFile: 'GitHub token: using the token file {reference}. Requests to api.github.com use the authenticated limit of 5,000/hour.',
        githubAuthEnvironment: 'GitHub token: using environment variable {reference}. Requests to api.github.com use the authenticated limit of 5,000/hour.',
        githubAuthInvalid: 'GitHub token: the configured token is not accepted. Requests to api.github.com stay anonymous at 60/hour.',
        githubAuthAnonymous: 'GitHub token: not configured. Requests to api.github.com stay anonymous at 60/hour. Write the token to $DSH_HOME/dk-dsh-installer/github-token or set DSH_INSTALLER_GITHUB_TOKEN to raise the limit to 5,000/hour.',
        openSettings: 'Open settings',
        reasonTlsCertificate: 'TLS certificate chain verification failed. A common cause is an intermediary device rewriting TLS.',
        tlsSettingsHint: 'Check the CA file or proxy below, or explicitly skip TLS verification for this installer.',
        save: 'Save',
        saving: 'Saving…',
        saved: 'Settings saved.',
        repos: 'Repositories',
        statUpdates: 'Updates',
        statErrors: 'Errors',
        statMissing: 'Not installed',
        emptyTitle: 'No repositories registered',
        emptyBody: 'Enter a Git URL or local repository path, or scan installed plugins.',
        statusCurrent: 'No update found',
        statusUpdateUnknown: 'Update status unknown',
        statusRemoteAhead: 'Remote update',
        statusNotInstalled: 'Not installed',
        statusMissing: 'Clone cache missing',
        statusLocalAhead: 'Local branch update',
        statusArchiveAhead: 'Archive update',
        statusArchiveMissing: 'Archive missing',
        statusError: 'Error',
        branch: 'Branch',
        checked: 'Checked',
        never: 'Never',
        installed: 'Installed',
        version: 'Version',
        commit: 'Commit',
        install: 'Install',
        installing: 'Installing…',
        developmentLink: 'Current development link',
        switchInstall: 'Switch to packaged install',
        switchInstallTitle: 'Replace this development link?',
        switchInstallBody: 'This removes the development link from this profile and installs a package from the registered source. It does not delete the source directory. You may need to quit and reopen DeepSeek Harness.',
        switchInstallUnverified: 'A package entry exists in this profile, but the installation could not be verified. Retry may replace the incomplete package. If Retry fails, uninstall the incomplete package under Details and actions, then try installing again.',
        switchRemovalRestart: 'Quit and reopen DeepSeek Harness to apply the development link removal.',
        switchRemovalFailed: 'The development link could not be removed. The packaged install was not attempted.',
        installRefreshFailed: 'Could not refresh the repository list. Refresh it before retrying.',
        reasonDevelopmentLinkConfirmation: 'The development link changed or was not confirmed. Review the repository card before retrying.',
        reasonProfileResolution: 'Could not read the current profile’s lockfile. Fix the lockfile before retrying.',
        reasonSwitchInstallFailed: 'The development link was removed, but the packaged install could not be confirmed.',
        reasonSwitchDependencyChanged: 'The profile now lists a different package source. Retry did not replace it. Review the current package in DeepSeek Harness › Plugins.',
        reasonSwitchStopProfile: 'The packaged install was not attempted because the linked plugin is still running. Disable it for this profile in DeepSeek Harness › Plugins, quit and reopen DeepSeek Harness, then retry the switch.',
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
        reasonMissingPath: 'The clone cache or local path does not exist.',
        reasonNotDirectory: 'The path is not a directory.',
        reasonNotGit: 'The path is not a git repository root.',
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
        reasonBranchMissing: 'The selected branch no longer exists.',
        reasonCloneMismatch: 'The clone cache belongs to a different repository.',
        reasonNotFile: 'The path is not a file.',
        reasonNoRemoteUrl: 'This entry has no git URL. Register it again with its URL.',
        reasonNoLocalPath: 'This entry has no local path. Register the directory again.',
        reasonArchiveMissing: 'The registered archive is missing.',
        reasonReadFailed: 'The file could not be read.',
        reasonOperationError: 'The operation failed.',
        reasonBusy: 'Another installer operation is already running.',
        reasonTimeout: 'The command timed out.',
        reasonInstallerSourceFailed: 'The Installer package source could not be downloaded.',
        reasonInstallerSourceInvalid: 'The Installer package source is not a valid plugin tarball.',
        reasonInstallerSourceMissing: 'The Installer package source does not exist.',
        reasonUnknown: 'The operation failed.',
        sourceGit: 'Remote git',
        sourceLocalGit: 'Local git',
        sourceTgz: 'Local archive',
        updateMethod: 'Update method',
        methodGit: 'Remote branch',
        methodLocalGit: 'Local branch',
        methodTgz: 'Local archive',
        methodGitHint: 'Fetches the remote branch, then installs that commit.',
        methodLocalGitHint: 'Builds the selected local branch’s latest commit in a temporary snapshot; the working tree is not used.',
        methodTgzHint: 'Compares the archive digest, then installs that .tgz directly.',
        path: 'Path',
        dirtyCheck: 'The working tree has uncommitted changes. They are ignored; only the selected branch’s commit is installed.',
        dirtyInstall: 'This legacy install includes uncommitted working-tree changes.',
        archiveMissingNote: 'The registered archive is missing:',
        applicationApplied: 'Applied',
        applicationRestart: 'Restart required',
        applicationOverridden: 'Overridden',
        applicationFailed: 'Failed',
        activationDeferred: 'Installed. This package can only be composed at startup, so a restart applies it. No reinstall needed.',
        activationUnsupported: 'Installed. This host cannot hot-mount plugins, so a restart applies it. No reinstall needed.',
        activationFailed: 'Installed. The hot-mount attempt did not succeed, so a restart applies it. No reinstall needed.',
        activationStopped: 'Installed. Its live mount is gone from this run, so a restart applies it. No reinstall needed.',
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
        trackingTitle: 'Installed plugins · Track upstream',
        trackingHint: 'Register a public GitHub repository for a plugin installed from a local .tgz. Saving the source is offline; checking and installing are manual.',
        trackingUpdatesBadge: 'updates',
        trackingEmpty: 'No dk-dsh-* plugin is installed directly from a local .tgz in this profile.',
        trackingSuggested: 'Manifest suggestion',
        trackingNoSuggestion: 'No GitHub repository is suggested in this archive; enter owner/repo.',
        trackingRegisterTitle: 'Register upstream source',
        trackingRepository: 'GitHub repository',
        trackingRepositoryHint: 'Public GitHub only, as owner/repo. The repository in the package manifest is only a suggestion.',
        trackingBranch: 'Branch',
        trackingSaveSource: 'Save upstream',
        trackingSavingSource: 'Saving…',
        trackingChangeSource: 'Change upstream',
        trackingCheckUpstream: 'Check upstream',
        trackingCheckingUpstream: 'Checking…',
        trackingInstall: 'Install confirmed commit',
        trackingInstalling: 'Installing…',
        trackingStatusSameVersionUnverified: 'Same version; install source is not verified',
        trackingStatusSameCommit: 'Verified: same commit',
        trackingStatusSameVersionDifferentCommit: 'Same version, different commit',
        trackingStatusUpdateAvailable: 'Upstream version is newer',
        trackingStatusUpstreamOlder: 'Upstream version is lower; no downgrade',
        trackingStatusCheckError: 'Upstream check failed',
        trackingStatusRateLimited: 'GitHub rate limit reached',
        trackingStatusLocalSourceChanged: 'Local package changed; register or check again',
        trackingStatusNotInstalled: 'Not installed from a local .tgz',
        trackingStatusNotChecked: 'Not checked',
        trackingInstalledVersion: 'Installed',
        trackingUpstreamVersion: 'Upstream',
        trackingCommit: 'Commit',
        trackingRateLimitReset: 'Requests can resume after',
        trackingSourceAdded: 'Upstream source saved.',
        trackingCheckFailed: 'Upstream check failed.',
        trackingInstallTitle: 'Install this confirmed commit?',
        trackingInstallConfirmHint: 'Only this full commit is installed. The branch is not resolved again.',
        trackingConfirmInstall: 'Install this commit',
        trackingSaved: 'New package saved',
        trackingNotSaved: 'New package not saved',
        trackingEffectiveApplied: 'Effective now',
        trackingEffectiveRestart: 'Saved. Restart DeepSeek Harness to apply it.',
        trackingEffectiveFailed: 'Not effective',
        trackingInstallFailed: 'The confirmed commit was not installed.',
        trackingEnabled: 'Enabled',
        trackingDisabled: 'Disabled',
        reasonTrackingNotRegistered: 'Register this plugin’s upstream source first.',
        reasonTrackingNotInstalled: 'The plugin is no longer installed directly from a local .tgz in this profile.',
        reasonTrackingCheckRequired: 'Check upstream again and confirm the current commit before installing.',
        reasonTrackingLocalChanged: 'The local installed package changed since registration or check. Register or check again.',
        reasonTrackingManifestMismatch: 'The upstream package does not match the registered plugin name and version.',
        reasonTrackingEntryMissing: 'The upstream commit is missing a declared package entry.',
        reasonTrackingBundleInvalid: 'The upstream commit is missing a declared bundle patch file.',
        reasonTrackingNetwork: 'The request to api.github.com failed.',
        reasonTrackingTimeout: 'The request to api.github.com timed out.',
        reasonTrackingHttp: 'GitHub rejected the request.',
        reasonTrackingRateLimited: 'GitHub rate limit reached. Try again after the time shown.',
        reasonRateLimited: 'GitHub rate limit reached. Try again after the time shown.',
        reasonTrackingTooLarge: 'The upstream repository is too large for this first version.',
        reasonTrackingTreeTruncated: 'GitHub truncated the upstream tree; this repository is too large.',
        reasonTrackingSymlink: 'The upstream commit contains a symlink, which is not supported.',
        reasonTrackingSubmodule: 'The upstream commit contains a submodule, which is not supported.',
        reasonTrackingPathInvalid: 'The upstream commit contains an unsafe file path.',
        reasonTrackingTreeInvalid: 'The upstream commit tree could not be validated.',
        reasonTrackingChecksum: 'An upstream file did not match its commit checksum.',
        reasonTrackingInvalidResponse: 'GitHub returned an unexpected response.',
        reasonTrackingVersionInvalid: 'The upstream or local package version is not valid SemVer.',
        reasonTrackingBlobMissing: 'A verified upstream file is missing from the cache; retry the install.',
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
        batchAllCurrent: '符合条件的插件未发现更新。',
        batchUpdated: '已更新',
        batchCurrent: '无更新',
        batchFailed: '失败',
        batchSkipped: '已跳过',
        batchSkippedDevelopmentLinks: '已跳过（开发链接）',
        batchDevelopmentLink: '一键更新会跳过开发链接。',
        addRepo: '登记仓库',
        addRepoTitle: '登记插件仓库',
        urlLabel: 'Git 地址或本地仓库路径',
        urlHint: '支持 HTTPS/SSH 地址，或本地 git 仓库的绝对路径。两种 Git 来源都安装所选分支的最新提交；已暂存、未暂存和未跟踪的工作区改动都不会进入安装包。',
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
        scanNoCheckout: '没有找到 git 工作区，请手动填写 Git 地址或本地仓库路径。',
        scanAddHttps: '使用 HTTPS 登记',
        scanRegisterLocal: '登记本地仓库',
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
        gitCaFile: 'Git CA 证书文件（可选）',
        gitCaFileHint: 'PEM 证书包，只传给安装器自己启动的 git/npm 子进程；不修改系统信任库或全局 git 配置。',
        httpsProxy: 'HTTPS 代理（可选）',
        httpsProxyHint: '只作用于安装器自己启动的 git/npm 子进程。',
        skipTlsVerify: '跳过安装器命令的 TLS 校验',
        skipTlsVerifyHint: '默认关闭。开启后仅安装器启动的 git/npm 进程接受任意证书，不影响本机其他程序。',
        skipTlsVerifyWarning: 'TLS 校验已关闭：安装器启动的 git/npm 流量可被中间人截获或篡改。网络恢复可信后请关闭。',
        installerTarball: '安装器安装源（可选）',
        installerTarballHint: '可填 .tgz 的 https 地址或本地绝对路径；留空则安装检查到的 Git 提交。',
        githubAuthFile: 'GitHub token：正在使用 token 文件 {reference}。发往 api.github.com 的请求按认证配额 5,000 次/小时计算。',
        githubAuthEnvironment: 'GitHub token：正在使用环境变量 {reference}。发往 api.github.com 的请求按认证配额 5,000 次/小时计算。',
        githubAuthInvalid: 'GitHub token：已配置的 token 未通过校验。发往 api.github.com 的请求仍按匿名配额 60 次/小时计算。',
        githubAuthAnonymous: 'GitHub token：未配置。发往 api.github.com 的请求按匿名配额 60 次/小时计算。可把 token 写入 $DSH_HOME/dk-dsh-installer/github-token，或设置 DSH_INSTALLER_GITHUB_TOKEN，将配额提升到 5,000 次/小时。',
        openSettings: '前往设置',
        reasonTlsCertificate: '证书链校验失败，常见原因是中间设备改写了 TLS。',
        tlsSettingsHint: '可在设置中指定 CA 文件或代理，或显式启用“跳过 TLS 校验”。',
        save: '保存',
        saving: '保存中…',
        saved: '设置已保存。',
        repos: '仓库',
        statUpdates: '可更新',
        statErrors: '错误',
        statMissing: '未安装',
        emptyTitle: '还没有登记仓库',
        emptyBody: '输入 Git 地址或本地仓库路径，或扫描已安装插件。',
        statusCurrent: '未发现更新',
        statusUpdateUnknown: '更新状态未知',
        statusRemoteAhead: '远端有更新',
        statusNotInstalled: '未安装',
        statusMissing: '克隆缓存不存在',
        statusLocalAhead: '本地分支有更新',
        statusArchiveAhead: '归档有更新',
        statusArchiveMissing: '归档缺失',
        statusError: '错误',
        branch: '分支',
        checked: '检查时间',
        never: '从未',
        installed: '已安装',
        version: '版本',
        commit: '提交',
        install: '安装',
        installing: '安装中…',
        developmentLink: '当前使用开发链接',
        switchInstall: '切换为打包安装',
        switchInstallTitle: '替换此开发链接？',
        switchInstallBody: '这会移除当前配置中的开发链接，并从已登记的来源安装软件包。源目录不会被删除。你可能需要完全退出并重新打开 DeepSeek Harness。',
        switchInstallUnverified: '当前配置中有软件包条目，但无法验证安装结果。重试可能会替换这个未完成安装的软件包。如果重试失败，请在「详情与管理」中卸载该软件包，再尝试安装。',
        switchRemovalRestart: '请完全退出并重新打开 DeepSeek Harness，让开发链接的移除生效。',
        switchRemovalFailed: '无法移除开发链接，未尝试安装软件包。',
        installRefreshFailed: '无法刷新仓库列表。请先手动刷新，再重试。',
        reasonDevelopmentLinkConfirmation: '开发链接已变化或尚未确认。重试前请查看仓库卡片。',
        reasonProfileResolution: '无法读取当前配置的锁文件。请修复锁文件后重试。',
        reasonSwitchInstallFailed: '开发链接已移除，但无法确认软件包是否安装成功。',
        reasonSwitchDependencyChanged: '当前配置的软件包来源已改变，重试没有覆盖它。请在 DeepSeek Harness › 插件中检查当前软件包。',
        reasonSwitchStopProfile: '链接的插件仍在运行，未尝试安装软件包。请在 DeepSeek Harness 的「插件」中为当前配置停用该插件，完全退出并重新打开 DeepSeek Harness，然后重试切换。',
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
        reasonMissingPath: '克隆缓存或本地路径不存在。',
        reasonNotDirectory: '该路径不是目录。',
        reasonNotGit: '该路径不是 git 仓库根目录。',
        reasonNotFile: '该路径不是文件。',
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
        reasonBranchMissing: '所选分支不存在。',
        reasonCloneMismatch: '缓存克隆指向另一个仓库。',
        reasonNotFile: '该路径不是文件。',
        reasonNoRemoteUrl: '这条记录没有 Git 地址，请用地址重新登记。',
        reasonNoLocalPath: '这条记录没有本地路径，请重新登记目录。',
        reasonArchiveMissing: '登记的归档文件不存在。',
        reasonReadFailed: '无法读取该文件。',
        reasonOperationError: '操作失败。',
        reasonBusy: '安装器已有其他操作在执行。',
        reasonTimeout: '命令超时。',
        reasonInstallerSourceFailed: '无法下载安装器安装源。',
        reasonInstallerSourceInvalid: '安装器安装源不是有效的插件包。',
        reasonInstallerSourceMissing: '安装器安装源不存在。',
        reasonUnknown: '操作失败。',
        sourceGit: '远端 git',
        sourceLocalGit: '本地 git',
        sourceTgz: '本地归档',
        updateMethod: '更新方式',
        methodGit: '远端分支',
        methodLocalGit: '本地分支',
        methodTgz: '本地归档',
        methodGitHint: '拉取远端分支后安装该提交。',
        methodLocalGitHint: '在临时快照中构建所选本地分支的最新提交，不读取工作区。',
        methodTgzHint: '比较归档摘要后直接安装该 .tgz。',
        path: '路径',
        dirtyCheck: '工作区有未提交改动；这些改动不会安装，只会安装所选分支的提交。',
        dirtyInstall: '本次旧安装包含工作区未提交改动。',
        archiveMissingNote: '登记的归档已缺失：',
        applicationApplied: '已生效',
        applicationRestart: '需要重启后生效',
        applicationOverridden: '已被覆盖',
        applicationFailed: '失败',
        activationDeferred: '已安装。这个插件的组合只能在启动时装载，重启后生效，无需重装。',
        activationUnsupported: '已安装。当前宿主不支持热挂载，重启后生效，无需重装。',
        activationFailed: '已安装。本次热挂载没有成功，重启后生效，无需重装。',
        activationStopped: '已安装。本次运行中的热挂载已失效，重启后生效，无需重装。',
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
        trackingTitle: '已安装插件 · 跟踪上游',
        trackingHint: '为通过本地 .tgz 安装的插件登记公开 GitHub 仓库。保存来源不联网；检查和安装都需要手动触发。',
        trackingUpdatesBadge: '个可更新',
        trackingEmpty: '当前 profile 中没有以本地 .tgz 直接安装的 dk-dsh-* 插件。',
        trackingSuggested: '包清单建议',
        trackingNoSuggestion: '归档中没有可用的 GitHub 仓库建议，请手动填写 owner/repo。',
        trackingRegisterTitle: '登记上游来源',
        trackingRepository: 'GitHub 仓库',
        trackingRepositoryHint: '仅支持公开 GitHub，格式为 owner/repo。包清单里的仓库只是建议。',
        trackingBranch: '分支',
        trackingSaveSource: '保存上游',
        trackingSavingSource: '保存中…',
        trackingChangeSource: '更改上游',
        trackingCheckUpstream: '检查上游',
        trackingCheckingUpstream: '检查中…',
        trackingInstall: '安装确认的提交',
        trackingInstalling: '安装中…',
        trackingStatusSameVersionUnverified: '版本相同，安装来源未核实',
        trackingStatusSameCommit: '已核实：同一提交',
        trackingStatusSameVersionDifferentCommit: '版本相同，提交不同',
        trackingStatusUpdateAvailable: '上游版本更高',
        trackingStatusUpstreamOlder: '上游版本更低，不提供降级',
        trackingStatusCheckError: '上游检查失败',
        trackingStatusRateLimited: 'GitHub 限流',
        trackingStatusLocalSourceChanged: '本地包已变化，请重新登记或检查',
        trackingStatusNotInstalled: '已不是本地 .tgz 安装',
        trackingStatusNotChecked: '尚未检查',
        trackingInstalledVersion: '已安装',
        trackingUpstreamVersion: '上游',
        trackingCommit: '提交',
        trackingRateLimitReset: '恢复时间',
        trackingSourceAdded: '上游来源已保存。',
        trackingCheckFailed: '上游检查失败。',
        trackingInstallTitle: '安装这个已确认的提交？',
        trackingInstallConfirmHint: '只会安装这个完整提交，不会重新解析分支。',
        trackingConfirmInstall: '安装该提交',
        trackingSaved: '新包已保存',
        trackingNotSaved: '新包未保存',
        trackingEffectiveApplied: '已生效',
        trackingEffectiveRestart: '已保存，完全退出并重新打开 DeepSeek Harness 后生效。',
        trackingEffectiveFailed: '没有生效',
        trackingInstallFailed: '确认的提交没有安装成功。',
        trackingEnabled: '已启用',
        trackingDisabled: '未启用',
        reasonTrackingNotRegistered: '请先登记这个插件的上游来源。',
        reasonTrackingNotInstalled: '当前 profile 已不再以本地 .tgz 直接安装该插件。',
        reasonTrackingCheckRequired: '请重新检查上游并确认当前提交后再安装。',
        reasonTrackingLocalChanged: '本地安装包在登记或检查后发生变化，请重新登记或检查。',
        reasonTrackingManifestMismatch: '上游包与登记的插件名或版本不一致。',
        reasonTrackingEntryMissing: '上游提交缺少声明的包入口文件。',
        reasonTrackingBundleInvalid: '上游提交缺少声明的 bundle patch 文件。',
        reasonTrackingNetwork: '访问 api.github.com 失败。',
        reasonTrackingTimeout: '访问 api.github.com 超时。',
        reasonTrackingHttp: 'GitHub 拒绝了请求。',
        reasonTrackingRateLimited: 'GitHub 限流，请在显示的时间后重试。',
        reasonRateLimited: 'GitHub 限流，请在显示的时间后重试。',
        reasonTrackingTooLarge: '上游仓库对首版来说过大。',
        reasonTrackingTreeTruncated: 'GitHub 截断了上游文件树，该仓库过大。',
        reasonTrackingSymlink: '上游提交包含符号链接，首版不支持。',
        reasonTrackingSubmodule: '上游提交包含子模块，首版不支持。',
        reasonTrackingPathInvalid: '上游提交包含不安全的文件路径。',
        reasonTrackingTreeInvalid: '无法校验上游提交的文件树。',
        reasonTrackingChecksum: '上游文件与提交校验和不一致。',
        reasonTrackingInvalidResponse: 'GitHub 返回了意外的响应。',
        reasonTrackingVersionInvalid: '上游或本地包版本不是有效的 SemVer。',
        reasonTrackingBlobMissing: '缓存中缺少已验证的上游文件，请重试安装。',
        working: '处理中…',
      },
    }

    const CSS = `
      .dki-page { height: 100%; min-height: 0; display: flex; flex-direction: column; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); }
      .dki-header { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 6px 16px; padding: 20px 24px 14px; border-bottom: 1px solid var(--dsw-alias-border-l2); }
      .dki-heading h1 { margin: 0; font-size: 20px; line-height: 1.3; font-weight: 600; }
      .dki-heading { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; min-width: 0; }
      .dki-header-actions, .dki-update-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .dki-header-actions { justify-content: flex-end; }
      .dki-header-meta { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 3px; min-width: 0; }
      .dki-installer-status { min-height: 1.5em; overflow-wrap: anywhere; white-space: pre-wrap; }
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
      .dki-collapse { border-top: 1px solid var(--dsw-alias-border-l2); margin-top: 24px; }
      .dki-collapse > summary { list-style: none; cursor: pointer; user-select: none; }
      .dki-collapse > summary::-webkit-details-marker { display: none; }
      .dki-collapse-summary h2 { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 8px; }
      .dki-collapse-summary:hover h2 { color: var(--dsw-alias-brand-primary); }
      .dki-collapse-badge { font-weight: 500; }
      .dki-collapse-chevron { display: inline-block; width: 18px; text-align: center; color: var(--dsw-alias-label-secondary); transition: transform 150ms ease; }
      .dki-collapse[open] .dki-collapse-chevron { transform: rotate(90deg); }

      .dki-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
      .dki-form-grid .dki-field-wide { grid-column: 1 / -1; }
      .dki-field { display: flex; flex-direction: column; gap: 5px; }
      .dki-field label { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
      .dki-field small { font-size: 11px; line-height: 1.45; color: var(--dsw-alias-label-tertiary); }
      .dki-check { display: flex; align-items: center; gap: 8px; font-size: 13px; }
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
      .dki-badge-busy { gap: 6px; }
      .dki-badge-method { color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); gap: 6px; }
      .dki-method-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
      .dki-method-dot-git { background: var(--dsw-alias-brand-primary); }
      .dki-method-dot-local-git { background: var(--dsw-alias-state-warn-primary); }
      .dki-method-dot-tgz { background: var(--dsw-alias-state-success-primary); }
      .dki-spinner { flex: none; width: 11px; height: 11px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: dki-spin 700ms linear infinite; }
      @keyframes dki-spin { to { transform: rotate(360deg); } }
      @media (prefers-reduced-motion: reduce) { .dki-spinner { animation: none; } }
      .dki-details { margin-top: 8px; font-size: 14px; }
      .dki-details summary { width: fit-content; cursor: pointer; color: var(--dsw-alias-label-secondary); }
      .dki-details dl { display: grid; grid-template-columns: fit-content(40%) minmax(0, 1fr); gap: 6px 16px; line-height: 1.5; overflow-wrap: anywhere; }
      .dki-details dt { color: var(--dsw-alias-label-secondary); }
      .dki-details dd { margin: 0; }
      .dki-note { margin-top: 9px; border-radius: 8px; padding: 7px 10px; font-size: 14px; line-height: 1.5; overflow-wrap: anywhere; }
      .dki-note-warn { color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); }
      .dki-note-error { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); white-space: pre-wrap; }
      .dki-note .dki-btn { margin-left: 8px; }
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
      .dki-dialog { box-sizing: border-box; width: min(460px, calc(100% - 40px)); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); box-shadow: 0 18px 60px rgba(0, 0, 0, 0.28); padding: 20px; }
      .dki-dialog::backdrop { background: rgba(0, 0, 0, 0.36); }
      .dki-dialog h2 { margin: 0 0 8px; font-size: 16px; }
      .dki-dialog p { margin: 0; font-size: 13px; line-height: 1.6; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; overflow-wrap: anywhere; }
      .dki-dialog-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 18px; }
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
      'update-unknown': { key: 'statusUpdateUnknown', tone: 'warn' },
      'not-installed': { key: 'statusNotInstalled', tone: 'muted' },
      missing: { key: 'statusMissing', tone: 'warn' },
      'archive-missing': { key: 'statusArchiveMissing', tone: 'warn' },
      error: { key: 'statusError', tone: 'danger' },
    }

    // Each source updates differently; name the method instead of showing one
    // generic "update" label for remote branches, local branches and archives.
    const UPDATE_METHODS = {
      git: { key: 'methodGit', hint: 'methodGitHint', dot: 'git' },
      'local-git': { key: 'methodLocalGit', hint: 'methodLocalGitHint', dot: 'local-git' },
      tgz: { key: 'methodTgz', hint: 'methodTgzHint', dot: 'tgz' },
    }
    const AHEAD_STATUS = {
      git: 'statusRemoteAhead',
      'local-git': 'statusLocalAhead',
      tgz: 'statusArchiveAhead',
    }

    function reasonKey(reason) {
      if (typeof reason !== 'string' || reason.length === 0) return undefined
      return `reason${reason.split(/[-_]/).filter(Boolean).map((part) => part[0].toUpperCase() + part.slice(1)).join('')}`
    }

    function reasonLabel(reason, tr) {
      const key = reasonKey(reason)
      if (key === undefined) return undefined
      const text = tr(key)
      return text === key ? undefined : text
    }

    function Field({ label, hint, wide, htmlFor, children }) {
      return h('div', { className: `dki-field${wide ? ' dki-field-wide' : ''}` },
        label !== undefined ? h('label', htmlFor ? { htmlFor } : null, label) : null,
        children,
        hint !== undefined ? h('small', null, hint) : null)
    }

    function StableLabel({ current, alternate }) {
      return h('span', { className: 'dki-label-stack' },
        h('span', { className: 'dki-label-stack-line' }, current),
        h('span', { className: 'dki-label-stack-line dki-label-stack-reserve', 'aria-hidden': 'true' }, alternate))
    }

    function formatDate(value, tr) {
      if (typeof value !== 'string' || value.length === 0) return tr('never')
      const time = Date.parse(value)
      return Number.isNaN(time) ? value : new Date(time).toLocaleString()
    }

    function shortCommit(value) {
      return typeof value === 'string' ? value.slice(0, 8) : '—'
    }

    // Why the page asks for a restart: the recorded install fact, narrowed by
    // this run's activation attempt when there was one.
    function activationNoteKey(activation) {
      if (activation === undefined) return 'installedPending'
      if (activation.kind === 'deferred') return 'activationDeferred'
      if (activation.kind === 'unsupported') return 'activationUnsupported'
      if (activation.reason === 'mount-stopped') return 'activationStopped'
      return 'activationFailed'
    }

    function applicationText(tr, application) {
      if (application === 'applied') return tr('applicationApplied')
      if (application === 'restart-required') return tr('applicationRestart')
      if (application === 'overridden') return tr('applicationOverridden')
      if (application === 'failed') return tr('applicationFailed')
      return typeof application === 'string' ? application : undefined
    }

    function StatusBadge({ repo, tr }) {
      const meta = STATUS_META[repo.status] ?? { key: 'statusError', tone: 'danger' }
      return h('span', { className: `dki-badge dki-badge-${meta.tone}` }, tr(meta.key))
    }

    const TRACKING_STATUS_META = {
      'not-checked': { key: 'trackingStatusNotChecked', tone: 'muted' },
      'same-version-unverified': { key: 'trackingStatusSameVersionUnverified', tone: 'muted' },
      'same-commit': { key: 'trackingStatusSameCommit', tone: 'update' },
      'same-version-different-commit': { key: 'trackingStatusSameVersionDifferentCommit', tone: 'warn' },
      'update-available': { key: 'trackingStatusUpdateAvailable', tone: 'update' },
      'upstream-older': { key: 'trackingStatusUpstreamOlder', tone: 'muted' },
      'check-error': { key: 'trackingStatusCheckError', tone: 'danger' },
      'rate-limited': { key: 'trackingStatusRateLimited', tone: 'warn' },
      'local-source-changed': { key: 'trackingStatusLocalSourceChanged', tone: 'warn' },
      'not-installed': { key: 'trackingStatusNotInstalled', tone: 'danger' },
    }

    function trackingMeta(item) {
      const status = item?.tracking?.lastCheck?.status ?? 'not-checked'
      return TRACKING_STATUS_META[status] ?? TRACKING_STATUS_META['check-error']
    }

    function BatchStatus({ result, running, tr, reasonText }) {
      if (running) return h('div', { role: 'status', className: 'dki-notice dki-notice-info' }, tr('batchRunning'))
      if (result === null) return null
      if (result.error) return h('div', { role: 'status', className: 'dki-notice dki-notice-error' }, result.error)
      const { updated, failed, current, skipped, skippedDevelopmentLinks = [] } = result
      const developmentLinkSkips = new Set(skippedDevelopmentLinks)
      const otherSkips = skipped.filter((name) => !developmentLinkSkips.has(name))
      const restartCount = updated.filter((item) => item.application === 'restart-required').length
      const counts = [
        ['batchUpdated', updated.length], ['batchCurrent', current], ['batchFailed', failed.length],
        ['applicationRestart', restartCount],
        ['applicationOverridden', updated.filter((item) => item.application === 'overridden').length],
      ]
      const summary = updated.length || failed.length
        ? counts.filter(([, count]) => count > 0).map(([key, count]) => `${tr(key)}: ${count}`).join(' · ')
        : tr(current > 0 ? 'batchAllCurrent' : 'batchNoEligible')
      // Only spell out the method when a batch actually mixed sources.
      const methods = new Map()
      for (const item of updated) {
        const source = UPDATE_METHODS[item.source] === undefined ? 'git' : item.source
        methods.set(source, (methods.get(source) ?? 0) + 1)
      }
      const methodSummary = methods.size > 1
        ? [...methods].map(([source, count]) => `${tr(UPDATE_METHODS[source].key)}: ${count}`).join(' · ')
        : undefined
      return h('div', { role: 'status', className: `dki-notice dki-notice-${failed.length ? 'error' : 'info'}` },
        h('div', null, methodSummary === undefined ? summary : `${summary} · ${methodSummary}`),
        restartCount > 0 ? h('div', null, tr('restartBatchHint')) : null,
        failed.map(({ packageName, reason, detail, source }) => {
          const method = UPDATE_METHODS[source]
          const label = method === undefined ? packageName : `${packageName} (${tr(method.key)})`
          return h('div', { key: packageName },
            `${label}: ${reasonText(reason)}`, detail ? `\n${detail}` : null)
        }),
        skippedDevelopmentLinks.length > 0
          ? h('div', null, `${tr('batchSkippedDevelopmentLinks')}: ${skippedDevelopmentLinks.join(', ')}`) : null,
        otherSkips.length > 0 ? h('div', null, `${tr('batchSkipped')}: ${otherSkips.join(', ')}`) : null)
    }

    function developmentLinkOf(repo) {
      return typeof repo.developmentLink === 'string' && repo.developmentLink.length > 0 ? repo.developmentLink : undefined
    }

    function switchFailureOf(repo) {
      return developmentLinkOf(repo) === undefined ? repo.switchFailure : undefined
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
      onOpenSettings,
    }) {
      const source = repo.source === 'local-git' || repo.source === 'tgz' ? repo.source : 'git'
      const sourceKey = source === 'local-git' ? 'sourceLocalGit' : source === 'tgz' ? 'sourceTgz' : 'sourceGit'
      const method = UPDATE_METHODS[source] ?? UPDATE_METHODS.git
      const developmentLink = developmentLinkOf(repo)
      const switchFailure = switchFailureOf(repo)
      const status = typeof repo.status === 'string' ? repo.status : 'not-installed'
      const meta = busy ? { tone: 'update' } : switchFailure ? STATUS_META.error : STATUS_META[status] ?? STATUS_META.error
      // The update label names the method: remote commit, local branch or archive digest.
      const statusKey = busy ? 'working' : !switchFailure && status === 'update-available' ? AHEAD_STATUS[source] : meta.key
      const installed = repo.installed === true
      const version = repo.packageVersion ?? repo.installedVersion
      const lastInstall = switchFailure ? undefined : repo.lastInstall
      const lastCheck = repo.lastCheck
      const restartPending = !switchFailure && repo.restartPending === true
      const activation = repo.activation
      const hasUpdate = repo.flags?.hasUpdate === true
      const canInstall = Boolean(switchFailure) || repo.flags?.canInstall !== false
      const dirty = source === 'local-git' && repo.dirty === true
      const installedDirty = source === 'local-git' && lastInstall?.dirty === true
      const installLabel = busy ? tr('working')
        : developmentLink !== undefined ? tr('switchInstall')
          : switchFailure ? tr('retry')
            : hasUpdate ? tr('update')
              : installed ? tr('reinstall') : tr('install')
      const certificateFailure = repo.error === 'tls-certificate'

      const rows = []
      const push = (label, value) => {
        if (value === undefined || value === null || value === '') return
        rows.push(h('dt', null, label), h('dd', null, String(value)))
      }
      push(tr('source'), tr(sourceKey))
      push(tr('updateMethod'), tr(method.hint))
      if (typeof repo.url === 'string' && repo.url.length > 0) push(tr('remote'), repo.url)
      if (typeof repo.path === 'string' && repo.path.length > 0) push(tr('path'), repo.path)
      if (source === 'git' || source === 'local-git') {
        if (typeof repo.branch === 'string' && repo.branch.length > 0) push(tr('branch'), repo.branch)
      }
      if (source === 'git' && typeof repo.dir === 'string' && repo.dir.length > 0) push(tr('checkoutRoot'), repo.dir)
      if (typeof repo.buildCommand === 'string' && repo.buildCommand.length > 0) push(tr('buildCommand'), repo.buildCommand)
      push(tr('lastCheck'), formatDate(lastCheck?.at, tr))
      if (lastInstall !== undefined) {
        const parts = [`v${lastInstall.version}`, formatDate(lastInstall.at, tr)]
        if (typeof lastInstall.commit === 'string' && lastInstall.commit.length > 0) parts.push(shortCommit(lastInstall.commit))
        const effectiveApplication = activation?.kind === 'live' ? 'applied' : lastInstall.application
        if (effectiveApplication === 'restart-required') {
          parts.push(tr('lastRestart'))
          if (typeof lastInstall.restartReason === 'string') parts.push(lastInstall.restartReason)
        } else if (typeof effectiveApplication === 'string') {
          const text = applicationText(tr, effectiveApplication)
          if (text !== undefined) parts.push(text)
        }
        push(tr('lastInstall'), parts.filter(Boolean).join(' · '))
        if (typeof lastInstall.commit === 'string' && lastInstall.commit.length > 0) push(tr('commit'), lastInstall.commit)
        if (typeof lastInstall.tarball === 'string') push(tr('archive'), lastInstall.tarball)
      }

      const notes = []
      if (developmentLink !== undefined) {
        notes.push(h('div', { key: 'development-link', className: 'dki-note dki-note-warn' },
          h('div', null, `${tr('developmentLink')}: `, h('code', null, developmentLink)),
          h('div', null, tr('batchDevelopmentLink'))))
      }
      if (switchFailure) {
        notes.push(h('div', { key: 'switch-failed', className: 'dki-note dki-note-error' },
          tr('reasonSwitchInstallFailed'),
          installed ? h('div', null, tr('switchInstallUnverified')) : null,
          switchFailure.detail ? h('div', null, switchFailure.detail) : null))
        if (switchFailure.restartPending === true) {
          notes.push(h('div', { key: 'switch-removal-restart', className: 'dki-note dki-note-warn' }, tr('switchRemovalRestart')))
        }
      }
      if (status === 'archive-missing') {
        notes.push(h('div', { className: 'dki-note dki-note-warn' },
          `${tr('archiveMissingNote')} ${repo.errorDetail ?? ''}`.trim()))
      }
      if (dirty) notes.push(h('div', { className: 'dki-note dki-note-warn' }, tr('dirtyCheck')))
      if (installedDirty) notes.push(h('div', { className: 'dki-note dki-note-warn' }, tr('dirtyInstall')))
      if (restartPending) {
        notes.push(h('div', { className: 'dki-note dki-note-warn' }, tr(activationNoteKey(activation))))
        if (activation?.kind === 'failed' && typeof activation.detail === 'string' && activation.detail.length > 0) {
          notes.push(h('div', { className: 'dki-note dki-note-error' }, activation.detail))
        }
      }
      if (!switchFailure && developmentLink === undefined && installed && repo.batchEligible === false && repo.packageName !== ID && canInstall) {
        notes.push(h('div', { className: 'dki-note dki-muted' }, tr('batchUntracked')))
      }
      if (repo.fetchError !== undefined) {
        notes.push(h('div', { className: 'dki-note dki-note-error' }, `${tr('error')}: ${repo.fetchError}`))
      }
      if (certificateFailure) {
        notes.push(h('div', { className: 'dki-note dki-note-error' },
          `${tr('reasonTlsCertificate')} ${tr('tlsSettingsHint')}`,
          h('button', { type: 'button', className: 'dki-btn dki-btn-ghost', onClick: onOpenSettings }, tr('openSettings')),
          repo.errorDetail !== undefined ? h('div', null, repo.errorDetail) : null))
      } else if (repo.error !== undefined) {
        notes.push(h('div', { className: 'dki-note dki-note-error' },
          `${tr('error')}: ${reasonText(repo.error)}`,
          repo.errorDetail !== undefined ? h('div', null, repo.errorDetail) : null))
      } else if (typeof lastCheck?.error === 'string' && lastCheck.error.length > 0) {
        notes.push(h('div', { className: 'dki-note dki-note-error' }, lastCheck.error))
      }

      return h('article', { className: 'dki-card', 'aria-busy': busy },
        h('div', { className: 'dki-card-head' },
          h('div', { className: 'dki-card-title' },
            h('span', { className: 'dki-package' }, repo.packageName),
            version ? h('span', { className: 'dki-version' }, `v${version}`) : null,
            h('span', { className: `dki-badge dki-badge-${meta.tone}${busy ? ' dki-badge-busy' : ''}`, role: busy ? 'status' : undefined },
              busy ? h('span', { className: 'dki-spinner', 'aria-hidden': 'true' }) : null,
              tr(statusKey)),
            h('span', { className: 'dki-badge dki-badge-method', title: tr(method.hint) },
              h('span', { className: `dki-method-dot dki-method-dot-${method.dot}`, 'aria-hidden': 'true' }),
              tr(method.key))),
          h('button', {
            type: 'button',
            className: restartPending && !hasUpdate ? 'dki-btn' : 'dki-btn dki-btn-primary',
            disabled: busy || updatingAll || !canInstall,
            onClick: onInstall,
          }, installLabel)),
        notes.length > 0 ? h('div', null, notes) : null,
        h('details', { className: 'dki-details' },
          h('summary', null, tr('details')),
          h('dl', null, rows),
          h('div', { className: 'dki-actions' },
            installed ? h('button', {
              type: 'button', className: 'dki-btn dki-btn-danger', disabled: busy || updatingAll, onClick: onUninstall,
            }, tr('uninstall')) : null,
            h('button', {
              type: 'button', className: 'dki-btn', disabled: busy || updatingAll, onClick: onRemove,
            }, tr('remove')))))
    }

    function ConfirmDialog({ tr, state, onCancel, onConfirm }) {
      const dialogRef = useRef(null)
      const cancelRef = useRef(null)
      const titleId = useId()
      const descriptionId = useId()
      useLayoutEffect(() => {
        const dialog = dialogRef.current
        if (dialog === null) return undefined
        dialog.showModal()
        cancelRef.current?.focus()
        // Close before detaching the modal so the browser restores focus.
        return () => dialog.close()
      }, [])
      return h('dialog', {
        ref: dialogRef, className: 'dki-dialog', role: 'dialog', 'aria-modal': 'true',
        'aria-labelledby': titleId, 'aria-describedby': descriptionId,
        onCancel: (event) => { event.preventDefault(); onCancel() },
      },
      h('h2', { id: titleId }, state.title),
      h('p', { id: descriptionId }, state.body),
      h('div', { className: 'dki-dialog-actions' },
        h('button', { ref: cancelRef, type: 'button', className: 'dki-btn dki-btn-ghost', onClick: onCancel }, tr('cancel')),
        h('button', { type: 'button', className: `dki-btn ${state.danger ? 'dki-btn-danger' : 'dki-btn-primary'}`, onClick: onConfirm }, state.label)))
    }

    function TrackingCard({
      item, tr, form, busy, saving, checking, installing,
      onOpenForm, onOpenSettings, onCheck, onInstall, onCancel, onSubmit, setForm,
    }) {
      const tracking = item.tracking
      const check = tracking?.lastCheck
      const meta = trackingMeta(item)
      const source = tracking === undefined
        ? (item.suggestedRepository
            ? `${tr('trackingSuggested')}: ${item.suggestedRepository}`
            : tr('trackingNoSuggestion'))
        : `${tracking.repository}@${tracking.branch}`
      const formOpen = form !== null
      const detail = []
      if (check !== undefined) {
        if (check.status === 'update-available') {
          detail.push(h('div', { key: 'version' },
            `${tr('trackingInstalledVersion')}: v${item.version} → ${tr('trackingUpstreamVersion')}: v${check.version}`))
        } else if (typeof check.sha === 'string' && typeof check.version === 'string') {
          detail.push(h('div', { key: 'version' },
            `${tr('trackingUpstreamVersion')}: v${check.version} · ${tr('trackingCommit')}: `,
            h('code', null, check.sha)))
        }
        if (typeof check.error === 'string' && check.error.length > 0) {
          detail.push(h('div', { key: 'error', className: 'dki-note dki-note-error' }, check.error))
        }
        if (typeof check.rateLimitReset === 'string') {
          detail.push(h('div', { key: 'reset', className: 'dki-note dki-note-warn' },
            `${tr('trackingRateLimitReset')}: ${check.rateLimitReset}`))
        }
        if (check.status === 'rate-limited') {
          detail.push(h('button', { key: 'settings', type: 'button', className: 'dki-btn dki-btn-ghost', onClick: onOpenSettings }, tr('openSettings')))
        }
      }
      if (tracking?.candidate !== undefined) {
        detail.push(h('div', { key: 'candidate' },
          `${tr('trackingCommit')}: `, h('code', null, tracking.candidate.sha)))
      }
      if (tracking?.lastInstall !== undefined) {
        const last = tracking.lastInstall
        const outcome = last.application === 'restart-required' ? tr('applicationRestart')
          : last.application === 'failed' ? tr('applicationFailed')
            : last.application === 'applied' ? tr('applicationApplied') : undefined
        detail.push(h('div', { key: 'last-install', className: 'dki-muted' },
          `${tr('lastInstall')}: v${last.version} · ${shortCommit(last.sha)}`,
          outcome === undefined ? '' : ` · ${outcome}`))
      }
      if (tracking?.restartPending === true) {
        detail.push(h('div', { key: 'restart', className: 'dki-note dki-note-warn' }, tr('installedPending')))
      }
      return h('article', { className: 'dki-card' },
        h('div', { className: 'dki-card-head' },
          h('div', { className: 'dki-card-title' },
            h('span', { className: 'dki-package' }, item.packageName),
            h('span', { className: 'dki-version' }, `v${item.version}`),
            h('span', { className: `dki-badge dki-badge-${meta.tone}` }, tr(meta.key)),
            h('span', { className: 'dki-badge dki-badge-method' },
              item.enabled ? tr('trackingEnabled') : tr('trackingDisabled'))),
          h('div', { className: 'dki-actions' },
            tracking === undefined ? null : h('button', {
              type: 'button', className: 'dki-btn', disabled: busy,
              onClick: () => onCheck(item.packageName),
            }, checking ? tr('trackingCheckingUpstream') : tr('trackingCheckUpstream')),
            tracking?.candidate === undefined ? null : h('button', {
              type: 'button', className: 'dki-btn dki-btn-primary', disabled: busy, onClick: () => onInstall(item),
            }, installing ? tr('trackingInstalling') : tr('trackingInstall')),
            h('button', {
              type: 'button', className: 'dki-btn dki-btn-ghost', disabled: busy, onClick: () => onOpenForm(item),
            }, tracking === undefined ? tr('trackingSaveSource') : tr('trackingChangeSource')))),
        h('div', { className: 'dki-muted' }, source),
        detail.length > 0 ? h('div', null, detail) : null,
        formOpen ? h('form', { className: 'dki-tracking-form', onSubmit },
          h('div', { className: 'dki-form-grid' },
            h(Field, { label: tr('trackingRepository'), hint: tr('trackingRepositoryHint'), wide: true },
              h('input', {
                className: 'dki-input', required: true, value: form.repository,
                placeholder: 'owner/repo',
                onChange: (event) => setForm((current) => ({ ...current, repository: event.target.value })),
              })),
            h(Field, { label: tr('trackingBranch') },
              h('input', {
                className: 'dki-input', value: form.branch,
                onChange: (event) => setForm((current) => ({ ...current, branch: event.target.value })),
              }))),
          h('div', { className: 'dki-form-actions' },
            h('button', { type: 'submit', className: 'dki-btn dki-btn-primary', disabled: busy },
              saving ? tr('trackingSavingSource') : tr('trackingSaveSource')),
            h('button', { type: 'button', className: 'dki-btn dki-btn-ghost', onClick: onCancel }, tr('cancel'))))
          : null)
    }

    function InstallerPanel({ tr }) {
      const [data, setData] = useState(null)
      const [loading, setLoading] = useState(true)
      const [pageError, setPageError] = useState(null)
      const [checking, setChecking] = useState(false)
      const [checkingInstaller, setCheckingInstaller] = useState(false)
      const [updatingAll, setUpdatingAll] = useState(false)
      const [updatingInstaller, setUpdatingInstaller] = useState(false)
      const [installerError, setInstallerError] = useState(null)
      const [notice, setNotice] = useState(null)
      const [formOpen, setFormOpen] = useState(false)
      const [settingsOpen, setSettingsOpen] = useState(false)
      const [settingsDraft, setSettingsDraft] = useState(null)
      const [scanRootsText, setScanRootsText] = useState('')
      const [urlValue, setUrlValue] = useState('')
      const [branchValue, setBranchValue] = useState('main')
      const [buildChoice, setBuildChoice] = useState('')
      const [customBuild, setCustomBuild] = useState('')
      const [formError, setFormError] = useState(null)
      const [registeringKey, setRegisteringKey] = useState(null)
      const [scanning, setScanning] = useState(false)
      const [suggestions, setSuggestions] = useState(null)
      const [busyIds, setBusyIds] = useState(() => new Set())
      const [savingSettings, setSavingSettings] = useState(false)
      const [confirm, setConfirm] = useState(null)
      const [batchResult, setBatchResult] = useState(null)
      const [tracking, setTracking] = useState(null)
      const [trackingForm, setTrackingForm] = useState(null)
      const [trackingBusy, setTrackingBusy] = useState(null)
      const [trackingResult, setTrackingResult] = useState(null)

      const checkingRef = useRef(false)
      const updatingInstallerRef = useRef(false)
      const updatingAllRef = useRef(false)
      const busyIdsRef = useRef(busyIds)
      const busyRef = useRef(null)
      const autoStarted = useRef(false)
      const lastAutoCheckAt = useRef(0)
      const noticeTimer = useRef(null)
      const buildFieldId = 'dki-build-command'

      const notify = useCallback((text, tone = 'success') => {
        setNotice({ text, tone })
        if (noticeTimer.current !== null) clearTimeout(noticeTimer.current)
        noticeTimer.current = setTimeout(() => setNotice(null), 6000)
      }, [])

      useEffect(() => () => {
        if (noticeTimer.current !== null) clearTimeout(noticeTimer.current)
      }, [])

      const post = useCallback(async (name, body) => {
        let response
        try {
          response = await fetch(`${BASE}/${name}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-dk-dsh-installer': '1' },
            body: JSON.stringify(body ?? {}),
          })
        } catch (error) {
          throw new Error(error instanceof Error ? error.message : String(error))
        }
        const payload = await response.json().catch(() => null)
        if (response.ok && payload?.ok === true) return payload
        const reason = typeof payload?.reason === 'string' ? payload.reason : undefined
        const message = reasonLabel(reason, tr) ?? tr('requestFailed')
        const detail = typeof payload?.detail === 'string' ? payload.detail.trim() : ''
        const error = new Error(detail.length > 0 ? `${message}\n${detail}` : message)
        error.reason = reason
        error.detail = detail
        throw error
      }, [tr])

      const acceptData = useCallback((next) => {
        setData(next)
        setSettingsDraft({ ...next.settings })
        setScanRootsText((next.settings?.scanRoots ?? []).join('\n'))
      }, [])

      const load = useCallback(async () => {
        setLoading(true)
        setPageError(null)
        try {
          acceptData(await post('list'))
          // Tracking is an independent view; an unavailable route must not hide
          // the repository page.
          setTracking(await post('tracking/list').catch(() => null))
        } catch (error) {
          setPageError(error instanceof Error ? error.message : String(error))
        } finally {
          setLoading(false)
        }
      }, [acceptData, post])

      useEffect(() => { void load() }, [load])

      const reloadAfter = useCallback(async () => {
        acceptData(await post('list'))
      }, [acceptData, post])

      const repos = Array.isArray(data?.repos) ? data.repos : []
      const hasRegisteredRepos = repos.length > 0
      const reasonText = useCallback((value) => {
        const reason = typeof value === 'string' ? value : value?.error
        return reasonLabel(reason, tr) ?? tr('reasonUnknown')
      }, [tr])

      const runCheck = useCallback(async (scope) => {
        if (checkingRef.current) return
        const checkRepos = (scope === 'repos' || scope === 'both' || scope === 'automatic') && hasRegisteredRepos
        const checkSelf = scope === 'installer' || scope === 'both' || scope === 'automatic'
        if (!checkRepos && !checkSelf) return
        checkingRef.current = true
        if (scope === 'automatic') autoStarted.current = true
        setChecking(checkRepos)
        setCheckingInstaller(checkSelf)
        try {
          await Promise.all([
            checkRepos ? post('check').then((result) => {
              setData((current) => (current === null ? current : { ...current, repos: result.repos ?? current.repos }))
            }).catch((error) => notify(error instanceof Error ? error.message : String(error), 'error')) : null,
            checkSelf ? post('check-installer').then((result) => {
              setData((current) => (current === null ? current : { ...current, installer: result.installer }))
            }).catch((error) => setData((current) => ({
              ...current,
              installer: {
                version: current?.installer?.version,
                lastUpdate: current?.installer?.lastUpdate,
                status: 'check-error',
                reason: error?.reason,
                detail: error instanceof Error ? error.message : String(error),
              },
            }))) : null,
          ])
          if (checkRepos) notify(tr('toastChecked'), 'info')
          lastAutoCheckAt.current = Date.now()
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
        const address = urlValue.trim()
        if (address.length === 0) {
          setFormError(tr('urlLabel'))
          return
        }
        const buildCommand = buildChoice === 'custom' ? customBuild.trim() : buildChoice
        if (buildChoice === 'custom' && !buildCommand) return
        const branch = branchValue.trim() || undefined
        // The branch field applies to remote and local git sources alike. A
        // local source is a repository path, never a .tgz archive.
        const local = /^(?:\/|~\/|[A-Za-z]:[\\/])/.test(address)
        void register(local ? { path: address, branch, buildCommand } : { url: address, branch, buildCommand })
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
              skipTlsVerify: settingsDraft.skipTlsVerify === true,
              gitCaFile: typeof settingsDraft.gitCaFile === 'string' ? settingsDraft.gitCaFile.trim() : '',
              httpsProxy: typeof settingsDraft.httpsProxy === 'string' ? settingsDraft.httpsProxy.trim() : '',
              installerTarball: typeof settingsDraft.installerTarball === 'string' ? settingsDraft.installerTarball.trim() : '',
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

      // Several cards may queue at once; a Set keeps every card's state and the
      // global busy gate accurate while the server serializes the actual work.
      const beginBusy = useCallback((id) => {
        if (busyIdsRef.current.has(id)) return false
        const next = new Set(busyIdsRef.current)
        next.add(id)
        busyIdsRef.current = next
        setBusyIds(next)
        return true
      }, [])

      const endBusy = useCallback((id) => {
        if (!busyIdsRef.current.has(id)) return
        const next = new Set(busyIdsRef.current)
        next.delete(id)
        busyIdsRef.current = next
        setBusyIds(next)
      }, [])

      const install = useCallback(async (repo, replaceDevelopmentLink) => {
        if (updatingInstallerRef.current || updatingAllRef.current) return
        if (!beginBusy(repo.id)) return
        setNotice(null)
        try {
          const result = await post('install', { id: repo.id, replaceDevelopmentLink })
          if (result.repo?.id === repo.id) {
            setData((current) => current === null ? current : {
              ...current, repos: current.repos.map((entry) => entry.id === repo.id ? result.repo : entry),
            })
          }
          const application = result?.result?.application
          const message = tr(application === 'restart-required' ? 'installedPending' : 'toastInstalled')
          const refreshWarning = await reloadAfter().then(() => '', () => `\n${tr('installRefreshFailed')}`)
          notify(`${message}${refreshWarning}`, application === 'restart-required' || refreshWarning ? 'info' : undefined)
        } catch (error) {
          const message = replaceDevelopmentLink !== undefined && error?.reason === 'uninstall-failed'
            ? [tr('switchRemovalFailed'), error.detail].filter(Boolean).join('\n')
            : error instanceof Error ? error.message : String(error)
          // The profile may have changed even though the install request failed.
          // Keep its error visible if the follow-up list request also fails.
          const refreshWarning = await reloadAfter().then(() => '', () => `\n${tr('installRefreshFailed')}`)
          notify(`${message}${refreshWarning}`, 'error')
        } finally {
          endBusy(repo.id)
        }
      }, [beginBusy, endBusy, notify, post, reloadAfter, tr])

      const uninstall = useCallback(async (repo) => {
        if (updatingInstallerRef.current || updatingAllRef.current) return
        if (!beginBusy(repo.id)) return
        setNotice(null)
        try {
          await post('uninstall', { id: repo.id })
          await reloadAfter()
          notify(tr('toastUninstalled'))
        } catch (error) {
          notify(error instanceof Error ? error.message : String(error), 'error')
        } finally {
          endBusy(repo.id)
        }
      }, [beginBusy, endBusy, notify, post, reloadAfter, tr])

      const remove = useCallback(async (repo) => {
        if (updatingInstallerRef.current || updatingAllRef.current) return
        if (!beginBusy(repo.id)) return
        setNotice(null)
        try {
          await post('remove', { id: repo.id })
          await reloadAfter()
          notify(tr('toastRemoved'))
        } catch (error) {
          notify(error instanceof Error ? error.message : String(error), 'error')
        } finally {
          endBusy(repo.id)
        }
      }, [beginBusy, endBusy, notify, post, reloadAfter, tr])

      const updateAll = useCallback(async () => {
        if (updatingInstallerRef.current || updatingAllRef.current || checkingRef.current
          || busyIdsRef.current.size > 0 || busyRef.current !== null) return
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

      const updateInstaller = useCallback(async (commit) => {
        if (updatingInstallerRef.current || updatingAllRef.current) return
        updatingInstallerRef.current = true
        setUpdatingInstaller(true)
        setInstallerError(null)
        setNotice(null)
        try {
          const result = await post('update-installer', { commit })
          setData((current) => (current === null ? current : { ...current, installer: result.installer }))
          await reloadAfter()
          notify(tr('toastInstalled'))
        } catch (error) {
          setInstallerError({
            message: error instanceof Error ? error.message : String(error),
            reason: error?.reason,
          })
        } finally {
          updatingInstallerRef.current = false
          setUpdatingInstaller(false)
        }
      }, [notify, post, reloadAfter, tr])

      const requestInstall = useCallback((repo) => {
        const developmentLink = developmentLinkOf(repo)
        if (developmentLink === undefined) {
          void install(repo)
          return
        }
        setConfirm({
          title: tr('switchInstallTitle'),
          body: `${repo.packageName}\n${tr('developmentLink')}: ${developmentLink}\n\n${tr('switchInstallBody')}`,
          label: tr('switchInstall'),
          run: () => install(repo, developmentLink),
        })
      }, [install, tr])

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

      const saveTrackingSource = useCallback(async (event) => {
        event.preventDefault()
        if (trackingForm === null) return
        setTrackingBusy(`register:${trackingForm.packageName}`)
        setTrackingResult(null)
        try {
          setTracking(await post('tracking/register', trackingForm))
          setTrackingForm(null)
          notify(tr('trackingSourceAdded'))
        } catch (error) {
          setTrackingResult({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
        } finally {
          setTrackingBusy(null)
        }
      }, [notify, post, trackingForm, tr])

      const checkTracking = useCallback(async (packageName) => {
        setTrackingBusy(`check:${packageName}`)
        setTrackingResult(null)
        try {
          setTracking(await post('tracking/check', { packageName }))
        } catch (error) {
          setTrackingResult({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
        } finally {
          setTrackingBusy(null)
        }
      }, [post])

      const installTracking = useCallback(async (item, sha) => {
        setTrackingBusy(`install:${item.packageName}`)
        setTrackingResult(null)
        try {
          const result = await post('tracking/install', { packageName: item.packageName, sha })
          setTracking(result)
          const effective = result.effective === 'applied' ? tr('trackingEffectiveApplied')
            : result.effective === 'restart-required' ? tr('trackingEffectiveRestart')
              : tr('trackingEffectiveFailed')
          setTrackingResult({
            tone: result.saved && result.effective !== 'failed' ? 'success' : 'error',
            text: [
              `${item.packageName}: ${result.saved ? tr('trackingSaved') : tr('trackingNotSaved')}`,
              effective,
              ...(typeof result.detail === 'string' && result.detail.length > 0 ? [result.detail] : []),
            ].join('\n'),
          })
        } catch (error) {
          setTrackingResult({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
        } finally {
          setTrackingBusy(null)
        }
      }, [post, tr])

      const requestTrackingInstall = useCallback((item) => {
        const candidate = item.tracking?.candidate
        if (candidate === undefined) return
        const trackingPart = item.tracking
        setConfirm({
          title: tr('trackingInstallTitle'),
          body: [
            `${item.packageName}`,
            `${tr('trackingRepository')}: ${trackingPart.repository}@${trackingPart.branch}`,
            `${tr('trackingInstalledVersion')}: v${item.version}`,
            `${tr('trackingUpstreamVersion')}: v${candidate.version}`,
            `${tr('trackingCommit')}: ${candidate.sha}`,
            '',
            tr('trackingInstallConfirmHint'),
          ].join('\n'),
          label: tr('trackingConfirmInstall'),
          run: () => installTracking(item, candidate.sha),
        })
      }, [installTracking, tr])

      const openTrackingForm = useCallback((item) => {
        setTrackingForm({
          packageName: item.packageName,
          repository: item.tracking?.repository ?? item.suggestedRepository ?? '',
          branch: item.tracking?.branch ?? 'main',
        })
        setTrackingResult(null)
      }, [])

      const trackingItems = Array.isArray(tracking?.items) ? tracking.items : []
      const trackingUpdates = trackingItems.filter(
        (item) => item.tracking?.lastCheck?.status === 'update-available',
      ).length
      const githubAuthNote = githubAuthText(tracking?.githubAuth ?? data?.githubAuth, tr)

      busyRef.current = busyIds.size > 0 ? 'repo' : registeringKey ?? (savingSettings ? 'settings' : null)
      const installer = data?.installer
      const candidate = installer?.candidate
      const lastUpdate = installer?.lastUpdate
      const installerTlsFailure = installer?.status === 'check-error' && installer?.reason === 'tls-certificate'
      const installerErrorTlsFailure = installerError?.reason === 'tls-certificate'
      const installerStatus = [
        lastUpdate?.status === 'restart-required' ? `${tr('installerRestart')} v${lastUpdate.targetVersion}.`
          : lastUpdate?.status === 'applied' ? `${tr('installerApplied')} v${lastUpdate.targetVersion}.`
            : lastUpdate?.status === 'overridden' ? `${tr('installerOverridden')} v${lastUpdate.targetVersion}.`
              : lastUpdate?.status === 'enable-failed' ? `${tr('installerEnableFailed')} v${lastUpdate.targetVersion}. ${lastUpdate.detail}` : null,
        updatingInstaller ? tr('installerInstalling')
          : installerError !== null ? `${tr('installerUpdateError')} ${installerError.message}`
            : installer?.status === 'check-error' ? `${tr('installerCheckError')} ${installer.detail ?? ''}`
              : candidate ? `${tr('installerAvailable')} v${candidate.version}`
                : installer?.status === 'current' && !lastUpdate ? tr('installerCurrent') : null,
      ].filter(Boolean).join('\n')
      const skipTlsVerify = data?.settings?.skipTlsVerify === true
      const mutationsBlocked = updatingAll || updatingInstaller
      const updateActionsDisabled = loading || checking || checkingInstaller || mutationsBlocked || busyRef.current !== null
      const hasBatchCandidates = repos.some((repo) => repo.batchEligible === true)
      const updates = repos.filter((repo) => !switchFailureOf(repo) && repo.flags?.hasUpdate === true).length
      const errors = repos.filter((repo) => switchFailureOf(repo) || repo.status === 'error').length
      const missing = repos.filter((repo) => repo.installed !== true).length
      const profileName = data?.profile?.name ?? ''

      const openSettings = useCallback(() => {
        setSettingsOpen(true)
      }, [])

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
            h('div', {
              className: 'dki-muted dki-update-hint dki-installer-status',
              ...(installerStatus ? { role: 'status' } : {}),
            }, installerStatus),
            installerTlsFailure || installerErrorTlsFailure
              ? h('div', { className: 'dki-note dki-note-error', role: 'alert' },
                tr('reasonTlsCertificate'), ' ', tr('tlsSettingsHint'),
                h('button', { type: 'button', className: 'dki-btn dki-btn-ghost', onClick: openSettings }, tr('openSettings')))
              : null,
            skipTlsVerify
              ? h('div', { className: 'dki-note dki-note-warn', role: 'alert' }, tr('skipTlsVerifyWarning'))
              : null)),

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
                  })),
                h(Field, { label: tr('gitCaFile'), hint: tr('gitCaFileHint'), wide: true },
                  h('input', {
                    className: 'dki-input',
                    value: settingsDraft?.gitCaFile ?? '',
                    placeholder: '~/certs/network-ca.pem',
                    onChange: (event) => setSettingsDraft((current) => ({ ...current, gitCaFile: event.target.value })),
                  })),
                h(Field, { label: tr('httpsProxy'), hint: tr('httpsProxyHint'), wide: true },
                  h('input', {
                    className: 'dki-input',
                    value: settingsDraft?.httpsProxy ?? '',
                    placeholder: 'http://127.0.0.1:7890',
                    onChange: (event) => setSettingsDraft((current) => ({ ...current, httpsProxy: event.target.value })),
                  })),
                h(Field, { label: tr('installerTarball'), hint: tr('installerTarballHint'), wide: true },
                  h('input', {
                    className: 'dki-input',
                    value: settingsDraft?.installerTarball ?? '',
                    placeholder: 'https://example.com/dk-dsh-installer.tgz',
                    onChange: (event) => setSettingsDraft((current) => ({ ...current, installerTarball: event.target.value })),
                  })),
                h(Field, { label: tr('skipTlsVerify'), hint: tr('skipTlsVerifyHint'), wide: true },
                  h('label', { className: 'dki-check' },
                    h('input', {
                      type: 'checkbox',
                      checked: settingsDraft?.skipTlsVerify === true,
                      onChange: (event) => setSettingsDraft((current) => ({ ...current, skipTlsVerify: event.target.checked })),
                    }),
                    tr('skipTlsVerify')))),
              githubAuthNote === null ? null : h('p', { className: 'dki-muted' }, githubAuthNote),
              settingsDraft?.skipTlsVerify === true
                ? h('div', { className: 'dki-note dki-note-warn', role: 'alert' }, tr('skipTlsVerifyWarning'))
                : null,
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
                      placeholder: 'https://github.com/owner/plugin.git or /absolute/path',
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
                suggestions.map((suggestion) => {
                  const key = suggestionKey(suggestion)
                  const local = localSource(suggestion)
                  return h('div', { className: 'dki-suggestion', key },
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
                        onClick: () => { void register({ url: suggestion.url, buildCommand: '' }, key) },
                      }, registeringKey === key ? tr('registering') : tr(/^https:\/\//i.test(suggestion.url) ? 'scanAddHttps' : 'register'))
                      : local !== undefined
                        ? h('button', {
                          type: 'button',
                          className: 'dki-btn dki-btn-primary',
                          disabled: registeringKey !== null || scanning || mutationsBlocked,
                          onClick: () => { void register({ path: local, branch: suggestion.branch, buildCommand: '' }, key) },
                        }, registeringKey === key ? tr('registering') : tr('scanRegisterLocal'))
                        : null)
                })))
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
                    busy: busyIds.has(repo.id),
                    updatingAll: mutationsBlocked,
                    onInstall: () => requestInstall(repo),
                    onUninstall: () => requestUninstall(repo),
                    onRemove: () => requestRemove(repo),
                    onOpenSettings: openSettings,
                  }))),

          tracking === null
            ? null
            : h('details', { className: 'dki-collapse' },
              h('summary', { className: 'dki-section-head dki-collapse-summary' },
                h('h2', null, tr('trackingTitle'), ' ',
                  h('span', { className: 'dki-section-count' }, `· ${trackingItems.length}`),
                  trackingUpdates > 0
                    ? h('span', { className: 'dki-badge dki-badge-update dki-collapse-badge' }, `${trackingUpdates} ${tr('trackingUpdatesBadge')}`)
                    : null),
                h('span', { className: 'dki-collapse-chevron', 'aria-hidden': 'true' }, '▸')),
              h('p', { className: 'dki-muted' }, tr('trackingHint')),
              trackingResult !== null
                ? h('div', { role: 'status', className: `dki-notice dki-notice-${trackingResult.tone}` }, trackingResult.text)
                : null,
              trackingItems.length === 0
                ? h('div', { className: 'dki-empty' }, h('p', null, tr('trackingEmpty')))
                : h('div', { className: 'dki-list' },
                  trackingItems.map((item) => h(TrackingCard, {
                    key: item.packageName,
                    item,
                    tr,
                    form: trackingForm?.packageName === item.packageName ? trackingForm : null,
                    busy: trackingBusy === `register:${item.packageName}`
                      || trackingBusy === `check:${item.packageName}`
                      || trackingBusy === `install:${item.packageName}`,
                    saving: trackingBusy === `register:${item.packageName}`,
                    checking: trackingBusy === `check:${item.packageName}`,
                    installing: trackingBusy === `install:${item.packageName}`,
                    onOpenForm: openTrackingForm,
                    onOpenSettings: openSettings,
                    onCheck: checkTracking,
                    onInstall: requestTrackingInstall,
                    onCancel: () => setTrackingForm(null),
                    onSubmit: saveTrackingSource,
                    setForm: setTrackingForm,
                  }))))),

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

    function suggestionKey(suggestion) {
      return suggestion.checkout ?? suggestion.tarball ?? suggestion.spec ?? suggestion.packageName
    }

    function localSource(suggestion) {
      // Only a git checkout can be registered as a local source; a .tgz is no
      // longer an accepted registration source.
      return typeof suggestion.checkout === 'string' && suggestion.checkout.length > 0
        ? suggestion.checkout
        : undefined
    }

    function githubAuthText(auth, tr) {
      if (auth === null || typeof auth !== 'object') return null
      if (auth.authenticated === true) {
        const key = auth.source === 'file' ? 'githubAuthFile' : 'githubAuthEnvironment'
        const reference = typeof auth.reference === 'string' ? auth.reference : ''
        return tr(key).replace('{reference}', () => reference)
      }
      if (auth.invalid === true) return tr('githubAuthInvalid')
      return tr('githubAuthAnonymous')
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
