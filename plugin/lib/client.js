/**
 * dsh-doctor 的浏览器半边。
 *
 * 两块界面：
 *   - 侧边栏图标（sidebar.panellist 的一个 cell，id = dsh-doctor，自动对应 main 面板）；
 *   - 主面板（main 的 dsh-doctor 键）：列问题、一键修复、修复录、环境。
 *
 * 设计约束（对齐 DSH 原生页面）：
 *   - 结构与间距复制宿主页面：max-width 960 的内容列、28px 顶部留白、32px 分组间距；
 *   - 只用宿主主题 token（--dsw-alias-* / --dsw-radius-*），不写死颜色；
 *   - 可见文案走 Client locale 服务，字典里 zh/en 成对出现；
 *   - 修复录、工具、环境默认折叠，页面不再被历史记录拉长；
 *   - 任何渲染/请求失败都退化成"看得懂的提示"，不让侧边栏或面板整块消失。
 */
window.__ModuleLoader__.load({
	id: 'dsh-doctor-plugin',
	factory: (require) => {
		const module = { exports: {} }
		const exports = module.exports

		const React = require('react')
		const h = React.createElement

		const NS = 'dsh-doctor'

		/* ── 文案字典（zh / en 必须成对；其它语言回退英文）────────────── */

		const zh = {
			panelLabel: '私人医生',
			title: 'DSH 私人医生',
			intro: '一键修复已知问题。全程在本机运行，不上传任何数据。',
			statusChecking: '检查中…',
			statusHigh: '{count} 个高危',
			statusMedium: '{count} 条提醒',
			statusOk: '运行正常',
			statusEmpty: '尚未检查',
			statusUnreadable: '无法读取',
			scan: '检查',
			rescan: '重新检查',
			scanning: '检查中…',
			fixAll: '一键修复（{count}）',
			fixAllBusy: '修复中 {done}/{total}',
			fix: '修复',
			fixing: '修复中…',
			metricHigh: '高危',
			metricMedium: '提醒',
			metricFixable: '可一键修复',
			lastScan: '上次检查：{time}',
			neverScanned: '暂无检查记录',
			envAfterScan: '执行一次检查后，此处将显示本机环境信息。',
			initialEmptyTitle: '暂无检查记录',
			initialEmptyDesc: '点击右上角「检查」开始。该过程只读取本机状态，不会修改任何内容。',
			minutesAgo: '{count} 分钟前',
			summaryClean: '未发现异常。桌面目录、工作区、profile、会话与崩溃日志状态正常。',
			findingsTitle: '需要处理',
			infoTitle: '提示',
			infoHint: '该项无法自动修复，可复制信息或生成求助报告。',
			copyInfo: '复制信息',
			ariaCopyItem: '复制问题信息：{name}',
			reportForItem: '求助报告',
			summaryInfoOnly: '无高危或提醒，{count} 条提示',
			findingsCount: '{count} 项',
			findingsEmptyTitle: '未发现异常',
			findingsEmptyDesc: '桌面目录、工作区、profile、会话与崩溃日志均未发现异常。',
			expand: '展开',
			collapse: '收起',
			historyTitle: '修复录',
			historyCount: '{count} 条',
			historyLast: '最近一次 {time}',
			historyEmpty: '暂无修复记录。执行修复后，此处将显示结果与备份位置。',
			historyOk: '成功',
			historyFail: '失败',
			historyFailCount: '{count} 条失败',
			historyBackup: '备份：{path}',
			lastFixTitle: '最近一次修复',
			copyPath: '复制路径',
			viewHistory: '查看修复录',
			rescueConfirm: '确认启动网页版',
			cancel: '取消',
			rescueArmedHint: '还有 {count} 个可一键修好的问题，建议先修复。确认要现在开网页版吗？',
			ariaFixItem: '修复：{name}',
			fixCancel: '取消一键修复',
			fixCancelling: '取消中…',
			toastFixCanceled: '已取消后续修复；已完成项不会回滚。',
			errorTimeout: '本地服务响应超时，请稍后重试；连续超时可以重启 DSH。',
			listSeparator: '、',
			toolsTitle: '工具',
			toolsDesc: '版本更新、求助报告与网页版实例入口。',
			checkUpdate: '检查更新',
			checkingUpdate: '检查中…',
			updateAvailable: '发现新版本 {version}',
			updateCurrent: '当前版本 {current}',
			openRelease: '打开下载页',
			ignore: '忽略',
			report: '生成求助报告',
			reportBusy: '生成中…',
			reportTitle: '求助报告',
			reportDesc: '报告内含提问模板，可直接发送给 AI 或人工排查；无需留档时可不保存。',
			copy: '复制',
			saveDesktop: '保存到桌面',
			close: '收起',
			rescue: '启动网页版',
			rescueBusy: '启动中…',
			diffReport: '环境差异报告',
			testNotify: '测试通知',
			envTitle: '环境',
			envDshHome: 'DSH 目录',
			envDesktop: '桌面',
			envProfiles: 'profile',
			envNode: 'Node',
			envPacks: '检查包',
			envSnapshots: '最近快照',
			envPacksNone: '无',
			footer: '只修改已知问题；每次修复先备份、改完复检，不动安装目录。',
			errorLoad: '无法读取本机状态：{message}',
			retry: '重试',
			toastScanOk: '检查完成：未发现异常',
			toastScanOkMedium: '检查完成：无高危问题，{count} 条提醒',
			toastScanHigh: '检查完成：{count} 个高危问题需要处理',
			toastFixAll: '一键修复：成功 {ok} 项，失败 {failed} 项',
			toastCopyOk: '报告已复制到剪贴板，直接粘贴给 DSH 就行。',
			toastCopyFail: '复制失败：请手动选中报告文本复制。',
			toastReportOk: '报告已生成。可复制后发送，或保存到桌面；无需留档时可不保存。',
			toastReportFail: '生成报告失败：{message}',
			toastSaveFail: '保存失败：{message}',
			toastDiffFail: '生成差异报告失败：{message}',
			toastNotify: '已尝试发送系统通知（当前权限：{state}）。如果没出现，去系统「通知」设置里允许 DeepSeek Harness。',
			toastNotifyUnsupported: '当前环境不支持系统通知（页面里没有 Notification）。',
			toastNotifyFail: '测试失败：{message}',
			toastUpdateNone: '已是最新版本 {current}。',
			toastUpdateFound: '发现新版本 {latest}（当前 {current}），点「打开下载页」去更新。',
			toastUpdateFail: '检查更新失败：{message}',
			toastRescueArmed: '仍有 {count} 项可自动修复。建议先执行「一键修复」；如需立即启动网页版，请在「工具」中确认。',
			toastRescueFail: '网页版启动失败：{message}',
			toastSafeRescueFail: '安全模式启动失败：{message}',
			toastSnapshotOk: '快照已保存：{path}',
			toastSnapshotFail: '快照失败：{message}',
			toastRestoreOk: '快照已恢复：{message}',
			toastRestoreFail: '恢复失败：{message}',
			confirmAllowPlugin: '该插件声明的 DSH 依赖不满足当前内核，强制放行可能导致崩溃或数据丢失。确认允许运行？',
			confirmRevokePlugin: '撤销后，该插件将在下次启动时被 DSH 兼容性预检禁用。确认撤销？',
			confirmRestoreSnapshot: '将用最近快照覆盖 profile 配置文件；当前状态会另存为安全快照。确认恢复？',
			confirmRestoreProfileSnapshot: '将用最近一份快照覆盖 profile 配置文件（cordis.patch.yml、package.json 等）；当前状态会先另存为安全快照。确认恢复？',
			confirmSafeRescue: '安全模式会从官方 web 模板重建 rescue profile，不加载桌面 profile 的插件。确认启动？',
			snapshot: '升级前快照',
			snapshotBusy: '快照中…',
			restoreSnapshot: '恢复最近快照',
			safeRescue: '安全模式启动',
			safeRescueBusy: '启动安全模式…',
			toastFixRequestFail: '修复请求失败：{message}',
			ariaExpandSection: '展开{name}',
			ariaCollapseSection: '收起{name}',
			ariaFixAll: '一键修复全部可修项',
			ariaRescan: '重新检查',
			dayToday: '今天',
			dayYesterday: '昨天',
			levelHigh: '高危',
			levelMedium: '提醒',
			levelLow: '信息',
			fixDesktopLabel: '桌面图标白屏',
			fixWorkspaceLabel: '工作区标签',
			fixCompactCredentials: '凭据压缩',
			fixCreateWorkspaceDir: '建工作区目录',
			fixWorkspaceEntry: '工作区注册',
			fixProfileHostDup: '宿主包重复',
			fixRestorePatchLayer: '恢复 patch 层',
			fixWorkspaceAcl: '工作区权限',
			fixPermissionTooBroad: '权限过宽',
			fixReapZombies: '清理僵尸进程',
			fixRefreshShell: '刷新外壳图标',
			fixRescueWeb: '启动网页版',
			fixAutoDesktopLabel: '自动修桌面标签',
			fixAutoProfileHostDup: '自动隔离宿主包',
			fixAllowPluginVersion: '允许运行',
			fixRevokePluginVersion: '撤销放行',
			fixDisableProfileEntry: '禁用该条目',
			fixRestoreProfileSnapshot: '从快照恢复',
			fixRemapReasoningEffort: '改写档位',
		}

		const en = {
			panelLabel: 'Doctor',
			title: 'DSH Doctor',
			intro: 'One click to repair. Everything stays on this machine; nothing is uploaded.',
			statusChecking: 'Checking…',
			statusHigh: '{count} critical',
			statusMedium: '{count} warnings',
			statusOk: 'Normal',
			statusEmpty: 'Not checked',
			statusUnreadable: 'Unavailable',
			scan: 'Check',
			rescan: 'Check again',
			scanning: 'Checking…',
			fixAll: 'Fix all ({count})',
			fixAllBusy: 'Fixing {done}/{total}',
			fix: 'Fix',
			fixing: 'Fixing…',
			metricHigh: 'Critical',
			metricMedium: 'Warnings',
			metricFixable: 'Fixable',
			lastScan: 'Last checked: {time}',
			neverScanned: 'No checks yet',
			envAfterScan: 'Run a check once to see the local environment here.',
			initialEmptyTitle: 'No checks yet',
			initialEmptyDesc: 'Use "Check" above. It only reads local state and changes nothing.',
			minutesAgo: '{count} min ago',
			summaryClean: 'No issues found. Desktop, workspaces, profiles, sessions and crash logs are all normal.',
			findingsTitle: 'Needs attention',
			infoTitle: 'Notes',
			infoHint: 'These items cannot be fixed automatically. Copy the details or generate a support report.',
			copyInfo: 'Copy details',
			ariaCopyItem: 'Copy details: {name}',
			reportForItem: 'Support report',
			summaryInfoOnly: 'No critical issues or warnings; {count} note(s).',
			findingsCount: '{count}',
			findingsEmptyTitle: 'No issues found',
			findingsEmptyDesc: 'Desktop ACL, workspace registry, profile host packages, sessions and crash logs all look fine. It stays quiet by default.',
			expand: 'Expand',
			collapse: 'Collapse',
			historyTitle: 'Repair log',
			historyCount: '{count}',
			historyLast: 'last {time}',
			historyEmpty: 'No repairs yet. Results and backup locations will appear here after the first repair.',
			historyOk: 'OK',
			historyFail: 'Failed',
			historyFailCount: '{count} failed',
			historyBackup: 'Backup: {path}',
			lastFixTitle: 'Last repair',
			copyPath: 'Copy path',
			viewHistory: 'Open repair log',
			rescueConfirm: 'Start web version',
			cancel: 'Cancel',
			rescueArmedHint: '{count} issues are still fixable. Try fixing them first. Start the web version now?',
			ariaFixItem: 'Fix {name}',
			fixCancel: 'Cancel fix-all',
			fixCancelling: 'Cancelling…',
			toastFixCanceled: 'Remaining repairs cancelled (finished ones were not reverted).',
			errorTimeout: 'The local service timed out. Try again; if it keeps happening, restart DSH.',
			listSeparator: ', ',
			toolsTitle: 'Tools',
			toolsDesc: 'Version updates, support report and web-instance entry points.',
			checkUpdate: 'Check update',
			checkingUpdate: 'Checking…',
			updateAvailable: 'New version {version}',
			updateCurrent: 'Current version {current}',
			openRelease: 'Open download page',
			ignore: 'Dismiss',
			report: 'Support report',
			reportBusy: 'Generating…',
			reportTitle: 'Support report',
			reportDesc: 'The report contains a prompt template for AI or manual triage. Keep a copy only if needed.',
			copy: 'Copy',
			saveDesktop: 'Save to desktop',
			close: 'Close',
			rescue: 'Open web version',
			rescueBusy: 'Starting…',
			diffReport: 'Environment diff',
			testNotify: 'Test notification',
			envTitle: 'Environment',
			envDshHome: 'DSH home',
			envDesktop: 'Desktop',
			envProfiles: 'Profiles',
			envNode: 'Node',
			envPacks: 'Check packs',
			envSnapshots: 'Latest snapshot',
			envPacksNone: 'none',
			footer: 'Only known issues are touched; every repair backs up first, verifies after, and never edits the install directory.',
			errorLoad: 'Unable to read local state: {message}',
			retry: 'Retry',
			toastScanOk: 'Check finished: no issues found',
			toastScanOkMedium: 'Check finished: no critical issues, {count} warnings',
			toastScanHigh: 'Check finished: {count} critical issues need attention',
			toastFixAll: 'Repaired {ok}, failed {failed}',
			toastCopyOk: 'Report copied. Paste it straight into DSH.',
			toastCopyFail: 'Copy failed. Select the report text and copy it manually.',
			toastReportOk: 'Report ready: copy it for DSH, or save it to the desktop. Saving is optional.',
			toastReportFail: 'Could not build the report: {message}',
			toastSaveFail: 'Save failed: {message}',
			toastDiffFail: 'Could not build the environment diff: {message}',
			toastNotify: 'Notification sent (permission: {state}). If nothing appeared, allow DeepSeek Harness in the system notification settings.',
			toastNotifyUnsupported: 'This page has no Notification API.',
			toastNotifyFail: 'Notification test failed: {message}',
			toastUpdateNone: 'Already on the latest version {current}.',
			toastUpdateFound: 'Version {latest} is available (current {current}). Use "Open download page" to update.',
			toastUpdateFail: 'Update check failed: {message}',
			toastRescueArmed: '{count} issues are still fixable. Try fixing them first; use the confirm button in Tools to start the web version anyway.',
			toastRescueFail: 'Web version request failed: {message}',
			toastSafeRescueFail: 'Safe mode failed: {message}',
			toastSnapshotOk: 'Snapshot saved: {path}',
			toastSnapshotFail: 'Snapshot failed: {message}',
			toastRestoreOk: 'Snapshot restored: {message}',
			toastRestoreFail: 'Restore failed: {message}',
			confirmAllowPlugin: 'This plugin does not satisfy the current DSH peer requirements. Forcing it to run may cause crashes or data loss. Continue?',
			confirmRevokePlugin: 'The plugin will be disabled by DSH compatibility preflight on next startup. Revoke the exemption?',
			confirmRestoreSnapshot: 'Profile configuration files will be restored from the latest snapshot; the current state will be saved first. Continue?',
			confirmRestoreProfileSnapshot: 'Profile configuration files (cordis.patch.yml, package.json, …) will be overwritten from the latest snapshot; the current state is saved first. Continue?',
			confirmSafeRescue: 'Safe mode rebuilds the official rescue profile from the web template and does not load desktop-profile plugins. Continue?',
			snapshot: 'Pre-upgrade snapshot',
			snapshotBusy: 'Saving snapshot…',
			restoreSnapshot: 'Restore latest snapshot',
			safeRescue: 'Start safe mode',
			safeRescueBusy: 'Starting safe mode…',
			toastFixRequestFail: 'Repair request failed: {message}',
			ariaExpandSection: 'Expand {name}',
			ariaCollapseSection: 'Collapse {name}',
			ariaFixAll: 'Fix every fixable issue',
			ariaRescan: 'Check again',
			dayToday: 'Today',
			dayYesterday: 'Yesterday',
			levelHigh: 'Critical',
			levelMedium: 'Warning',
			levelLow: 'Info',
			fixDesktopLabel: 'Desktop icon labels',
			fixWorkspaceLabel: 'Workspace labels',
			fixCompactCredentials: 'Credential compaction',
			fixCreateWorkspaceDir: 'Create workspace dir',
			fixWorkspaceEntry: 'Workspace registry',
			fixProfileHostDup: 'Duplicate host packages',
			fixRestorePatchLayer: 'Restore patch layer',
			fixWorkspaceAcl: 'Workspace ACL',
			fixPermissionTooBroad: 'Over-broad permissions',
			fixReapZombies: 'Reap zombie processes',
			fixRefreshShell: 'Refresh shell icons',
			fixRescueWeb: 'Open web version',
			fixAutoDesktopLabel: 'Auto-fix desktop labels',
			fixAutoProfileHostDup: 'Auto-quarantine host packages',
			fixAllowPluginVersion: 'Allow to run',
			fixRevokePluginVersion: 'Revoke exemption',
			fixDisableProfileEntry: 'Disable entry',
			fixRestoreProfileSnapshot: 'Restore from snapshot',
			fixRemapReasoningEffort: 'Remap effort level',
		}

		function makeTranslator(dictionary) {
			return (key, vars) => {
				let text = typeof dictionary[key] === 'string' ? dictionary[key] : key
				if (vars !== undefined && vars !== null) {
					for (const name of Object.keys(vars)) text = text.split('{' + name + '}').join(String(vars[name]))
				}
				return text
			}
		}

		const fallbackZh = makeTranslator(zh)

		/* ── 样式：只用宿主 token，类名统一 dshdr- 前缀 ────────────────── */

		const CSS = `
.dshdr-page{display:flex;flex-direction:column;height:100%;min-height:0;box-sizing:border-box;
  color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);
  font-family:inherit;font-size:13px;line-height:20px}
.dshdr-scroll{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;
  --dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);
  --dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2)}
.dshdr-pagebar{position:sticky;top:0;z-index:2;background:var(--dsw-alias-bg-base);
  padding-inline:clamp(24px,4vw,48px);box-sizing:border-box}
.dshdr-pagebar::after{content:'';position:absolute;inset-inline:0;bottom:0;height:.5px;
  background:transparent;transition:background 120ms ease}
.dshdr-pagebar[data-compact]::after{background:var(--dsw-alias-border-l3)}
.dshdr-pagehead{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;
  gap:16px;box-sizing:border-box;width:100%;max-width:960px;margin-inline:auto;
  padding:28px 0 12px;-webkit-app-region:drag;transition:padding 140ms ease}
.dshdr-pagebar[data-compact] .dshdr-pagehead{align-items:center;padding-top:16px;padding-bottom:16px}
.dshdr-heading{min-width:0;flex:1 1 240px;order:1}
.dshdr-titlerow{display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-width:0}
.dshdr-title{margin:0;font-size:20px;font-weight:500;line-height:28px;letter-spacing:.01em}
.dshdr-intro{display:flex;align-items:center;gap:4px;margin:4px 0 0;font-size:13px;line-height:20px;
  color:var(--dsw-alias-label-secondary);overflow:hidden;max-height:40px;transition:max-height 140ms ease,opacity 140ms ease, margin 140ms ease}
.dshdr-pagebar[data-compact] .dshdr-intro{max-height:0;opacity:0;margin-top:0}
.dshdr-toolbar{display:flex;flex:0 1 auto;flex-wrap:wrap;align-items:center;justify-content:flex-end;
  gap:8px;min-width:0;order:2;-webkit-app-region:no-drag}
.dshdr-toolbar .dshdr-btn{-webkit-app-region:no-drag}
.dshdr-body{display:flex;flex-direction:column;align-items:center;gap:32px;
  padding:20px clamp(24px,4vw,48px) 48px;box-sizing:border-box}
.dshdr-content{display:flex;flex-direction:column;gap:32px;width:100%;max-width:960px;min-width:0}
/* 按钮：复刻宿主 outline / primary 两种，尺寸对齐页面工具栏（32px） */
.dshdr-btn{display:inline-flex;flex:none;align-items:center;justify-content:center;gap:6px;
  height:32px;padding:0 12px;box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l4);
  border-radius:var(--dsw-radius-md,8px);background:transparent;color:var(--dsw-alias-label-primary);
  font:inherit;font-size:13px;line-height:20px;cursor:pointer;white-space:nowrap;
  transition:background 120ms ease,border-color 120ms ease,color 120ms ease,opacity 120ms ease}
.dshdr-btn:focus-visible,.dshdr-disc:focus-visible,.dshdr-link:focus-visible{
  outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));
  outline-offset:2px}
.dshdr-btn:disabled{opacity:.45;cursor:default}
.dshdr-btn-primary{border-color:transparent;background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary));
  color:var(--dsw-alias-label-primary-foreground);font-weight:500}
.dshdr-btn-sm{height:28px;padding:0 10px;font-size:12.5px}
.dshdr-btn-ghost{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary);height:28px;padding:0 8px}
@media (hover:hover){
  .dshdr-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
  .dshdr-btn:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active)}
  .dshdr-btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,var(--dsw-alias-brand-primary))}
  .dshdr-btn-ghost:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
  .dshdr-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
  .dshdr-link:hover{color:var(--dsw-alias-label-primary)}
  .dshdr-disc:hover{background:var(--dsw-alias-interactive-bg-hover)}
}
/* 标签：对齐宿主 statusTag 尺寸（18px / 10px） */
.dshdr-tag{display:inline-flex;flex:none;align-items:center;height:18px;padding:0 7px;border-radius:4px;
  font-size:10px;line-height:1;font-weight:600;letter-spacing:.02em;
  background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary)}
.dshdr-tag-high{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 14%,transparent);
  color:var(--dsw-alias-state-error-primary)}
.dshdr-tag-medium{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 16%,transparent);
  color:var(--dsw-alias-state-warn-primary)}
.dshdr-tag-ok{background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 14%,transparent);
  color:var(--dsw-alias-state-success-primary)}
.dshdr-tag-busy{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary)}
/* 概览卡片 */
.dshdr-summary{display:flex;flex-wrap:wrap;align-items:center;gap:16px 28px;
  padding:16px 18px;box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l2);
  border-radius:var(--dsw-radius-xl,12px);background:var(--dsw-alias-bg-layer-1)}
.dshdr-metric{display:flex;flex-direction:column;gap:0;min-width:56px}
.dshdr-metric b{font-size:20px;line-height:28px;font-weight:600;font-variant-numeric:tabular-nums}
.dshdr-metric span{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dshdr-metric-high b{color:var(--dsw-alias-state-error-primary)}
.dshdr-metric-medium b{color:var(--dsw-alias-state-warn-primary)}
.dshdr-metric-ok b{color:var(--dsw-alias-state-success-primary)}
.dshdr-summary-note{margin-left:auto;display:flex;flex-direction:column;align-items:flex-end;gap:2px;
  font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);text-align:right;min-width:0}
/* 分组标题 */
.dshdr-group{display:flex;flex-direction:column;gap:8px;min-width:0}
.dshdr-grouphead{display:flex;align-items:center;gap:8px;min-width:0}
.dshdr-grouptitle{flex:1;margin:0;font-size:14px;line-height:22px;font-weight:500;min-width:0}
.dshdr-groupmeta{flex:none;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
/* 问题行：宿主管理列表的 hover 行样式 */
.dshdr-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}
.dshdr-row{display:flex;align-items:flex-start;gap:12px;margin:0 -8px;padding:10px 8px;
  border-radius:var(--dsw-radius-xl,12px);transition:background 120ms ease}
.dshdr-rowmain{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.dshdr-rowtop{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap}
.dshdr-rowtitle{font-size:14px;line-height:22px;font-weight:500;min-width:0;overflow-wrap:anywhere}
.dshdr-rowdetail{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);
  overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.dshdr-rowdetail[data-open]{-webkit-line-clamp:unset;display:block}
.dshdr-link{border:0;background:transparent;padding:0;color:var(--dsw-alias-label-secondary);
  font:inherit;font-size:12px;line-height:18px;cursor:pointer;text-decoration:underline;
  text-decoration-color:color-mix(in srgb,var(--dsw-alias-label-secondary) 50%,transparent);text-underline-offset:2px}
.dshdr-rowpath{margin-top:2px;font-family:ui-monospace,Consolas,monospace;font-size:11px;line-height:17px;
  color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}
.dshdr-rowaction{flex:none;display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:6px;padding-top:1px;max-width:100%}
/* 折叠区块 */
.dshdr-disc{display:flex;align-items:center;gap:8px;width:calc(100% + 16px);margin:0 -8px;
  padding:6px 8px;box-sizing:border-box;border:0;border-radius:var(--dsw-radius-md,8px);
  background:transparent;color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer;
  transition:background 120ms ease}
.dshdr-chevron{flex:none;color:var(--dsw-alias-label-tertiary);transition:transform 140ms ease}
.dshdr-disc[aria-expanded='true'] .dshdr-chevron{transform:rotate(90deg)}
.dshdr-disclabel{font-size:14px;line-height:22px;font-weight:500}
.dshdr-discmeta{margin-left:auto;min-width:0;max-width:55%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
  font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.dshdr-sectionbody{display:flex;flex-direction:column;gap:8px;padding-top:2px}
/* 修复录 */
.dshdr-scrollbox{max-height:280px;overflow-y:auto;overscroll-behavior:contain;
  border:.5px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg,10px);
  background:var(--dsw-alias-bg-layer-1);padding:4px 8px;box-sizing:border-box}
.dshdr-day{margin:6px 2px 2px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-caption);
  letter-spacing:.02em}
.dshdr-histrow{display:flex;align-items:flex-start;gap:10px;padding:7px 2px;
  border-top:.5px solid var(--dsw-alias-border-l1)}
.dshdr-day + .dshdr-histrow,.dshdr-scrollbox > .dshdr-histrow:first-child{border-top:0}
.dshdr-dot{flex:none;width:6px;height:6px;margin-top:7px;border-radius:50%;
  background:var(--dsw-alias-state-success-primary)}
.dshdr-dot-bad{background:var(--dsw-alias-state-error-primary)}
.dshdr-histmain{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.dshdr-histtop{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;min-width:0}
.dshdr-histname{font-size:13px;line-height:20px;font-weight:500;min-width:0;overflow-wrap:anywhere}
.dshdr-histtime{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);
  font-variant-numeric:tabular-nums;white-space:nowrap}
.dshdr-histmsg{font-size:12.5px;line-height:19px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.dshdr-histbackup{font-family:ui-monospace,Consolas,monospace;font-size:11px;line-height:17px;
  color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}
/* 工具 / 环境 */
.dshdr-actions{display:flex;flex-wrap:wrap;gap:8px}
.dshdr-report{display:flex;flex-direction:column;gap:8px;padding:12px 14px;box-sizing:border-box;
  border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-xl,12px);
  background:var(--dsw-alias-bg-layer-1)}
.dshdr-reporthead{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dshdr-reporttitle{flex:1;font-size:13px;line-height:20px;font-weight:500;min-width:0}
.dshdr-pre{margin:0;max-height:260px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;
  font-family:ui-monospace,Consolas,monospace;font-size:11.5px;line-height:18px;
  color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);
  border-radius:var(--dsw-radius-md,8px);padding:10px 12px;box-sizing:border-box}
.dshdr-kv{display:flex;gap:12px;font-size:12.5px;line-height:20px;min-width:0}
.dshdr-kv dt{flex:none;min-width:84px;color:var(--dsw-alias-label-tertiary)}
.dshdr-kv dd{margin:0;min-width:0;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary)}
.dshdr-kvlist{display:flex;flex-direction:column;gap:2px;margin:0}
/* 提示条：放在内容流里，不做浮层，不盖窗口按钮 */
.dshdr-banner{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;box-sizing:border-box;
  border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,10px);
  background:var(--dsw-alias-bg-layer-1);font-size:13px;line-height:20px;white-space:pre-line;
  overflow-wrap:anywhere}
.dshdr-banner-bad{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent);
  color:var(--dsw-alias-state-error-primary)}
.dshdr-banner-icon{flex:none;margin-top:2px;color:var(--dsw-alias-state-success-primary)}
.dshdr-banner-bad .dshdr-banner-icon{color:var(--dsw-alias-state-error-primary)}
.dshdr-banner-text{flex:1;min-width:0}
.dshdr-banner-action{flex:none;align-self:center}
/* 空状态 / 骨架 */
.dshdr-empty{display:flex;flex-direction:column;align-items:center;gap:6px;padding:48px 16px;text-align:center}
.dshdr-emptytitle{margin:0;font-size:14px;line-height:22px;font-weight:500}
.dshdr-emptydesc{margin:0;max-width:560px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary)}
.dshdr-skeleton{display:flex;flex-direction:column;gap:12px;padding:4px 0}
.dshdr-skelrow{height:16px;border-radius:6px;background:var(--dsw-alias-bg-skeleton);
  animation:dshdr-pulse 1200ms ease-in-out infinite}
.dshdr-skelrow:nth-child(2){width:72%;animation-delay:120ms}
.dshdr-skelrow:nth-child(3){width:48%;animation-delay:240ms}
@keyframes dshdr-pulse{0%,100%{opacity:.55}50%{opacity:1}}
@media (prefers-reduced-motion:reduce){.dshdr-skelrow{animation:none}}
.dshdr-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;
  clip:rect(0 0 0 0);white-space:nowrap;border:0}
.dshdr-lastfix{display:flex;flex-direction:column;gap:6px;padding:12px 14px;box-sizing:border-box;
  border:.5px solid var(--dsw-alias-border-l2);border-left:3px solid var(--dsw-alias-state-success-primary);
  border-radius:var(--dsw-radius-lg,10px);background:var(--dsw-alias-bg-layer-1)}
.dshdr-lastfix-bad{border-left-color:var(--dsw-alias-state-error-primary)}
.dshdr-lastfix-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dshdr-lastfix-title{font-size:13px;line-height:20px;font-weight:500}
.dshdr-lastfix-msg{font-size:12.5px;line-height:19px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.dshdr-backupline{display:flex;align-items:flex-start;gap:8px;min-width:0}
.dshdr-backupline code{flex:1;min-width:0;font-family:ui-monospace,Consolas,monospace;font-size:11px;line-height:17px;
  color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}
.dshdr-foot{font-size:11px;line-height:17px;color:var(--dsw-alias-label-tertiary);
  border-top:.5px solid var(--dsw-alias-border-l1);padding-top:12px}
@media (max-width:640px){
  .dshdr-pagehead{padding-top:20px}
  .dshdr-toolbar{width:100%;justify-content:flex-start}
  .dshdr-summary-note{margin-left:0;align-items:flex-start;text-align:left}
}
`

		/* ── 小工具 ──────────────────────────────────────────────────── */

		function severityRank(severity) {
			if (severity === 'high') return 0
			if (severity === 'medium') return 1
			return 2
		}

		function severityTagClass(severity) {
			if (severity === 'high') return 'dshdr-tag dshdr-tag-high'
			if (severity === 'medium') return 'dshdr-tag dshdr-tag-medium'
			return 'dshdr-tag'
		}

		function pad2(value) {
			return value < 10 ? '0' + String(value) : String(value)
		}

		function timeText(value) {
			const date = new Date(value)
			if (Number.isNaN(date.getTime())) return String(value)
			return pad2(date.getHours()) + ':' + pad2(date.getMinutes())
		}

		function dayStart(value) {
			const date = new Date(value)
			if (Number.isNaN(date.getTime())) return null
			return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
		}

		function dayLabel(value, t) {
			const start = dayStart(value)
			const today = dayStart(Date.now())
			if (start === null || today === null) return ''
			const oneDay = 86400000
			if (start === today) return t('dayToday')
			if (start === today - oneDay) return t('dayYesterday')
			const date = new Date(value)
			return String(date.getMonth() + 1) + '-' + pad2(date.getDate())
		}

		function dateTimeText(value) {
			const date = new Date(value)
			if (Number.isNaN(date.getTime())) return String(value)
			return String(date.getMonth() + 1) + '-' + pad2(date.getDate()) + ' ' + pad2(date.getHours()) + ':' + pad2(date.getMinutes())
		}

		function relativeText(value, t) {
			const time = new Date(value).getTime()
			if (Number.isNaN(time)) return ''
			const minutes = Math.round((Date.now() - time) / 60000)
			if (minutes < 1) return timeText(value)
			if (minutes < 60) return t('minutesAgo', { count: minutes })
			return dateTimeText(value)
		}

		/** 修复 id → 文案键；测试会核对这里每个键都在字典里。 */
		const FIX_LABEL_KEYS = {
			'desktop-label': 'fixDesktopLabel',
			'workspace-label': 'fixWorkspaceLabel',
			'compact-credentials': 'fixCompactCredentials',
			'create-workspace-dir': 'fixCreateWorkspaceDir',
			'workspace-entry': 'fixWorkspaceEntry',
			'profile-host-dup': 'fixProfileHostDup',
			'restore-patch-layer': 'fixRestorePatchLayer',
			'workspace-acl': 'fixWorkspaceAcl',
			'permission-too-broad': 'fixPermissionTooBroad',
			'reap-zombies': 'fixReapZombies',
			'refresh-shell': 'fixRefreshShell',
			'rescue-web': 'fixRescueWeb',
			'auto-desktop-label': 'fixAutoDesktopLabel',
			'auto-profile-host-dup': 'fixAutoProfileHostDup',
			'allow-plugin-version': 'fixAllowPluginVersion',
			'revoke-plugin-version': 'fixRevokePluginVersion',
			'disable-profile-entry': 'fixDisableProfileEntry',
			'restore-profile-snapshot': 'fixRestoreProfileSnapshot',
			'remap-reasoning-effort': 'fixRemapReasoningEffort',
		}

		function fixLabel(id, t) {
			const key = FIX_LABEL_KEYS[String(id)]
			return key === undefined ? String(id) : t(key)
		}

		function readPrefs() {
			try {
				const raw = window.localStorage.getItem('dsh-doctor.ui.v1')
				const parsed = raw === null ? null : JSON.parse(raw)
				if (parsed !== null && typeof parsed === 'object') return parsed
			} catch (error) { /* 隐私模式/坏数据都用默认折叠 */ }
			return {}
		}

		function writePrefs(next) {
			try { window.localStorage.setItem('dsh-doctor.ui.v1', JSON.stringify(next)) } catch (error) { /* ignore */ }
		}

		/* ── HTTP ────────────────────────────────────────────────────── */

		async function readJson(url, init, timeoutMs) {
			const hasAbort = typeof AbortController === 'function'
			const controller = hasAbort ? new AbortController() : null
			const timer = controller !== null ? setTimeout(() => controller.abort(), timeoutMs === undefined ? 20000 : timeoutMs) : null
			try {
				const options = init === undefined ? { headers: { accept: 'application/json' } } : init
				const response = await fetch(url, controller === null ? options : { ...options, signal: controller.signal })
				if (!response.ok) throw new Error('HTTP ' + response.status)
				return response.json()
			} catch (reason) {
				if (reason !== null && reason !== undefined && reason.name === 'AbortError') throw new Error('timeout')
				throw reason
			} finally {
				if (timer !== null) clearTimeout(timer)
			}
		}
		const api = {
			status: (force) => readJson('/dsh-doctor/status' + (force === true ? '?force=1' : ''), undefined, 60000),
			cached: () => readJson('/dsh-doctor/cached', undefined, 15000),
			history: () => readJson('/dsh-doctor/history', undefined, 15000),
			rescue: () => readJson('/dsh-doctor/rescue', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }, 120000),
			report: () => readJson('/dsh-doctor/report', undefined, 60000),
			update: () => readJson('/dsh-doctor/update', undefined, 30000),
			openRelease: (url) => readJson('/dsh-doctor/update/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }) }, 30000),
			saveReport: () => readJson('/dsh-doctor/report/save', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }, 30000),
			saveDiff: () => readJson('/dsh-doctor/diff/save', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }, 60000),
			fix: (id, quiet, params) => readJson('/dsh-doctor/fix', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, quiet: quiet === true, params }) }, 120000),
			snapshot: () => readJson('/dsh-doctor/snapshot', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }, 60000),
			restoreSnapshot: (id) => readJson('/dsh-doctor/snapshot/restore', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) }, 120000),
			safeRescue: () => readJson('/dsh-doctor/rescue/safe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }, 180000),
		}
		function failureText(reason) {
			return String(reason && reason.message ? reason.message : reason)
		}

		/** 脏数据兜底：列表里只要对象，渲染层不因为 null/字符串整块崩掉。 */
		function cleanList(input) {
			return Array.isArray(input) ? input.filter(item => item !== null && typeof item === 'object') : []
		}

		function systemNotify(title, body) {
			try {
				if (typeof Notification !== 'function') return
				const show = () => {
					try { new Notification(String(title), { body: String(body) }) } catch (error) { /* ignore */ }
				}
				if (Notification.permission === 'granted') { show(); return }
				if (Notification.permission !== 'denied' && typeof Notification.requestPermission === 'function') {
					Notification.requestPermission().then((permission) => {
						if (permission === 'granted') show()
					}, () => { /* 拒绝就只留面板横幅 */ })
				}
			} catch (error) { /* ignore */ }
		}

		function notifyStatusChanged() {
			try { window.dispatchEvent(new CustomEvent('dsh-doctor:refresh')) } catch (error) { /* ignore */ }
		}

		/* ── 图标（16px 线性图标，颜色用 currentColor）────────────────── */

		function ChevronIcon(props) {
			const size = props !== null && props !== undefined && typeof props.size === 'number' ? props.size : 14
			return h('svg', { className: 'dshdr-chevron', width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true },
				h('path', { d: 'M9 5l7 7-7 7', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }))
		}

		function StatusIcon(props) {
			const bad = props !== null && props !== undefined && props.bad === true
			return h('svg', { className: 'dshdr-banner-icon', width: 15, height: 15, viewBox: '0 0 24 24', 'aria-hidden': true },
				bad
					? h('path', { d: 'M12 8v5m0 3.2v.3M10.3 3.9 2.7 17a2 2 0 0 0 1.7 3h15.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' })
					: h('path', { d: 'M20 6 9 17l-5-5', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }))
		}

		function DoctorMark(props) {
			const size = props !== null && props !== undefined && typeof props.size === 'number' ? props.size : 20
			return h('svg', { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true },
				h('circle', { cx: 12, cy: 10.4, r: 6.2, fill: 'none', stroke: 'currentColor', strokeWidth: 1.9 }),
				h('path', { d: 'M12 10.4v4.3', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round' }),
				h('path', { d: 'M8.3 18.6h7.4', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round' }))
		}

		/** 侧边栏图标：安静，只有 High（真需要人处理）才亮红点；修完立刻消失。 */
		function SidebarIcon(props) {
			const t = props !== null && props !== undefined && typeof props.t === 'function' ? props.t : fallbackZh
			const size = props !== null && props !== undefined && typeof props.size === 'number' ? props.size : 18
			const [state, setState] = React.useState({ loaded: false, high: 0, medium: 0 })
			React.useEffect(() => {
				let cancelled = false
				// 侧边栏只读落盘结果：不因为图标轮询顺手触发一次全量扫描。
				const load = () => {
					api.cached().then((data) => {
						if (cancelled) return
						const list = data !== null ? cleanList(data.findings) : []
						setState({
							loaded: true,
							high: list.filter(item => item.severity === 'high').length,
							medium: list.filter(item => item.severity === 'medium').length,
						})
					}, () => { /* 取不到就保持现状 */ })
				}
				load()
				const timer = setInterval(load, 30000)
				const onRefresh = () => load()
				window.addEventListener('dsh-doctor:refresh', onRefresh)
				return () => {
					cancelled = true
					clearInterval(timer)
					window.removeEventListener('dsh-doctor:refresh', onRefresh)
				}
			}, [])
			const showDot = state.high > 0
			const label = !state.loaded
				? t('statusEmpty')
				: (state.high > 0 ? t('statusHigh', { count: state.high }) : state.medium > 0 ? t('statusMedium', { count: state.medium }) : t('statusOk'))
			return h('svg', {
				width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true,
				role: 'img', 'aria-label': label,
			},
				h('title', null, label),
				h('circle', { cx: 12, cy: 11, r: 6.5, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8 }),
				h('path', { d: 'M12 11v4.5', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }),
				h('path', { d: 'M12 5.5V4', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }),
				showDot ? h('circle', { cx: 18.5, cy: 5.5, r: 3.2, fill: 'var(--dsw-alias-state-error-primary)' }) : null,
			)
		}

		class Boundary extends React.Component {
			constructor(props) {
				super(props)
				this.state = { error: null }
			}
			static getDerivedStateFromError(error) {
				return { error }
			}
			componentDidCatch(error) {
				console.error('[dsh-doctor] 面板渲染失败', error)
			}
			render() {
				if (this.state.error !== null && this.state.error !== undefined) {
					if (this.props !== null && this.props !== undefined && this.props.compact === true) return h('span', { style: { display: 'inline-block', width: '100%', height: '100%' } })
					return h('div', { className: 'dshdr-page' },
						h('style', null, CSS),
						h('div', { className: 'dshdr-body' },
							h('div', { className: 'dshdr-content' },
								h('div', { className: 'dshdr-banner dshdr-banner-bad', role: 'alert' },
									h(StatusIcon, { bad: true }),
									h('div', { className: 'dshdr-banner-text' }, '医生面板渲染失败：' + messageOf(this.state.error))))))
				}
				return this.props.children
			}
		}

		/* ── 小组件 ──────────────────────────────────────────────────── */

		function Banner(props) {
			return h('div', { className: 'dshdr-banner' + (props.ok === true ? '' : ' dshdr-banner-bad'), role: props.ok === true ? 'status' : 'alert' },
				h(StatusIcon, { bad: props.ok !== true }),
				h('div', { className: 'dshdr-banner-text' }, props.text),
				props.action !== undefined && props.action !== null
					? h('div', { className: 'dshdr-banner-action' }, props.action)
					: null)
		}

		function Tag(props) {
			return h('span', { className: props.className === undefined ? 'dshdr-tag' : props.className }, props.text)
		}

		function Disclosure(props) {
			const t = props.t
			const open = props.open === true
			const toggle = props.onToggle
			const name = props.title
			return h('div', { className: 'dshdr-group', ref: props.nodeRef },
				h('button', {
					type: 'button',
					className: 'dshdr-disc',
					'aria-expanded': open,
					'aria-label': open ? t('ariaCollapseSection', { name }) : t('ariaExpandSection', { name }),
					onClick: toggle,
				},
					h(ChevronIcon),
					h('span', { className: 'dshdr-disclabel' }, name),
					props.meta !== undefined && props.meta !== null
						? h('span', { className: 'dshdr-discmeta' }, props.meta)
						: null),
				open ? h('div', { className: 'dshdr-sectionbody' }, props.children) : null)
		}

		/* ── 主面板 ──────────────────────────────────────────────────── */

		function Panel(props) {
			const t = props !== null && props !== undefined && typeof props.t === 'function' ? props.t : fallbackZh
			const prefs = React.useMemo(() => readPrefs(), [])
			const [status, setStatus] = React.useState(null)
			const [scannedAt, setScannedAt] = React.useState(null)
			const [history, setHistory] = React.useState([])
			const [loading, setLoading] = React.useState(false)
			const [rescuing, setRescuing] = React.useState(false)
			const [error, setError] = React.useState(null)
			const [pending, setPending] = React.useState(null)
			const [fixAll, setFixAll] = React.useState(null)
			const [cancelling, setCancelling] = React.useState(false)
			const fixAllCancel = React.useRef(false)
			const [toast, setToast] = React.useState(null)
			const [lastFix, setLastFix] = React.useState(null)
			const scrollRef = React.useRef(null)
			const toolsRef = React.useRef(null)
			const historyRef = React.useRef(null)
			const [rescueArmed, setRescueArmed] = React.useState(false)
			const [report, setReport] = React.useState(null)
			const [reportBusy, setReportBusy] = React.useState(false)
			const [snapBusy, setSnapBusy] = React.useState(false)
			const [updateInfo, setUpdateInfo] = React.useState(null)
			const [updateBusy, setUpdateBusy] = React.useState(false)
			const [expanded, setExpanded] = React.useState({})
			const [compact, setCompact] = React.useState(false)
			const [openSections, setOpenSections] = React.useState({
				history: prefs.history === true,
				tools: prefs.tools === true,
				env: prefs.env === true,
				info: prefs.info === true,
			})

			// 成功消息 6–15 秒自动消失；失败/需要用户决策的消息留着，直到下一次操作或手动关掉。
			React.useEffect(() => {
				if (toast === null || toast.ok !== true) return undefined
				const duration = String(toast.text).indexOf('\n') >= 0 ? 15000 : 6000
				const timer = setTimeout(() => setToast(null), duration)
				return () => clearTimeout(timer)
			}, [toast])

			// 反馈条在内容顶部：结果类反馈出现时拉回顶部；逃生确认滚到工具区；复制类不打扰当前视线。
			React.useEffect(() => {
				if (toast === null) return
				if (toast.kind === 'copy') return
				if (toast.kind === 'rescue') {
					const tools = toolsRef.current
					if (tools !== null && typeof tools.scrollIntoView === 'function') tools.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
					return
				}
				const node = scrollRef.current
				if (node !== null && typeof node.scrollTo === 'function') node.scrollTo({ top: 0 })
				else if (node !== null) node.scrollTop = 0
			}, [toast])

			const onScroll = (event) => {
				const next = event.currentTarget.scrollTop > 8
				if (next !== compact) setCompact(next)
			}

			const summarize = (list) => {
				const high = list.filter(item => item.severity === 'high').length
				const medium = list.filter(item => item.severity === 'medium').length
				return { high, medium }
			}

			const refresh = React.useCallback((force, quiet) => {
				setRescueArmed(false)
				setLoading(true)
				api.status(force === true).then((data) => {
					setStatus(data)
					setScannedAt(Date.now())
					setError(null)
					notifyStatusChanged()
					const list = data !== null ? cleanList(data.findings) : []
					const counts = summarize(list)
					if (quiet !== true) {
						setToast({
							ok: counts.high === 0,
							text: counts.high === 0
								? (counts.medium === 0 ? t('toastScanOk') : t('toastScanOkMedium', { count: counts.medium }))
								: t('toastScanHigh', { count: counts.high }),
						})
					}
				}, (reason) => {
					setError(reason !== null && reason !== undefined && reason.message === 'timeout' ? 'timeout' : failureText(reason))
				}).then(() => { setLoading(false) })
				api.history().then((data) => {
					setHistory(data !== null ? cleanList(data.entries) : [])
				}, () => { /* 历史读不到不影响体检 */ })
			}, [t])

			// 打开面板只读「上次体检」的落盘结果，不主动扫描；点「体检」才真正跑检查。
			const loadCached = React.useCallback(() => {
				api.history().then((data) => {
					setHistory(data !== null ? cleanList(data.entries) : [])
				}, () => { /* 忽略 */ })
				api.cached().then((data) => {
					const list = data !== null ? cleanList(data.findings) : []
					if (list.length > 0 || (data !== null && typeof data.scannedAt === 'number')) {
						setStatus({ findings: list, summary: data.summary, environment: data !== null ? data.environment : null })
						setScannedAt(data.scannedAt)
					}
				}, () => { /* 缓存读不到就显示"尚未体检" */ })
			}, [])

			React.useEffect(() => { loadCached() }, [loadCached])

			const showToast = (ok, text, kind) => setToast({ ok, text, kind })
			const failureText = (reason) => {
				const message = messageOf(reason)
				return message === 'timeout' ? t('errorTimeout') : message
			}

			const onCheckUpdate = () => {
				setUpdateBusy(true)
				api.update().then((data) => {
					setUpdateInfo(data)
					if (data !== null && data.ok === true && data.newer === true) {
						showToast(true, t('toastUpdateFound', { latest: data.latest, current: data.current }))
					} else if (data !== null && data.ok === true) {
						showToast(true, t('toastUpdateNone', { current: data.current }))
					} else {
						showToast(false, String(data !== null && data.message ? data.message : 'error'))
					}
				}, (reason) => {
					showToast(false, t('toastUpdateFail', { message: failureText(reason) }))
				}).then(() => { setUpdateBusy(false) })
			}

			const onOpenRelease = () => {
				const url = updateInfo !== null && typeof updateInfo.url === 'string' ? updateInfo.url : ''
				api.openRelease(url).then((data) => {
					showToast(data !== null && data.ok === true, String(data !== null && data.message ? data.message : 'OK'))
				}, (reason) => {
					showToast(false, t('toastUpdateFail', { message: failureText(reason) }))
				})
			}

			const onReport = () => {
				setReportBusy(true)
				api.report().then((data) => {
					setReport({ markdown: String(data.markdown || '') })
					showToast(true, t('toastReportOk'))
				}, (reason) => {
					showToast(false, t('toastReportFail', { message: failureText(reason) }))
				}).then(() => { setReportBusy(false) })
			}

			const onCopyReport = () => {
				const text = report !== null ? String(report.markdown) : ''
				try {
					navigator.clipboard.writeText(text).then(() => {
						showToast(true, t('toastCopyOk'))
					}, () => {
						showToast(false, t('toastCopyFail'))
					})
				} catch (reason) {
					showToast(false, t('toastCopyFail') + ' ' + failureText(reason))
				}
			}

			const onSaveReport = () => {
				api.saveReport().then((data) => {
					showToast(data !== null && data.ok === true, String(data !== null && data.message ? data.message : 'OK'))
				}, (reason) => {
					showToast(false, t('toastSaveFail', { message: failureText(reason) }))
				})
			}

			const onDiffReport = () => {
				api.saveDiff().then((data) => {
					showToast(data !== null && data.ok === true, String(data !== null && data.message ? data.message : 'OK'))
				}, (reason) => {
					showToast(false, t('toastDiffFail', { message: failureText(reason) }))
				})
			}

			const onTestNotify = () => {
				try {
					if (typeof Notification !== 'function') {
						showToast(false, t('toastNotifyUnsupported'))
						return
					}
					const state = String(Notification.permission)
					systemNotify(t('title'), t('testNotify'))
					showToast(true, t('toastNotify', { state }))
				} catch (reason) {
					showToast(false, t('toastNotifyFail', { message: failureText(reason) }))
				}
			}

			const onRescue = () => {
				// 网页版是最后一招：还有能一键修的问题时，先在原地确认一次，再点才放行。
				const current = status !== null ? cleanList(status.findings) : []
				const ids = []
				for (const item of current) {
					if (typeof item.fixId === 'string' && item.fixId.length > 0 && !ids.includes(item.fixId)) ids.push(item.fixId)
				}
				if (!rescueArmed && ids.length > 0) {
					setRescueArmed(true)
					showToast(false, t('toastRescueArmed', { count: ids.length }), 'rescue')
					return
				}
				setRescueArmed(false)
				setRescuing(true)
				api.rescue().then((result) => {
					const ok = result !== null && result.ok === true
					const text = String(result !== null && result.message ? result.message : 'OK')
					showToast(ok, text)
				}, (reason) => {
					showToast(false, t('toastRescueFail', { message: failureText(reason) }))
				}).then(() => {
					setRescuing(false)
					notifyStatusChanged()
					refresh(undefined, true)
				})
			}
			const onFix = (fixId, params) => {
				if (typeof fixId !== 'string' || fixId.length === 0) return
				if (fixId === 'allow-plugin-version' && typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t('confirmAllowPlugin'))) return
				if (fixId === 'revoke-plugin-version' && typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t('confirmRevokePlugin'))) return
				if (fixId === 'restore-profile-snapshot' && typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t('confirmRestoreProfileSnapshot'))) return
				setPending(fixId)
				api.fix(fixId, false, params).then((result) => {
					const ok = result !== null && result.ok === true
					const text = String(result !== null && result.message ? result.message : 'OK')
					const backup = result !== null && typeof result.backup === 'string' ? result.backup : ''
					setLastFix({ ok, message: text, backup, at: Date.now() })
					showToast(ok, text)
					if (!ok) setOpenSections((previous) => ({ ...previous, history: true }))
					if (ok) {
						// 修好先本地摘掉这张卡，避免"修复完成但按钮还在"。
						setStatus((previous) => previous === null ? previous : {
							...previous,
							findings: cleanList(previous.findings).filter(item => item.fixId !== fixId),
						})
					}
				}, (reason) => {
					const text = t('toastFixRequestFail', { message: failureText(reason) })
					setLastFix({ ok: false, message: text, backup: '', at: Date.now() })
					showToast(false, text)
					setOpenSections((previous) => ({ ...previous, history: true }))
				}).then(() => {
					setPending(null)
					notifyStatusChanged()
					refresh(true, true)
				})
			}
			const onSnapshot = () => {
				if (snapBusy) return
				setSnapBusy(true)
				api.snapshot().then((result) => {
					const ok = result !== null && result.ok === true
					showToast(ok, ok ? t('toastSnapshotOk', { path: String(result.path || '') }) : t('toastSnapshotFail', { message: String(result !== null && result.message ? result.message : 'unknown') }))
					if (ok) refresh(true, true)
				}, (reason) => showToast(false, t('toastSnapshotFail', { message: failureText(reason) }))).then(() => setSnapBusy(false))
			}
			const onRestoreSnapshot = () => {
				const env = status !== null && status.environment !== undefined ? status.environment : null
				const latest = env !== null && Array.isArray(env.snapshots) && env.snapshots.length > 0 ? env.snapshots[0] : null
				if (latest === null || typeof latest.id !== 'string') { showToast(false, t('toastRestoreFail', { message: '没有可用快照' })); return }
				if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t('confirmRestoreSnapshot'))) return
				setSnapBusy(true)
				api.restoreSnapshot(latest.id).then((result) => {
					const ok = result !== null && result.ok === true
					showToast(ok, ok ? t('toastRestoreOk', { message: String(result.message || '') }) : t('toastRestoreFail', { message: String(result !== null && result.message ? result.message : 'unknown') }))
					if (ok) refresh(true, true)
				}, (reason) => showToast(false, t('toastRestoreFail', { message: failureText(reason) }))).then(() => setSnapBusy(false))
			}
			const onSafeRescue = () => {
				if (rescuing) return
				if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(t('confirmSafeRescue'))) return
				setRescuing(true)
				api.safeRescue().then((result) => {
					const ok = result !== null && result.ok === true
					const text = String(result !== null && result.message ? result.message : 'OK')
					showToast(ok, ok ? text : t('toastSafeRescueFail', { message: text }), 'rescue')
				}, (reason) => showToast(false, t('toastSafeRescueFail', { message: failureText(reason) }), 'rescue')).then(() => { setRescuing(false); notifyStatusChanged(); refresh(undefined, true) })
			}
			const onFixAll = () => {
				if (fixAll !== null || loading) return
				const all = status !== null ? cleanList(status.findings) : []
				const ids = []
				for (const item of all) {
					if (typeof item.fixId === 'string' && item.fixId.length > 0 && !ids.includes(item.fixId)) ids.push(item.fixId)
				}
				if (ids.length === 0) return
				fixAllCancel.current = false
				setFixAll({ done: 0, total: ids.length })
				setRescueArmed(false)
				let ok = 0
				let failed = 0
				let cancelled = false
				const finish = () => {
					setFixAll(null)
					setCancelling(false)
					const success = failed === 0 && !cancelled
					const text = cancelled ? t('toastFixCanceled') : t('toastFixAll', { ok, failed })
					setLastFix({ ok: success, message: text, backup: '', at: Date.now() })
					showToast(cancelled ? true : failed === 0, text)
					systemNotify(t('title'), text)
					if (failed > 0) setOpenSections((previous) => ({ ...previous, history: true }))
					notifyStatusChanged()
					refresh(true, true)
				}
				const step = (index) => {
					if (fixAllCancel.current === true) { cancelled = true; finish(); return }
					if (index >= ids.length) { finish(); return }
					setFixAll({ done: index, total: ids.length })
					api.fix(ids[index], true).then((result) => {
						if (result !== null && result.ok === true) ok += 1
						else failed += 1
						step(index + 1)
					}, () => {
						failed += 1
						step(index + 1)
					})
				}
				step(0)
			}
			const onCopyBackup = (path) => {
				const text = String(path)
				try {
					navigator.clipboard.writeText(text).then(() => showToast(true, t('copyPath') + '  ' + text, 'copy'), () => showToast(false, t('toastCopyFail')))
				} catch (reason) { showToast(false, t('toastCopyFail')) }
			}

			const onCopyFinding = (item) => {
				const parts = [String(item.title)]
				if (item.detail !== undefined && item.detail !== null && String(item.detail).length > 0) parts.push(String(item.detail))
				if (item.path !== undefined && item.path !== null && String(item.path).length > 0) parts.push('路径：' + String(item.path))
				const text = parts.join('\n')
				try {
					navigator.clipboard.writeText(text).then(() => showToast(true, t('copyInfo') + '  ' + String(item.title), 'copy'), () => showToast(false, t('toastCopyFail')))
				} catch (reason) { showToast(false, t('toastCopyFail')) }
			}

			const onReportForItem = () => {
				setOpenSections((previous) => ({ ...previous, tools: true }))
				onReport()
			}

			const openHistory = () => {
				setOpenSections((previous) => ({ ...previous, history: true }))
				const node = historyRef.current
				if (node !== null && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'start', behavior: 'smooth' })
			}

			const toggleSection = (name) => {
				setOpenSections((previous) => {
					const next = { ...previous, [name]: previous[name] !== true }
					writePrefs({ history: next.history === true, tools: next.tools === true, env: next.env === true, info: next.info === true })
					return next
				})
			}

			const toggleDetail = (key) => {
				setExpanded((previous) => ({ ...previous, [key]: previous[key] !== true }))
			}

			const all = status !== null ? cleanList(status.findings) : []
			const findings = all.slice().sort((left, right) => severityRank(left.severity) - severityRank(right.severity))
			const counts = summarize(findings)
			const noticeCount = findings.length - counts.high - counts.medium
			const env = status !== null && status.environment !== undefined ? status.environment : null
			const fixableIds = []
			for (const item of findings) {
				if (typeof item.fixId === 'string' && item.fixId.length > 0 && !fixableIds.includes(item.fixId)) fixableIds.push(item.fixId)
			}
			const fixableCount = fixableIds.length
			const busy = loading || pending !== null || fixAll !== null || rescuing

			const statusTag = (() => {
				if (error !== null) return h(Tag, { className: 'dshdr-tag', text: t('statusUnreadable') })
				if (loading) return h(Tag, { className: 'dshdr-tag dshdr-tag-busy', text: t('statusChecking') })
				if (status === null) return h(Tag, { className: 'dshdr-tag', text: t('statusEmpty') })
				if (counts.high > 0) return h(Tag, { className: 'dshdr-tag dshdr-tag-high', text: t('statusHigh', { count: counts.high }) })
				if (counts.medium > 0) return h(Tag, { className: 'dshdr-tag dshdr-tag-medium', text: t('statusMedium', { count: counts.medium }) })
				return h(Tag, { className: 'dshdr-tag dshdr-tag-ok', text: t('statusOk') })
			})()

			const renderRows = (list, prefix) => list.map((item, index) => {
				const key = prefix + '-' + String(item.id) + '-' + index
				const detail = item.detail !== undefined && item.detail !== null ? String(item.detail) : ''
				const long = detail.length > 110
				const opened = expanded[key] === true
				const fixable = typeof item.fixId === 'string' && item.fixId.length > 0
				const rescueItem = String(item.id) === 'rescue-instance-dead'
				const actions = []
				if (fixable && fixAll === null) {
					actions.push(h('button', {
						key: 'fix',
						type: 'button',
						className: 'dshdr-btn dshdr-btn-sm',
						disabled: busy,
						'aria-label': t('ariaFixItem', { name: String(item.title) }),
						onClick: () => onFix(item.fixId, item.params),
					}, pending === item.fixId ? t('fixing') : t('fix')))
				}
				if (!fixable) {
					if (rescueItem) {
						actions.push(h('button', {
							key: 'rescue',
							type: 'button',
							className: 'dshdr-btn dshdr-btn-sm',
							disabled: busy,
							onClick: onRescue,
						}, rescuing ? t('rescueBusy') : t('rescue')))
					}
					actions.push(h('button', {
						key: 'copy',
						type: 'button',
						className: 'dshdr-btn dshdr-btn-sm',
						'aria-label': t('ariaCopyItem', { name: String(item.title) }),
						onClick: () => onCopyFinding(item),
					}, t('copyInfo')))
					actions.push(h('button', {
						key: 'report',
						type: 'button',
						className: 'dshdr-btn dshdr-btn-sm dshdr-btn-ghost',
						onClick: onReportForItem,
					}, t('reportForItem')))
				}
				return h('li', { key, className: 'dshdr-row' },
					h('div', { className: 'dshdr-rowmain' },
						h('div', { className: 'dshdr-rowtop' },
							h(Tag, { className: severityTagClass(item.severity), text: item.severity === 'high' ? t('levelHigh') : item.severity === 'medium' ? t('levelMedium') : t('levelLow') }),
							h('span', { className: 'dshdr-rowtitle' }, String(item.title)),
							actions.length > 0
								? h('span', { className: 'dshdr-rowaction', style: { marginLeft: 'auto' } }, actions)
								: null),
						detail.length > 0
							? h('p', { className: 'dshdr-rowdetail', 'data-open': opened ? '' : undefined }, detail)
							: null,
						long
							? h('button', { type: 'button', className: 'dshdr-link', 'aria-expanded': opened, onClick: () => toggleDetail(key) }, opened ? t('collapse') : t('expand'))
							: null,
						item.path !== undefined && item.path !== null && String(item.path).length > 0
							? h('div', { className: 'dshdr-rowpath', title: String(item.path) }, String(item.path))
							: null))
			})

			const attention = findings.filter(item => item.severity === 'high' || item.severity === 'medium')
			const notices = findings.filter(item => item.severity !== 'high' && item.severity !== 'medium')
			const attentionRows = renderRows(attention, 'attention')
			const noticeRows = renderRows(notices, 'notice')
			// 修复录：按天分组；服务器已按最新在前返回。
			const historyNodes = []
			let lastDay = null
			for (let index = 0; index < history.length; index += 1) {
				const entry = history[index]
				const label = dayLabel(entry.at, t)
				if (label !== lastDay) {
					lastDay = label
					historyNodes.push(h('div', { key: 'day-' + index, className: 'dshdr-day' }, label))
				}
				const ok = entry.ok === true
				historyNodes.push(h('div', { key: 'h-' + index, className: 'dshdr-histrow' },
					h('span', { className: 'dshdr-dot' + (ok ? '' : ' dshdr-dot-bad'), 'aria-hidden': true }),
					h('div', { className: 'dshdr-histmain' },
						h('div', { className: 'dshdr-histtop' },
							h('span', { className: 'dshdr-histname' }, fixLabel(entry.id, t)),
							h('span', { className: 'dshdr-histtime' }, ok ? t('historyOk') + ' · ' + timeText(entry.at) : t('historyFail') + ' · ' + timeText(entry.at))),
						entry.message !== undefined && entry.message !== null && String(entry.message).length > 0
							? h('div', { className: 'dshdr-histmsg' }, String(entry.message))
							: null,
						entry.backup !== undefined && entry.backup !== null && String(entry.backup).length > 0
							? h('div', { className: 'dshdr-backupline' },
								h('code', null, t('historyBackup', { path: String(entry.backup) })),
								h('button', { type: 'button', className: 'dshdr-btn dshdr-btn-sm dshdr-btn-ghost', onClick: () => onCopyBackup(entry.backup) }, t('copyPath')))
							: null)))
			}

			const newest = history.length > 0 ? history[0] : null
			const failedCount = history.filter(entry => entry.ok !== true).length
			const historyMeta = history.length === 0
				? null
				: t('historyCount', { count: history.length })
					+ (failedCount > 0 ? ' · ' + t('historyFailCount', { count: failedCount }) : '')
					+ (newest !== null ? ' · ' + t('historyLast', { time: relativeText(newest.at, t) }) : '')

			const envSnapshots = env !== null && Array.isArray(env.snapshots) ? env.snapshots : []
			const latestSnapshot = envSnapshots.length > 0 ? envSnapshots[0] : null
			const envRows = env === null ? [] : [
				h('div', { key: 'home', className: 'dshdr-kv' }, h('dt', null, t('envDshHome')), h('dd', null, String(env.dshHome))),
				h('div', { key: 'desktop', className: 'dshdr-kv' }, h('dt', null, t('envDesktop')), h('dd', null, String(env.desktop))),
				h('div', { key: 'profiles', className: 'dshdr-kv' }, h('dt', null, t('envProfiles')), h('dd', null, Array.isArray(env.profiles) ? env.profiles.join(t('listSeparator')) : '')),
				h('div', { key: 'node', className: 'dshdr-kv' }, h('dt', null, t('envNode')), h('dd', null, String(env.node) + (env.electron ? ' · Electron ' + String(env.electron) : ''))),
				h('div', { key: 'packs', className: 'dshdr-kv' }, h('dt', null, t('envPacks')), h('dd', null, Array.isArray(env.packs) && env.packs.length > 0 ? env.packs.join(t('listSeparator')) : t('envPacksNone'))),
				h('div', { key: 'snapshots', className: 'dshdr-kv' }, h('dt', null, t('envSnapshots')), h('dd', null, latestSnapshot === null ? t('envPacksNone') : String(latestSnapshot.createdAt) + ' · ' + String(latestSnapshot.path))),
			]

			const toolButtons = [
				h('button', { key: 'update', type: 'button', className: 'dshdr-btn dshdr-btn-ghost', onClick: onCheckUpdate, disabled: updateBusy }, updateBusy ? t('checkingUpdate') : t('checkUpdate')),
				h('button', { key: 'report', type: 'button', className: 'dshdr-btn dshdr-btn-ghost', onClick: onReport, disabled: reportBusy }, reportBusy ? t('reportBusy') : t('report')),
				rescueArmed
					? h('span', { key: 'rescue-confirm', className: 'dshdr-actions' },
						h('button', { type: 'button', className: 'dshdr-btn dshdr-btn-sm dshdr-btn-primary', onClick: onRescue, disabled: rescuing }, t('rescueConfirm')),
						h('button', { type: 'button', className: 'dshdr-btn dshdr-btn-sm', onClick: () => { setRescueArmed(false); setToast(null) } }, t('cancel')))
					: h('button', { key: 'rescue', type: 'button', className: 'dshdr-btn dshdr-btn-ghost', onClick: onRescue, disabled: rescuing }, rescuing ? t('rescueBusy') : t('rescue')),
				h('button', { key: 'snapshot', type: 'button', className: 'dshdr-btn dshdr-btn-ghost', onClick: onSnapshot, disabled: snapBusy }, snapBusy ? t('snapshotBusy') : t('snapshot')),
				h('button', { key: 'restore', type: 'button', className: 'dshdr-btn dshdr-btn-ghost', onClick: onRestoreSnapshot, disabled: snapBusy || latestSnapshot === null }, t('restoreSnapshot')),
				h('button', { key: 'safe-rescue', type: 'button', className: 'dshdr-btn dshdr-btn-ghost', onClick: onSafeRescue, disabled: rescuing }, rescuing ? t('safeRescueBusy') : t('safeRescue')),
				h('button', { key: 'diff', type: 'button', className: 'dshdr-btn dshdr-btn-ghost', onClick: onDiffReport }, t('diffReport')),
				h('button', { key: 'notify', type: 'button', className: 'dshdr-btn dshdr-btn-ghost', onClick: onTestNotify }, t('testNotify')),
			]

			return h('div', { className: 'dshdr-page' },
				h('style', { key: 'dshdr-css' }, CSS),
				h('div', { className: 'dshdr-scroll', ref: scrollRef, onScroll },
					h('div', { className: 'dshdr-pagebar', 'data-compact': compact ? '' : undefined },
						h('header', { className: 'dshdr-pagehead', 'data-window-drag': true },
							h('div', { className: 'dshdr-heading' },
								h('div', { className: 'dshdr-titlerow' },
									h('h1', { className: 'dshdr-title' }, t('title')),
									statusTag),
								h('p', { className: 'dshdr-intro' }, h('span', null, t('intro')))),
							h('div', { className: 'dshdr-toolbar', 'aria-busy': busy ? 'true' : undefined },
								fixableCount > 0
									? h('button', {
										type: 'button',
										className: 'dshdr-btn dshdr-btn-primary',
										onClick: onFixAll,
										disabled: busy,
										'aria-label': t('ariaFixAll'),
									}, fixAll !== null ? t('fixAllBusy', { done: fixAll.done, total: fixAll.total }) : t('fixAll', { count: fixableCount }))
									: null,
								fixAll !== null
									? h('button', { type: 'button', className: 'dshdr-btn', disabled: cancelling, onClick: () => { setCancelling(true); fixAllCancel.current = true } }, cancelling ? t('fixCancelling') : t('fixCancel'))
									: null,
								h('button', {
									type: 'button',
									className: 'dshdr-btn',
									onClick: () => refresh(true),
									disabled: busy,
									'aria-label': t('ariaRescan'),
								}, loading ? t('scanning') : (scannedAt === null && status === null ? t('scan') : t('rescan')))))),
					h('div', { className: 'dshdr-body' },
						h('div', { className: 'dshdr-content' },
							h('span', { className: 'dshdr-sr-only', role: 'status', 'aria-live': 'polite' },
								fixAll !== null
									? t('fixAllBusy', { done: fixAll.done, total: fixAll.total })
									: (toast !== null ? String(toast.text) : '')),
							toast !== null
								? h(Banner, {
									ok: toast.ok === true,
									text: String(toast.text),
									action: h('button', { type: 'button', className: 'dshdr-btn dshdr-btn-sm dshdr-btn-ghost', onClick: () => setToast(null) }, t('close')),
								})
								: null,

							error !== null
								? h(Banner, {
									ok: false,
									text: t('errorLoad', { message: error === 'timeout' ? t('errorTimeout') : error }),
									action: h('button', { type: 'button', className: 'dshdr-btn dshdr-btn-sm', onClick: () => refresh(true), disabled: loading }, loading ? t('scanning') : t('retry')),
								})
								: null,

							updateInfo !== null && updateInfo.ok === true && updateInfo.newer === true
								? h('div', { className: 'dshdr-report' },
									h('div', { className: 'dshdr-reporthead' },
										h('span', { className: 'dshdr-reporttitle' }, t('updateAvailable', { version: String(updateInfo.latest) })),
										h('button', { type: 'button', className: 'dshdr-btn dshdr-btn-sm dshdr-btn-primary', onClick: onOpenRelease }, t('openRelease')),
										h('button', { type: 'button', className: 'dshdr-btn dshdr-btn-sm', onClick: () => setUpdateInfo(null) }, t('ignore'))),
									h('div', { className: 'dshdr-histmsg' }, t('updateCurrent', { current: String(updateInfo.current) })
										+ (updateInfo.publishedAt ? ' · ' + dateTimeText(updateInfo.publishedAt) : '')))
								: null,

							status !== null
								? h('div', { className: 'dshdr-summary' },
									h('div', { className: 'dshdr-metric' + (counts.high > 0 ? ' dshdr-metric-high' : '') },
										h('b', null, String(counts.high)), h('span', null, t('metricHigh'))),
									h('div', { className: 'dshdr-metric' + (counts.medium > 0 ? ' dshdr-metric-medium' : '') },
										h('b', null, String(counts.medium)), h('span', null, t('metricMedium'))),
									h('div', { className: 'dshdr-metric' }, h('b', null, String(fixableCount)), h('span', null, t('metricFixable'))),
									h('div', { className: 'dshdr-summary-note' },
										h('span', null, scannedAt !== null ? t('lastScan', { time: new Date(scannedAt).toLocaleString() }) : t('neverScanned')),
										counts.high === 0 && counts.medium === 0
											? h('span', null, findings.length === 0 ? t('summaryClean') : t('summaryInfoOnly', { count: findings.length }))
											: null))
								: null,

							lastFix !== null
								? h('div', { className: 'dshdr-lastfix' + (lastFix.ok === true ? '' : ' dshdr-lastfix-bad') },
									h('div', { className: 'dshdr-lastfix-head' },
										h(Tag, { className: lastFix.ok === true ? 'dshdr-tag dshdr-tag-ok' : 'dshdr-tag dshdr-tag-high', text: lastFix.ok === true ? t('historyOk') : t('historyFail') }),
										h('span', { className: 'dshdr-lastfix-title' }, t('lastFixTitle')),
										h('span', { className: 'dshdr-action', style: { marginLeft: 'auto' } },
											h('button', { type: 'button', className: 'dshdr-btn dshdr-btn-sm dshdr-btn-ghost', onClick: openHistory }, t('viewHistory')))),
									h('div', { className: 'dshdr-lastfix-msg' }, String(lastFix.message)),
									lastFix.backup.length > 0
										? h('div', { className: 'dshdr-backupline' },
											h('code', null, t('historyBackup', { path: lastFix.backup })),
											h('button', { type: 'button', className: 'dshdr-btn dshdr-btn-sm dshdr-btn-ghost', onClick: () => onCopyBackup(lastFix.backup) }, t('copyPath')))
										: null)
								: null,

							loading && status === null
								? h('div', { className: 'dshdr-skeleton', 'aria-hidden': true },
									h('div', { className: 'dshdr-skelrow' }),
									h('div', { className: 'dshdr-skelrow' }),
									h('div', { className: 'dshdr-skelrow' }))
								: null,

							!loading && status === null && error === null
								? h('div', { className: 'dshdr-empty' },
										h('p', { className: 'dshdr-emptytitle' }, t('initialEmptyTitle')),
										h('p', { className: 'dshdr-emptydesc' }, t('initialEmptyDesc')))
								: null,

							!loading && status !== null && findings.length === 0
								? h('div', { className: 'dshdr-empty' },
									h('p', { className: 'dshdr-emptytitle' }, t('findingsEmptyTitle')),
									h('p', { className: 'dshdr-emptydesc' }, t('findingsEmptyDesc')))
								: null,

							attention.length > 0
								? h('section', { className: 'dshdr-group', 'aria-label': t('findingsTitle') },
									h('div', { className: 'dshdr-grouphead' },
										h('h2', { className: 'dshdr-grouptitle' }, t('findingsTitle')),
										h('span', { className: 'dshdr-groupmeta' }, t('findingsCount', { count: attention.length }))),
									h('ul', { className: 'dshdr-list' }, attentionRows))
								: null,

							notices.length > 0
								? h(Disclosure, {
									t,
									title: t('infoTitle'),
									meta: t('findingsCount', { count: notices.length }),
									open: openSections.info,
									onToggle: () => toggleSection('info'),
								},
									h('ul', { className: 'dshdr-list' }, noticeRows),
									h('div', { className: 'dshdr-emptydesc' }, t('infoHint')))
								: null,

														h(Disclosure, {
								t,
								title: t('historyTitle'),
								nodeRef: historyRef,
								meta: historyMeta,
								open: openSections.history,
								onToggle: () => toggleSection('history'),
							},
								history.length === 0
									? h('div', { className: 'dshdr-emptydesc' }, t('historyEmpty'))
									: h('div', { className: 'dshdr-scrollbox', role: 'region', tabIndex: 0, 'aria-label': t('historyTitle') }, historyNodes)),

							h(Disclosure, {
								t,
								title: t('toolsTitle'),
								nodeRef: toolsRef,
								open: openSections.tools,
								onToggle: () => toggleSection('tools'),
							},
								h('div', { className: 'dshdr-emptydesc' }, t('toolsDesc')),
								h('div', { className: 'dshdr-actions' }, toolButtons),
								rescueArmed
									? h('div', { className: 'dshdr-emptydesc' }, t('rescueArmedHint', { count: fixableCount }))
									: null,
								report !== null
									? h('div', { className: 'dshdr-report' },
										h('div', { className: 'dshdr-reporthead' },
											h('span', { className: 'dshdr-reporttitle' }, t('reportTitle')),
											h('button', { type: 'button', className: 'dshdr-btn dshdr-btn-sm', onClick: onCopyReport }, t('copy')),
											h('button', { type: 'button', className: 'dshdr-btn dshdr-btn-sm', onClick: onSaveReport }, t('saveDesktop')),
											h('button', { type: 'button', className: 'dshdr-btn dshdr-btn-sm', onClick: () => setReport(null) }, t('close'))),
										h('div', { className: 'dshdr-histmsg' }, t('reportDesc')),
										h('pre', { className: 'dshdr-pre' }, String(report.markdown)))
									: null),

							h(Disclosure, {
								t,
								title: t('envTitle'),
								meta: '',
								open: openSections.env,
								onToggle: () => toggleSection('env'),
							},
								env === null
								? h('div', { className: 'dshdr-emptydesc' }, t('envAfterScan'))
								: h('dl', { className: 'dshdr-kvlist' }, envRows)),

							h('div', { className: 'dshdr-foot' }, t('footer'))))))
		}

		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, { zh, en, ja: en, es: en, fr: en, de: en, ru: en, pt: en }), 'dsh-doctor: dictionaries')
			const t = ctx.locale.bind(NS)
			ctx.slots.inject('main', () => ctx.slots.register({
				name: 'main',
				key: 'dsh-doctor',
				locale: NS,
				inject: () => ({ t }),
			}, (props) => h(Boundary, null, h(Panel, props))))
			ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
				name: 'sidebar.panellist',
				id: 'dsh-doctor',
				order: 30,
				label: () => t('panelLabel'),
				inject: () => ({ t }),
			}, (props) => h(Boundary, { compact: true }, h(SidebarIcon, props))))
		}

		exports.apply = apply
		exports.inject = ['slots', 'locale']
		exports.__Panel = Panel
		exports.__SidebarIcon = SidebarIcon
		exports.__Boundary = Boundary
		exports.__dictionaries = { zh, en }
		exports.__fixLabelKeys = FIX_LABEL_KEYS
		return module.exports
	},
})

