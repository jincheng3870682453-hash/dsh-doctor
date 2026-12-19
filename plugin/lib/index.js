/**
 * dsh-doctor 的 host 半边。
 *
 * 三件事：
 *   1. 内置检查（桌面 ACL、工作区注册、profile 宿主包、会话、崩溃日志）；
 *   2. 一键修复（优先走 DSH 自己的服务，其次才改文件，全部先备份）；
 *   3. 社区检查包：读 $DSH_HOME/dsh-doctor/checks/*.json，按 docs/protocol.md 声明的
 *      原语执行——贡献者只写数据，不写代码，也没有任何 shell 通道。
 *
 * 设计约束：单条检查/修复失败不影响其它；不碰 DSH 安装目录；写操作先备份再复检。
 */
import { existsSync, readFileSync, readdirSync, renameSync, copyFileSync, statSync, lstatSync, realpathSync, writeFileSync, mkdirSync, appendFileSync, openSync, readSync, closeSync, unlinkSync, rmSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { join, dirname, resolve, isAbsolute, relative, sep } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { spawnSync, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import * as zlib from 'node:zlib'

import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { parsePatchEntries, isEntryActive, parseProviders, parseAgentDefault, loopbackEndpoint, disableEntry, remapEffort, setEntryField } from './profile-audit.mjs'

const requireFromHere = createRequire(import.meta.url)

const zstdDecompress = typeof zlib.zstdDecompressSync === 'function' ? zlib.zstdDecompressSync : null
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

const PREFIX = '/dsh-doctor'
const CRITICAL_HOST_PACKAGES = ['dsh-tools', 'dsh-skill', 'schemastery', 'dsh-util-values', 'cordis', 'dsh-settings', 'dsh-llm', 'dsh-credentials', 'dsh-session']

/**
 * 桌面 Low 完整性标签的判据。字段结构固定：ML;flags;rights;;;SID。
 * flags 吸收继承/递归标志（空、ID、CIOI），前缀 (?:AI) 吸收 SACL 自动继承控制位——
 * DSH 直写的标签是 S:(ML;;NW;;;LW)，SetNamedSecurityInfoW 写的读回是 S:AI(ML;CIOI;NW;;;ME)。
 */
const LOW_LABEL_PATTERN = /S:(?:AI)?\(ML;[^;]*;[^;]*;;;LW/

/** 由 apply() 填入；修复时优先用它调 DSH 自己的服务。 */
let hostContext = null

function dshHome() {
	const configured = process.env.DSH_HOME
	if (typeof configured === 'string' && configured.length > 0) return configured
	return join(homedir(), '.dsh')
}

function desktopPath() {
	if (process.platform === 'linux') {
		const xdg = process.env.XDG_DESKTOP_DIR
		if (typeof xdg === 'string' && xdg.length > 0) return xdg
	}
	return join(homedir(), 'Desktop')
}

function appDataDir() {
	return process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
}

function normalizePath(value) {
	return String(value).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

const JSON_MAX_BYTES = 4 * 1024 * 1024

function readJson(path) {
	try {
		const info = statSync(path)
		if (!info.isFile() || info.size > JSON_MAX_BYTES) return null
		return JSON.parse(readFileSync(path, 'utf8'))
	} catch (error) {
		return null
	}
}

function isPlainObject(value) {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isPathInside(child, parent) {
	try {
		const rel = relative(resolve(parent), resolve(child))
		return rel === '' || (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))
	} catch (error) {
		return false
	}
}

function sha256File(path) {
	return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function powershell(command, timeout = 20000) {
	try {
		const result = spawnSync('powershell.exe', [
			'-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command,
		], { windowsHide: true, encoding: 'utf8', timeout })
		return {
			ok: result.status === 0,
			out: typeof result.stdout === 'string' ? result.stdout.trim() : '',
			err: typeof result.stderr === 'string' ? result.stderr.trim() : '',
		}
	} catch (error) {
		return { ok: false, out: '', err: String(error && error.message ? error.message : error) }
	}
}

const isWindows = process.platform === 'win32'

/* ── doctor-sys 桥（P1）：DSH_DOCTOR_SYS 指向引擎 exe 时，ACL/外壳动作优先走它 ── */

function doctorSysPath() {
	const configured = process.env.DSH_DOCTOR_SYS
	if (typeof configured === 'string' && configured.length > 0 && existsSync(configured)) return configured
	// 插件包自带引擎：没有它 PowerShell 读不到 SACL（Low 标签），白图标会漏报。
	const bundled = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'doctor-sys.exe')
	if (existsSync(bundled)) return bundled
	return null
}

/**
 * 调 doctor-sys 原语（CLI 形式，JSON 一行应答）。
 * 返回解析后的应答对象（含 ok:false 的失败应答）；没配/起不来/输出不合法返回 null，
 * 调用方据此回退 PowerShell。协议见 doctor-sys/README.md。
 */
function doctorSys(op, args = {}, timeout = 20000) {
	const exe = doctorSysPath()
	if (exe === null) return null
	const cli = [op]
	for (const [key, value] of Object.entries(args)) {
		if (value === true) cli.push('--' + key)
		else if (value !== false && value !== null && value !== undefined) cli.push('--' + key, String(value))
	}
	try {
		// Windows 上 spawnSync 不能直接跑 .cmd/.bat（EINVAL），必须套 cmd.exe /c。
		// 这样桥接也能接受 .cmd 假引擎/包装脚本（测试与自定义引擎都受益）。
		const isBatch = isWindows && /\.(cmd|bat)$/i.test(exe)
		const command = isBatch ? (process.env.ComSpec || 'cmd.exe') : exe
		const argv = isBatch ? ['/c', exe, ...cli] : cli
		const run = spawnSync(command, argv, { windowsHide: true, encoding: 'utf8', timeout })
		if (run.error || run.status !== 0 || typeof run.stdout !== 'string') return null
		const line = run.stdout.split(/\r?\n/, 1)[0]
		const parsed = JSON.parse(line)
		return typeof parsed === 'object' && parsed !== null ? parsed : null
	} catch (error) {
		return null
	}
}

function rescueRegistryPath() {
	return join(dshHome(), 'dsh-doctor', 'rescue.json')
}

function readRescueRegistry() {
	try { return JSON.parse(readFileSync(rescueRegistryPath(), 'utf8')) } catch (error) { return null }
}

function writeRescueRegistry(value) {
	try {
		mkdirp(dirname(rescueRegistryPath()))
		writeFileSync(rescueRegistryPath(), JSON.stringify(value, null, 2), 'utf8')
	} catch (error) { /* ignore */ }
}

/** 同步探测端口是否还有人在听（netstat / ss），用于识别"上次逃生实例已死"。 */
function portInUse(port) {
	const result = shell(isWindows ? 'netstat -ano' : 'ss -ltn 2>/dev/null || netstat -ltn 2>/dev/null')
	if (!result.ok || result.out.length === 0) return true
	return new RegExp('[:.]' + port + '\\s').test(result.out)
}

/** 跨平台地跑一条系统命令：Windows 用 PowerShell，其它平台用 /bin/sh。 */
function shell(command, timeout = 20000) {
	if (isWindows) return powershell(command, timeout)
	try {
		const result = spawnSync('/bin/sh', ['-lc', command], { encoding: 'utf8', timeout })
		return {
			ok: result.status === 0,
			out: typeof result.stdout === 'string' ? result.stdout.trim() : '',
			err: typeof result.stderr === 'string' ? result.stderr.trim() : '',
		}
	} catch (error) {
		return { ok: false, out: '', err: String(error && error.message ? error.message : error) }
	}
}

function quote(value) {
	return "'" + String(value).replace(/'/g, "''") + "'"
}

function aclSddl(path) {
	if (!isWindows) return ''
	// 引擎优先：一次拿到完整 SDDL（含标签），比再开一个 PowerShell 快一个数量级。
	const viaEngine = doctorSys('acl-read', { path })
	if (viaEngine !== null && viaEngine.ok === true && viaEngine.data && typeof viaEngine.data.sddl === 'string') {
		return viaEngine.data.sddl
	}
	const result = powershell('[Console]::Out.Write((Get-Acl -LiteralPath ' + quote(path) + ').Sddl)')
	return result.ok ? result.out : ''
}

function latestWriteMs(dir) {
	let newest = 0
	try {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const full = join(dir, entry.name)
			try {
				if (entry.isDirectory()) newest = Math.max(newest, latestWriteMs(full))
				else newest = Math.max(newest, statSync(full).mtimeMs)
			} catch (error) { /* 单个条目失败忽略 */ }
		}
	} catch (error) { /* 目录不可读忽略 */ }
	return newest
}

function finding(id, severity, title, detail, path, fixId, source) {
	return {
		id,
		severity,
		title,
		detail,
		path: path === undefined ? '' : path,
		fixId: fixId === undefined ? null : fixId,
		source: source === undefined ? 'builtin' : source,
	}
}

function readDirNames(dir) {
	try {
		return readdirSync(dir, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name)
	} catch (error) {
		return []
	}
}

/* ── 工作区 ─────────────────────────────────────────────────────────── */

function workspaceFile() {
	return join(dshHome(), 'storages', 'workspace.json')
}

function readWorkspaceRegistry() {
	let raw = ''
	try { raw = readFileSync(workspaceFile(), 'utf8') } catch (error) { return null }
	let data = null
	try { data = JSON.parse(raw) } catch (error) { return null }
	const table = data && data.tables && data.tables.workspaces ? data.tables.workspaces : {}
	const list = []
	for (const [id, record] of Object.entries(table)) {
		if (record && typeof record.path === 'string') list.push({ id, path: record.path, title: record.title })
	}
	return { data, list }
}

function workspaceRisk(path) {
	const target = normalizePath(path)
	const home = normalizePath(homedir())
	if (target.length === 0 || home.length === 0) return null
	const risky = [
		[home, '用户目录本身'],
		[normalizePath(desktopPath()), '桌面本身'],
		[home + '/documents', '文档目录'],
		[home + '/downloads', '下载目录'],
		[home + '/pictures', '图片目录'],
	]
	for (const [candidate, label] of risky) {
		if (target === candidate) return label
	}
	if (/^[a-z]:$/.test(target) || target === '/') return '整个盘根'
	return null
}

function riskyWorkspaces() {
	const registry = readWorkspaceRegistry()
	if (registry === null) return []
	return registry.list.filter(workspace => workspaceRisk(workspace.path) !== null)
}

/* ── 内置检查 ───────────────────────────────────────────────────────── */

function checkDesktopAcl() {
	const findings = []
	const desktop = desktopPath()
	if (!existsSync(desktop)) return findings
	if (!isWindows) {
		// POSIX 上没有"低完整性标签"这回事；退化成权限位检查，只报不修。
		try {
			const mode = statSync(desktop).mode
			if ((mode & 0o002) !== 0) {
				findings.push(finding('desktop-world-writable', 'medium',
					'桌面目录权限过宽（world-writable）',
					'桌面目录对任意本机账户开放写权限，其他账户可修改桌面内容。建议使用 `chmod o-w` 移除该权限。',
					desktop, null))
			}
		} catch (error) { /* ignore */ }
		return findings
	}
	const sddl = aclSddl(desktop)
	if (sddl.length === 0) {
		// 读不到 ≠ 干净：静默漏报比误报更危险（PS 版一直有这条，这里对齐）。
		findings.push(finding('desktop-acl-unreadable', 'medium',
			'桌面目录 ACL 不可读，完整性标签状态未知',
			'引擎与 PowerShell 均未能读取桌面目录的 SDDL，可能由权限或系统策略导致。请先解决读取问题，再处理图标显示异常。',
			desktop, null))
		return findings
	}
	if (LOW_LABEL_PATTERN.test(sddl)) {
		findings.push(finding('desktop-low-label', 'high',
			'桌面目录完整性标签为 Low',
			'该标签由沙箱授予写权限时写入。资源管理器可能无法加载该目录中的图标，清理图标缓存无效。使用「修复」可恢复为 Medium；能力 ACE 保留，写入不受影响。',
			desktop, 'desktop-label'))
	}
	if (/\(D;[^)]*;;;WD\)/.test(sddl)) {
		findings.push(finding('desktop-everyone-deny', 'medium',
			'桌面目录存在 Everyone 删除拒绝项',
			'该拒绝项由沙箱授权时写入，DSH 不会自动回收。它不影响图标显示，但会阻止对桌面内容的正常清理。使用「修复」可将其移除。',
			desktop, 'desktop-label'))
	}
	return findings
}

function checkWorkspaces() {
	const findings = []
	const registry = readWorkspaceRegistry()
	if (registry !== null) {
		for (const workspace of registry.list) {
			if (existsSync(workspace.path)) continue
			const title = typeof workspace.title === 'string' && workspace.title.length > 0 ? workspace.title : workspace.path
			findings.push(finding('workspace-missing', 'high',
				'工作区目录不存在：' + title,
				'工作区注册表指向的 `' + workspace.path + '` 已不存在。该工作区下的会话启动时将报 '
					+ '`working-directory: directory does not exist`，与插件或模型无关。'
					+ '使用「修复」可按原路径重建空目录；若目录已被移动或重命名，请将内容移回原路径，或重新指向新目录。',
				workspace.path, 'create-workspace-dir'))
		}
	}
	for (const workspace of riskyWorkspaces()) {
		findings.push(finding('workspace-risky-path', 'high',
			'工作区注册在敏感位置：' + workspaceRisk(workspace.path),
			'DSH 每次为该工作区授予沙箱写权限时，都会重新写入 Low 完整性标签与拒绝项，桌面图标异常因此反复出现。将工作区移出注册表可消除该来源；该工作区下的会话文件仍保留在磁盘上。',
			workspace.path, 'workspace-entry'))
	}
	return findings
}

/** 工作区目录被删/改名后，会话会直接跑不起来；按注册表路径把空目录补回来。 */
function fixCreateWorkspaceDir() {
	const registry = readWorkspaceRegistry()
	if (registry === null) return { ok: false, message: '找不到 workspace.json，无法读取工作区注册表。' }
	const missing = registry.list.filter(workspace => !existsSync(workspace.path))
	if (missing.length === 0) return { ok: true, unchanged: true, message: '工作区目录都存在，不需要补。' }
	const created = []
	const failed = []
	for (const workspace of missing) {
		try {
			mkdirSync(workspace.path, { recursive: true })
			created.push(workspace.path)
		} catch (error) {
			failed.push(workspace.path + '（' + String(error && error.message ? error.message : error) + '）')
		}
	}
	const parts = []
	if (created.length > 0) parts.push('已补建 ' + created.length + ' 个工作区目录：' + created.join('、'))
	if (failed.length > 0) parts.push('仍失败：' + failed.join('；'))
	parts.push('目录是空的；项目内容需要你移回原路径，或在工作区设置里重新指向新位置。')
	return { ok: created.length > 0 && failed.length === 0, message: parts.join('。') }
}

function desktopSessionSlug() {
	return '--' + desktopPath().replace(/[:\\/]/g, '-') + '--'
}

function checkDesktopSessions() {
	const findings = []
	const sessionsRoot = join(dshHome(), 'sessions')
	if (!existsSync(sessionsRoot)) return findings
	const slug = desktopSessionSlug()
	for (const name of readDirNames(sessionsRoot)) {
		if (name.toLowerCase() !== slug.toLowerCase()) continue
		const full = join(sessionsRoot, name)
		const newest = latestWriteMs(full)
		const minutes = newest === 0 ? Infinity : Math.round((Date.now() - newest) / 60000)
		const active = minutes < 10
		findings.push(finding('desktop-workspace-session', active ? 'high' : 'low',
			active ? '有会话正将桌面目录作为工作区（10 分钟内有写入）' : '有会话将桌面目录作为工作区',
			'该会话每次写入文件，资源管理器都会重绘整个桌面，表现为图标同时闪烁。最近写入：'
			+ (minutes === Infinity ? '未知' : minutes + ' 分钟前') + '。使用「修复」可将桌面目录从工作区注册表中移除。',
			full, 'workspace-entry'))
	}
	return findings
}

function profileHostDirs() {
	const results = []
	const profilesRoot = join(dshHome(), 'profiles')
	if (!existsSync(profilesRoot)) return results
	const candidates = []
	for (const name of readDirNames(profilesRoot)) {
		const base = join(profilesRoot, name)
		candidates.push(join(base, 'node_modules', '@deepseek-ai'))
		candidates.push(join(base, 'node_modules', '.ignored', '@deepseek-ai'))
	}
	candidates.push(join(profilesRoot, 'node_modules', '@deepseek-ai'))
	for (const candidate of candidates) {
		if (!existsSync(candidate)) continue
		const lower = candidate.toLowerCase()
		if (lower.includes('.ignored') || lower.includes('.stale')) continue
		results.push(candidate)
	}
	return results
}

function hostPackagesIn(dir) {
	return readDirNames(dir).filter(name => CRITICAL_HOST_PACKAGES.includes(name))
}

/**
 * Codex/AppContainer 的 bindflt 映射会在沙箱退出后留下"连 SYSTEM 都打不开"的目录。
 * pnpm 随后读 package.json 就会 EPERM，表现为插件安装失败、重装也没用。
 */
function checkProfileEntryLocked() {
	const findings = []
	const profilesRoot = join(dshHome(), 'profiles')
	if (!existsSync(profilesRoot)) return findings
	const roots = []
	for (const name of readDirNames(profilesRoot)) {
		roots.push(join(profilesRoot, name, 'node_modules'))
	}
	roots.push(join(profilesRoot, 'node_modules'))
	for (const modules of roots) {
		if (!existsSync(modules)) continue
		for (const name of readDirNames(modules)) {
			if (name.startsWith('.') || name.startsWith('@')) continue
			const entry = join(modules, name)
			let locked = false
			try {
				readdirSync(entry)
			} catch (error) {
				const code = error && error.code
				locked = code === 'EACCES' || code === 'EPERM'
			}
			if (!locked) continue
			findings.push(finding('profile-entry-locked', 'high',
				'插件目录不可访问：' + name,
				'`' + entry + '` 无法读取，管理员与 SYSTEM 账户同样受限（Codex/AppContainer 的 bindflt 映射残留）。'
					+ 'pnpm 安装插件时会报 `EPERM: operation not permitted, open ...\\package.json`，重试无效。'
					+ '处理方式：停止并卸载 Codex 沙箱后重启，再以管理员权限运行 takeown/icacls 删除该目录；'
					+ '也可在 DSH 退出后由本工具创建开机自动清理任务。',
				entry, null))
		}
	}
	return findings
}

function checkProfileHostDuplicates() {
	const findings = []
	for (const dir of profileHostDirs()) {
		const hostPackages = hostPackagesIn(dir)
		if (hostPackages.length === 0) continue
		findings.push(finding('profile-host-duplicate', 'high',
			'profile 中存在宿主包副本：' + hostPackages.join(', '),
			'同一进程内存在两份 `dsh-tools` 时会产生重复 Symbol（reading \'prepare\'）；旧版本副本会报 is incompatible with dsh。使用「修复」会将这些副本单独移出，不影响同目录下的合法插件。',
			dir, 'profile-host-dup'))
	}
	return findings
}

function crashLogDir() {
	if (isWindows) return join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), '@deepseek-ai', 'dsh-desktop', 'logs')
	if (process.platform === 'darwin') return join(homedir(), 'Library', 'Logs', '@deepseek-ai', 'dsh-desktop')
	const configHome = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
	return join(configHome, '@deepseek-ai', 'dsh-desktop', 'logs')
}

function checkCrashLogs() {
	const findings = []
	const logDir = crashLogDir()
	if (!existsSync(logDir)) return findings
	let files = []
	try { files = readdirSync(logDir).filter(name => name.startsWith('crash-')) } catch (error) { return findings }
	if (files.length === 0) return findings
	let newest = 0
	for (const name of files) {
		try { newest = Math.max(newest, statSync(join(logDir, name)).mtimeMs) } catch (error) { /* ignore */ }
	}
	const days = newest === 0 ? Infinity : Math.round((Date.now() - newest) / 86400000)
	findings.push(finding('desktop-crash-logs', days <= 7 ? 'medium' : 'low',
		'检测到桌面端崩溃日志：' + files.length + ' 个',
		'最近一次记录时间：' + (newest === 0 ? '未知' : new Date(newest).toLocaleString()) + '。renderer 崩溃通常不包含堆栈信息，只能通过时间关联分析。',
		logDir, null))
	return findings
}

/**
 * 第三方插件在模块加载阶段抛错（ReferenceError/TypeError…）时，DSH 会直接
 * 弹「应用无法启动」。崩溃日志里有插件文件路径，这条检查负责把它指出来。
 */
function checkPluginBootFailure() {
	const findings = []
	const logDir = crashLogDir()
	if (!existsSync(logDir)) return findings
	let files = []
	try { files = readdirSync(logDir).filter(name => name.startsWith('crash-')) } catch (error) { return findings }
	const seen = new Set()
	for (const name of files) {
		let text = ''
		try { text = readFileSync(join(logDir, name), 'utf8').slice(0, 65536) } catch (error) { continue }
		// 第二种：插件在等一个服务，但提供它的插件没装/被禁用/被删了。
		const pendingMatch = /(?:^|\n)\s*([a-z0-9][\w@/.-]*): pending \(waiting for service: ([A-Za-z0-9_$.-]+)\)/i.exec(text)
		if (pendingMatch !== null) {
			const pluginName = pendingMatch[1]
			const serviceName = pendingMatch[2]
			const key = 'pending|' + pluginName + '|' + serviceName
			if (!seen.has(key)) {
				seen.add(key)
				findings.push(finding('plugin-service-pending', 'high',
					'插件等待的服务不存在：' + pluginName + ' → ' + serviceName,
					'启动日志显示 `' + pluginName + '` 持续处于 pending 状态，等待服务 `' + serviceName + '`，但没有已启用的插件提供该服务。'
						+ '通常由提供该服务的插件被卸载、禁用或误删导致（例如 betterSidebar 等共享服务）。'
						+ '处理方式：重新安装或启用提供 `' + serviceName + '` 的插件；或在启动失败对话框中选择「禁用第三方插件、备份 profile patch 并重启」，'
						+ '再禁用或移除 `' + pluginName + '`。崩溃日志：' + name,
					join(logDir, name), null))
			}
			continue
		}
		// 第一种：启动器直接写「<插件>: import failed」，没有文件路径。
		const bootMatch = /(?:^|\n)\s*([a-z0-9][\w@/.-]*): import failed/i.exec(text)
		if (bootMatch !== null) {
			const pluginName = bootMatch[1]
			if (!seen.has('boot|' + pluginName)) {
				seen.add('boot|' + pluginName)
				findings.push(finding('plugin-boot-failure', 'medium',
					'插件启动失败：' + pluginName,
					'崩溃日志显示 `' + pluginName + '` 在启动阶段 import 失败，DSH 宿主未能启动。'
						+ '常见原因为插件正在自更新或重载（文件被替换），或与当前 DSH 版本不兼容。'
						+ '建议先重启一次；若持续出现，请禁用或更新该插件。崩溃日志：' + name,
					join(logDir, name), null))
			}
			continue
		}
		if (!text.includes('file:///')) continue
		const error = /(ReferenceError|TypeError|SyntaxError|RangeError): ([^\r\n]+)/.exec(text)
		if (error === null) continue
		const fileMatch = /file:\/\/\/([^\s)'"]+?\.(?:js|mjs|cjs|ts))/.exec(text)
		if (fileMatch === null) continue
		let filePath = fileMatch[1]
		try { filePath = decodeURIComponent(filePath) } catch (error) { /* 保留原样 */ }
		filePath = filePath.replace(/\//g, '\\')
		if (!/^[A-Za-z]:/.test(filePath)) filePath = filePath.replace(/^\\/, '')
		const key = error[1] + '|' + filePath
		if (seen.has(key)) continue
		seen.add(key)
		findings.push(finding('plugin-boot-failure', 'high',
			'第三方插件启动时崩溃：' + error[2].slice(0, 80),
			'`' + filePath + '` 在模块加载阶段抛出 `' + error[1] + ': ' + error[2] + '`，导致 DSH 宿主无法启动。'
				+ '该问题属于插件代码，与 DSH 本体无关：ESM 为严格模式，引用未声明的变量（例如缺少 `const server = …`）即会触发。'
				+ '处理方式：在启动失败对话框中选择「禁用第三方插件、备份 profile patch 并重启」，再修复、更新或移除该插件。'
				+ '崩溃日志：' + name,
			join(logDir, name), null))
	}
	return findings
}

/* ── 会话 / credentials / patch 层 / PATH ───────────────────────────── */

function decodeZstdFile(path) {
	if (zstdDecompress === null) return null
	let buffer = null
	try { buffer = readFileSync(path) } catch (error) { return null }
	try { return zstdDecompress(buffer).toString('utf8') } catch (error) { /* 试试逐帧解 */ }
	const parts = []
	let start = buffer.indexOf(ZSTD_MAGIC)
	while (start >= 0) {
		const next = buffer.indexOf(ZSTD_MAGIC, start + 4)
		const end = next < 0 ? buffer.length : next
		try { parts.push(zstdDecompress(buffer.subarray(start, end)).toString('utf8')) } catch (error) { /* 跳过坏帧 */ }
		start = next
	}
	return parts.length === 0 ? null : parts.join('\n')
}

/** 扫会话文件里 v4 拒收的旧写法；只读，不改写（改写风险高，留给人工）。 */
function checkLegacySessions() {
	const findings = []
	if (zstdDecompress === null) return findings
	const root = join(dshHome(), 'sessions')
	if (!existsSync(root)) return findings
	const pattern = /"kind"\s*:\s*"plugin"/
	const limit = 80
	let scanned = 0
	for (const name of readDirNames(root)) {
		if (scanned >= limit) break
		const sessionDir = join(root, name)
		let files = []
		try { files = readdirSync(sessionDir).filter(file => file.endsWith('.jsonl.zstd')) } catch (error) { continue }
		for (const file of files) {
			if (scanned >= limit) break
			const full = join(sessionDir, file)
			let size = 0
			try { size = statSync(full).size } catch (error) { continue }
			if (size > 8 * 1024 * 1024) continue
			scanned += 1
			const text = decodeZstdFile(full)
			if (text === null) continue
			if (!pattern.test(text)) continue
			findings.push(finding('session-legacy-kind', 'high',
				'旧会话包含 v4 不接受的 source.kind = "plugin"',
				'打开该会话时迁移将失败，并报 `format v4 message requires a producer-owned source kind`。改写会话文件风险较高，当前版本仅报告，不自动修改。',
				full, null))
			break
		}
	}
	return findings
}

function checkCredentials() {
	const findings = []
	const candidates = [
		join(dshHome(), '.credentials.yaml'),
		join(dshHome(), '.credentials.yml'),
	]
	for (const file of candidates) {
		if (!existsSync(file)) continue
		let head = ''
		try { head = readFileSync(file, 'utf8').slice(0, 4000) } catch (error) { continue }
		const match = head.match(/^\s*version\s*:\s*['"]?([\w.-]+)['"]?\s*$/m)
		if (match === null) {
			findings.push(finding('credentials-no-version', 'medium',
				'凭据文件缺少 version 字段',
				'DSH 启动时依据 version 字段选择凭据解析器；缺少该字段可能导致启动失败。文件：' + file,
				file, null))
		} else if (match[1] !== '1') {
			findings.push(finding('credentials-version', 'low',
				'凭据文件版本为 ' + match[1] + '（当前可用版本为 1）',
				'版本不一致时 DSH 可能报 `declares version ... ; this build reads version 1` 并拒绝加载该文件。',
				file, null))
		}
	}
	return findings
}

/**
 * 读 .credentials.yaml 的 records 映射（key → 原始块）。
 * 每启动/登录如果往同一份文件里追加一条登录 grant，records 会持续增长；
 * 重复 key 还会让严格 YAML 解析失败，表现为 DSH 永久打不开。
 */
function readCredentialRecords() {
	const file = join(dshHome(), '.credentials.yaml')
	if (!existsSync(file)) return null
	let text = ''
	try { text = readFileSync(file, 'utf8') } catch (error) { return null }
	const lines = text.split(/\r?\n/)
	const start = lines.findIndex(line => /^records:\s*$/.test(line))
	if (start < 0) return { file, text, lines, start: -1, records: [] }
	const records = []
	let current = null
	for (let index = start + 1; index < lines.length; index += 1) {
		const line = lines[index]
		if (/^\S/.test(line)) break
		const match = /^  (\S[^:]*):\s*$/.exec(line)
		if (match !== null) {
			if (current !== null) records.push(current)
			current = { key: match[1], block: [line] }
		} else if (current !== null) {
			current.block.push(line)
		}
	}
	if (current !== null) records.push(current)
	return { file, text, lines, start, records }
}

/** 登录 grant 累积 / records 重复 key：DSH 可能启动即失败，先备份再压缩。 */
function checkCredentialRecords() {
	const findings = []
	const parsed = readCredentialRecords()
	if (parsed === null) return findings
	const duplicates = []
	const seen = new Set()
	for (const record of parsed.records) {
		if (seen.has(record.key)) duplicates.push(record.key)
		seen.add(record.key)
	}
	const cookieDb = join(appDataDir(), '@deepseek-ai', 'dsh-desktop', 'Network', 'Cookies')
	let cookieSize = 0
	try { cookieSize = statSync(cookieDb).size } catch (error) { cookieSize = 0 }
	const byteSize = Buffer.byteLength(parsed.text, 'utf8')
	const severity = duplicates.length > 0 || parsed.records.length >= 40 || byteSize > 200 * 1024
		? 'high'
		: (parsed.records.length >= 15 || byteSize > 80 * 1024 ? 'medium' : null)
	if (severity !== null) {
		findings.push(finding('credential-record-bloat', severity,
			'登录凭据记录累积：' + parsed.records.length + ' 条' + (duplicates.length > 0 ? '（含重复 key）' : ''),
			`\`${parsed.file}\` 的 records 共 ${parsed.records.length} 条、${byteSize} 字节`
				+ (duplicates.length > 0 ? '，重复 key：' + duplicates.slice(0, 5).join('、') : '')
				+ '。每次启动或登录可能新增一条 grant，累积到一定数量将导致 DSH 启动失败且难以恢复。'
				+ '使用「修复」会先备份，仅保留每个 key 的最新一条记录；若仍无法启动，可备份并删除凭据文件后重新登录。',
			parsed.file, 'compact-credentials'))
	}
	// 真正会"永久打不开"的是 Electron cookie 库：每次启动换端口就多一条 host 认证 cookie，
	// 攒到约 70 条时请求头超过上限（HTTP 431）→ Web authentication failed。
	if (cookieSize > 64 * 1024) {
		findings.push(finding('electron-cookie-bloat', 'high',
			'Electron cookie 库体积过大：' + Math.round(cookieSize / 1024) + ' KB',
			'`' + cookieDb + '` 会随每次启动累积一条登录 cookie；约 70 条时请求头超出上限（HTTP 431），DSH 报 Web authentication failed 并无法进入。'
				+ '处理方式：完全退出 DSH，备份后删除同目录下的 `Cookies` 与 `Cookies-journal`（下次启动自动重建），再重新打开并登录。'
				+ '也可执行 `dsh-doctor.exe fix -Id clear-cookies`（会先检查 DSH 是否已退出）。',
			cookieDb, null))
	} else if (cookieSize > 32 * 1024) {
		findings.push(finding('electron-cookie-bloat', 'medium',
			'Electron cookie 库偏大：' + Math.round(cookieSize / 1024) + ' KB',
			'`' + cookieDb + '` 可能在累积每次启动写入的登录 cookie，约 70 条时将触发请求头超限（HTTP 431）而无法进入。建议退出 DSH 后执行一次清理。',
			cookieDb, null))
	}
	return findings
}

function fixCompactCredentials() {
	const parsed = readCredentialRecords()
	if (parsed === null || parsed.start < 0) return { ok: false, message: '找不到 ' + join(dshHome(), '.credentials.yaml') + ' 或没有 records 段，不需要压缩。' }
	const latest = new Map()
	for (const record of parsed.records) latest.set(record.key, record)
	if (latest.size === parsed.records.length) return { ok: true, unchanged: true, message: 'records 没有重复 key，不需要压缩。' }
	const backup = join(backupDir(), 'credentials-' + Date.now() + '.yaml')
	try {
		mkdirp(dirname(backup))
		copyFileSync(parsed.file, backup)
	} catch (error) { return { ok: false, message: '备份 credentials 失败：' + String(error && error.message ? error.message : error) } }
	const head = parsed.lines.slice(0, parsed.start + 1)
	const body = []
	for (const record of latest.values()) body.push(...record.block)
	try {
		writeFileAtomic(parsed.file, head.concat(body).join('\n') + '\n')
		const verified = readCredentialRecords()
		if (verified === null || verified.records.length !== latest.size || new Set(verified.records.map(item => item.key)).size !== latest.size) throw new Error('压缩后 records 数量或 key 不符合预期')
	} catch (error) {
		try { copyFileSync(backup, parsed.file) } catch (restoreError) {
			return { ok: false, backup, restored: false, message: '写入或复检失败，且凭据恢复失败，请立即使用备份：' + backup }
		}
		return { ok: false, backup, restored: true, message: '写入或复检失败，已从备份恢复原凭据：' + String(error.message || error) }
	}
	return { ok: true, verified: true, backup, message: '已压缩并复检登录记录：' + parsed.records.length + ' → ' + latest.size + ' 条，备份在 ' + backup + '。DSH 会自动重载凭据。' }
}

function patchBackupNames(profileDir) {	try {
		return readdirSync(profileDir)
			.filter(name => name.startsWith('cordis.patch.yml.bak'))
			.sort()
			.reverse()
	} catch (error) {
		return []
	}
}

/** 崩溃自修复会把 cordis.patch.yml 清空；有备份就说明确实丢过。 */
function checkPatchLayer() {
	const findings = []
	const profilesRoot = join(dshHome(), 'profiles')
	if (!existsSync(profilesRoot)) return findings
	for (const name of readDirNames(profilesRoot)) {
		if (name.includes('.stale')) continue
		const dir = join(profilesRoot, name)
		const backups = patchBackupNames(dir)
		if (backups.length === 0) continue
		const patchFile = join(dir, 'cordis.patch.yml')
		let size = -1
		try { size = statSync(patchFile).size } catch (error) { size = -1 }
		if (size > 2) continue
		findings.push(finding('patch-layer-missing', 'high',
			'profile「' + name + '」的 patch 层为空或缺失',
			'DSH 崩溃自修复会清空 patch 层，主题、模型 provider 与 MCP 配置将全部丢失。可使用「修复」从最近一份备份恢复，恢复前会先备份当前状态。',
			patchFile, 'restore-patch-layer'))
	}
	return findings
}

/**
 * profile 里注册的 stdio MCP server：任何一条加载失败，host 会直接退出，
 * 桌面端表现为「应用无法启动或已意外停止」。这里做启动前的静态体检：
 * 入口文件是否存在、能不能过 `node --check`。
 */
function checkMcpEntries() {
	const findings = []
	const profilesRoot = join(dshHome(), 'profiles')
	if (!existsSync(profilesRoot)) return findings
	let nodeBinary = null
	for (const candidate of ['node', 'node.exe']) {
		const probe = spawnSync(candidate, ['--version'], { encoding: 'utf8', timeout: 5000 })
		if (probe.status === 0) { nodeBinary = candidate; break }
	}
	for (const name of readDirNames(profilesRoot)) {
		if (name.includes('.stale')) continue
		const patchFile = join(profilesRoot, name, 'cordis.patch.yml')
		let text = ''
		try { text = readFileSync(patchFile, 'utf8') } catch (error) { continue }
		const lines = text.split(/\r?\n/)
		lines.forEach((line, index) => {
			if (!line.includes('@deepseek-ai/dsh-mcp-client')) return
			const block = lines.slice(index, index + 40).join('\n')
			for (const match of block.matchAll(/([A-Za-z]:[\\/][^"'\s,]+?\.(?:js|mjs|cjs))/g)) {
				const entry = match[1].replace(/\//g, '\\')
				if (!existsSync(entry)) {
					findings.push(finding('mcp-entry-broken', 'high',
						'MCP server 入口文件不存在：' + entry.split('\\').pop(),
						'profile「' + name + '」注册的 stdio MCP server 缺少入口文件。'
							+ '任一 MCP server 加载失败都会导致 DSH 宿主直接退出，桌面端表现为应用无法启动或已意外停止。'
							+ '处理方式：补回该文件，或从 cordis.patch.yml 中移除对应行。',
						entry, null))
					continue
				}
				if (nodeBinary === null) continue
				const check = spawnSync(nodeBinary, ['--check', entry], { encoding: 'utf8', timeout: 5000 })
				if (check.status !== 0) {
					const reason = String(check.stderr || '').split(/\r?\n/).filter(item => item.trim().length > 0).slice(-2).join(' ')
					findings.push(finding('mcp-entry-broken', 'high',
						'MCP server 入口无法加载：' + entry.split('\\').pop(),
						'`node --check` 校验失败：' + (reason || '未知语法错误') + '。'
							+ 'DSH 启动时只要有任一 MCP server 加载失败，宿主就会直接退出。请修复该文件，或先从 patch 中移除对应行。',
						entry, null))
				}
			}
		})
	}
	return findings
}

/**
 * 启动失败时常见的自救是把 ~/.dsh 改名后重开，DSH 会新建一份干净家目录。
 * 旧目录还在旁边，会话/插件/设置都在里面——这条检查防止"救活了但把数据忘了"。
 */
function checkStaleHomeBackup() {
	const findings = []
	const home = dshHome()
	const parent = dirname(home)
	let names = []
	try { names = readdirSync(parent) } catch (error) { return findings }
	const current = home.toLowerCase()
	for (const name of names) {
		if (!/^\.dsh(?:[._\s-]|$)/i.test(name)) continue
		const path = join(parent, name)
		if (path.toLowerCase() === current) continue
		if (!existsSync(join(path, 'profiles')) && !existsSync(join(path, 'sessions')) && !existsSync(join(path, 'storages'))) continue
		let sessionCount = 0
		try {
			const sessionsDir = join(path, 'sessions')
			if (existsSync(sessionsDir)) {
				for (const workspace of readdirSync(sessionsDir)) {
					try { sessionCount += readdirSync(join(sessionsDir, workspace)).length } catch (error) { /* skip */ }
				}
			}
		} catch (error) { /* skip */ }
		findings.push(finding('stale-home-backup', 'medium',
			'发现旧 DSH 家目录：' + name,
			'当前家目录为 `' + home + '`，同级目录中还存在 `' + path + '`'
				+ (sessionCount > 0 ? '（约 ' + sessionCount + ' 个会话目录）' : '')
				+ '。通常由启动失败时改名旧目录、让 DSH 重建配置导致。'
				+ '建议先保留：需要恢复会话、插件或设置时可从中复制；确认不再需要后再清理。',
			path, null))
	}
	return findings
}

/** storages 下的 JSON 损坏时，相关的启动/加载可能直接失败；这里做只读解析。 */
function checkStorageCorrupt() {
	const findings = []
	const dir = join(dshHome(), 'storages')
	if (!existsSync(dir)) return findings
	let names = []
	try { names = readdirSync(dir) } catch (error) { return findings }
	for (const name of names) {
		if (!name.endsWith('.json')) continue
		const path = join(dir, name)
		let size = 0
		try { size = statSync(path).size } catch (error) { continue }
		if (size > 8 * 1024 * 1024) continue
		try {
			JSON.parse(readFileSync(path, 'utf8'))
		} catch (error) {
			findings.push(finding('storage-corrupt', 'medium',
				'存储文件损坏：' + name,
				'`' + path + '` 不是合法 JSON（' + String(error.message || error).slice(0, 120) + '）。'
					+ 'DSH 启动或加载相关状态时可能失败。处理方式：先备份该文件，再删除使其重建；'
					+ '需要保留数据时，可将文件提供给人工修复。',
				path, null))
		}
	}
	return findings
}

/** PATH 里指向不存在文件的 dsh 命令，是"命令莫名其妙不工作"的常见根。 */
function checkPathVariable() {
	const findings = []
	const listed = shell(isWindows ? 'where.exe dsh' : 'which -a dsh 2>/dev/null || command -v dsh 2>/dev/null')
	if (!listed.ok || listed.out.length === 0) return findings
	const lines = listed.out.split(/\r?\n/).map(line => line.trim()).filter(line => line.length > 0)
	const dead = lines.filter(line => !existsSync(line))
	if (dead.length === 0) return findings
	findings.push(finding('path-dead-dsh', 'medium',
		'PATH 中存在失效的 dsh 命令',
		'PATH 中下列条目指向不存在的文件，可能导致误判 dsh 未安装或版本不正确。请删除或修正对应目录：' + dead.join(' | '),
		'', null))
	return findings
}

/** 上次逃生实例如果已经死了，浏览器里的旧标签页会报 Failed to fetch —— 说明白，别让人以为坏了。 */
function checkRescueInstance() {
	const findings = []
	const registry = readRescueRegistry()
	if (registry === null || typeof registry.port !== 'number') return findings
	if (portInUse(registry.port)) return findings
	findings.push(finding('rescue-instance-dead', 'low',
		'网页版实例已退出（端口 ' + registry.port + '）',
		'浏览器中指向 127.0.0.1:' + registry.port + ' 的旧标签页将显示 Failed to fetch 或无法读取插件。该现象由网页版实例已退出导致，与数据无关。使用「起网页版」会复用或重新启动实例。',
		'http://127.0.0.1:' + registry.port + '/', null))
	return findings
}

/** Windows：DSH 要给工作区授沙箱权限，需要 owner 或 WRITE_DAC；缺了就会报 grantWrite Win32 5。 */
function inspectWorkspaceDacl(path) {
	if (!isWindows) return null
	const script = [
		'$acl = Get-Acl -LiteralPath ' + psQuote(path),
		'$me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value',
		'$owner = $acl.Owner',
		'try { $owner = (New-Object Security.Principal.NTAccount($acl.Owner)).Translate([Security.Principal.SecurityIdentifier]).Value } catch {}',
		'$canChange = $false',
		'foreach ($ace in $acl.Access) {',
		'  if ($ace.AccessControlType -ne "Allow") { continue }',
		'  try { $sid = $ace.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } catch { continue }',
		'  if ($sid -ne $me) { continue }',
		'  $rights = [int]$ace.FileSystemRights',
		'  if (($rights -band 0x40000) -eq 0x40000) { $canChange = $true }',
		'}',
		'[Console]::Out.Write((@{ owner = $owner; me = $me; canChange = $canChange } | ConvertTo-Json -Compress))',
	].join('; ')
	const result = powershell(script)
	if (!result.ok || result.out.length === 0) return null
	try { return JSON.parse(result.out) } catch (error) { return null }
}

function checkWorkspaceGrantability() {
	const findings = []
	if (!isWindows) return findings
	const registry = readWorkspaceRegistry()
	if (registry === null) return findings
	for (const workspace of registry.list) {
		if (!existsSync(workspace.path)) continue
		const info = inspectWorkspaceDacl(workspace.path)
		if (info === null) continue
		if (info.owner === info.me || info.canChange === true) continue
		findings.push(finding('workspace-not-grantable', 'high',
			'DSH 可能无法授予该工作区写权限：' + workspace.title,
			'该目录的所有者不是当前账户，当前账户也没有更改权限（WRITE_DAC），'
				+ 'DSH 在配置沙箱时无法授予写入能力，表现为 grantWrite Win32 5 或终端启动报错。使用「修复」会为当前账户补充完全控制权限（操作前备份 ACL）。',
			workspace.path, 'workspace-acl'))
	}
	return findings
}

/**
 * 工作区（合法项目目录）被打上 Low 完整性标签：桌面之外的 1 号坑。
 * DSH 把"向下写"的隔离手段盖在了用户自己的生产目录上——缓存的前提是"这个目录是沙箱内部"，
 * 效果却活过了这个前提：
 *   Low 标签 → Windows 把目录视为不可信位置，拖文件弹警告；
 *   会话里编译出的 exe 继承 Low，运行期写文件全部失败；
 *   安装器往子目录展开时报拒绝访问。
 * 写探针探不出它（Medium 进程写 Low 对象是放行的），只能读 SDDL——所以单独一条检查。
 */
function checkWorkspaceLabels() {
	const findings = []
	if (!isWindows) return findings
	const registry = readWorkspaceRegistry()
	if (registry === null) return findings
	for (const workspace of registry.list) {
		const target = workspace.path
		if (!existsSync(target)) continue
		const title = typeof workspace.title === 'string' && workspace.title.length > 0 ? workspace.title : target
		const sddl = aclSddl(target)
		// 读不到 ≠ 干净：和桌面一样 fail-closed，静默漏报比误报更危险。
		if (sddl.length === 0) {
			findings.push(finding('workspace-acl-unreadable', 'medium',
				'工作区 ACL 不可读，完整性标签状态未知：' + title,
				'引擎与 PowerShell 均未能读取该目录的 SDDL。若该目录带有 Low 完整性标签，会话中编译的程序与安装器可能受影响。请先解决读取问题。',
				target, null))
			continue
		}
		if (LOW_LABEL_PATTERN.test(sddl)) {
			findings.push(finding('workspace-low-label', 'high',
				'工作区完整性标签为 Low：' + title,
				'该标签由沙箱授予写权限时写入，Windows 会将该目录视为不可信位置：'
					+ '会话中编译的程序继承 Low，运行时写文件失败；安装器解压时报拒绝访问；从资源管理器拖入文件会弹出安全警告。'
					+ '沙箱写入本身不受影响（依赖能力 ACE）。使用「修复」可恢复为 Medium 并保留能力 ACE。'
					+ '若 DSH 在后续供给权限时重新写入该标签，请将工作区移出注册表（workspace-entry）。',
				target, 'workspace-label'))
		}
		if (/\(D;[^)]*;;;WD\)/.test(sddl)) {
			findings.push(finding('workspace-everyone-deny', 'medium',
				'工作区存在 Everyone 删除拒绝项：' + title,
				'该拒绝项由沙箱授权时写入，DSH 不会自动回收。它会阻止子目录的正常清理，安装器展开临时文件时也可能被拒绝。使用「修复」可将其移除，写入能力不受影响。',
				target, 'workspace-label'))
		}
	}
	return findings
}

/** 工作区可写性：真写一个临时文件再删掉——这是"起不来"最硬的证据。 */
function checkWorkspaceWritability() {
	const findings = []
	const registry = readWorkspaceRegistry()
	if (registry === null) return findings
	for (const workspace of registry.list) {
		const target = workspace.path
		if (!existsSync(target)) continue
		const probe = join(target, '.dsh-doctor-write-test-' + process.pid + '-' + Date.now() + '.tmp')
		try {
			writeFileSync(probe, 'ok', 'utf8')
		} catch (error) {
			const message = String(error && error.message ? error.message : error)
			findings.push(finding('workspace-not-writable', 'high',
				'工作区不可写：' + workspace.title,
				'写入验证失败：' + message
					+ '。DSH 可能因此无法启动，终端启动时报 grantWrite 或 EACCES。'
					+ (isWindows ? '使用「修复」会为当前账户补充完全控制权限（操作前备份 ACL）。' : '请手动检查该目录权限。'),
				target, isWindows ? 'workspace-acl' : null))
		} finally {
			// 无论成败都清理（writeFileSync 抛错时也可能留下半截文件），绝不给用户留垃圾。
			try { unlinkSync(probe) } catch (error) { /* 删不掉不算致命 */ }
		}
	}
	return findings
}

/* ── 社区检查包（协议 v1）──────────────────────────────────────────── */

const PACK_DIR = () => join(dshHome(), 'dsh-doctor', 'checks')
const PACK_MAX_BYTES = 1024 * 1024
const PACK_MAX_FILES = 64
const PACK_SEVERITIES = ['high', 'medium', 'low']
const PACK_FIX_IDS = Object.freeze(['desktop-label', 'workspace-label', 'workspace-entry', 'profile-host-dup', 'restore-patch-layer', 'workspace-acl'])
const PACK_VAR_ROOTS = {
	'{{dshHome}}': () => dshHome(),
	'{{desktop}}': () => desktopPath(),
	'{{profiles}}': () => join(dshHome(), 'profiles'),
	'{{sessions}}': () => join(dshHome(), 'sessions'),
	'{{appData}}': () => process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'),
}

function packError(packId, message) {
	return finding('pack-error:' + packId, 'low', '检查包执行失败：' + packId, String(message).slice(0, 500), '', null, packId)
}

/** 只展开协议根变量，且变量必须位于开头；其余字符原样作为路径。 */
function expandPackPath(input) {
	if (typeof input !== 'string' || input.length === 0 || input.length > 4096 || input.includes('\0')) throw new Error('path 必须是非空、长度受限的字符串')
	let root = null
	let prefix = ''
	for (const [name, getRoot] of Object.entries(PACK_VAR_ROOTS)) {
		if (input.startsWith(name)) { root = getRoot(); prefix = name; break }
	}
	const path = root === null ? input : root + input.slice(prefix.length)
	if (!isAbsolute(path)) throw new Error('path 必须以协议变量或绝对路径开头')
	const resolved = resolve(path)
	const allowedRoots = Object.values(PACK_VAR_ROOTS).map(getRoot => getRoot())
	if (!allowedRoots.some(allowed => isPathInside(resolved, allowed))) {
		throw new Error('path 必须位于 DSH 目录、桌面、profiles、sessions 或 APPDATA 内')
	}
	return resolved
}

/** 拒绝嵌套量词、反向引用等易失控结构，再用 worker 的扫描超时兜住执行时间。 */
function validatePackRegex(pattern) {
	if (typeof pattern !== 'string' || pattern.length === 0 || pattern.length > 400) throw new Error('file-regex.pattern 必须是 1–400 字符')
	if (/\\[1-9]/.test(pattern) || /\(\?<[=!]/.test(pattern)) throw new Error('不允许反向引用或后行断言')
	if (/\([^)]*[+*][^)]*\)[+*{]/.test(pattern)) throw new Error('不允许嵌套量词（灾难性回溯风险）')
	return new RegExp(pattern)
}

let regexRequestId = 0
let regexBusy = false

/** 用共享状态同步等待一次结果；超时终止真正可能卡死的正则。 */
function matchPackRegex(pattern, text) {
	if (regexBusy) return false
	const state = new Int32Array(new SharedArrayBuffer(2 * Int32Array.BYTES_PER_ELEMENT))
	let worker = null
	try {
		regexBusy = true
		worker = new Worker(new URL('./pack-regex-worker.mjs', import.meta.url), {
			workerData: { state, id: regexRequestId += 1, pattern, text },
			// DSH 可用 --input-type=module 启动宿主；文件 worker 不能继承该参数。
			execArgv: process.execArgv.filter(argument => !argument.startsWith('--input-type') && !argument.startsWith('--test') && !argument.startsWith('--experimental-test') && !argument.startsWith('--watch')),
		})
		const status = Atomics.wait(state, 0, 0, 1000)
		worker.terminate()
		return status === 'ok' && Atomics.load(state, 0) === 1 && Atomics.load(state, 1) === 1
	} catch (error) { return false }
	finally {
		regexBusy = false
		if (worker !== null) worker.terminate()
	}
}

function validateCheckPack(pack) {
	if (pack === null || typeof pack !== 'object' || Array.isArray(pack)) throw new Error('检查包必须是对象')
	if (pack.protocolVersion !== 1) throw new Error('protocolVersion 必须为 1')
	if (typeof pack.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,63}$/.test(pack.id)) throw new Error('id 不符合小写连字符规则')
	if (typeof pack.title !== 'string' || pack.title.length < 1 || pack.title.length > 120) throw new Error('title 长度必须为 1–120')
	if (!Array.isArray(pack.checks) || pack.checks.length < 1 || pack.checks.length > 200) throw new Error('checks 必须包含 1–200 条')
	for (const check of pack.checks) {
		if (check === null || typeof check !== 'object' || Array.isArray(check)) throw new Error('check 必须是对象')
		if (typeof check.id !== 'string' || !/^[a-z0-9][a-z0-9:._-]{1,80}$/.test(check.id)) throw new Error('check.id 不符合规则')
		if (typeof check.title !== 'string' || check.title.length < 1 || check.title.length > 160) throw new Error('check.title 长度必须为 1–160')
		if (!PACK_SEVERITIES.includes(check.severity)) throw new Error('severity 必须为 high/medium/low')
		if (check.detail !== undefined && (typeof check.detail !== 'string' || check.detail.length > 2000)) throw new Error('detail 最多 2000 字符')
		if (check.detect === null || typeof check.detect !== 'object' || Array.isArray(check.detect) || !Object.prototype.hasOwnProperty.call(DETECTORS, check.detect.type)) throw new Error('未知 detect.type')
		if (check.fix !== undefined && (check.fix === null || !PACK_FIX_IDS.includes(check.fix.type))) throw new Error('fix 只能引用白名单内置修复')
		if (['acl', 'file-regex', 'dir-contains'].includes(check.detect.type)) expandPackPath(check.detect.path)
		if (check.detect.type === 'acl' && !['low-label', 'everyone-deny'].includes(check.detect.test)) throw new Error('acl.test 无效')
		if (check.detect.type === 'file-regex') {
			validatePackRegex(check.detect.pattern)
			if (!Number.isInteger(check.detect.maxFiles) || check.detect.maxFiles < 1 || check.detect.maxFiles > 2000) throw new Error('maxFiles 必须为 1–2000 的整数')
		}
		if (check.detect.type === 'dir-contains' && (!Array.isArray(check.detect.names) || check.detect.names.length < 1 || check.detect.names.length > 50 || check.detect.names.some(name => typeof name !== 'string' || name.length === 0 || name.length > 255))) throw new Error('names 必须为 1–50 个非空字符串')
	}
	return pack
}

function expandVars(text) {
	return String(text)
		.replace(/\{\{dshHome\}\}/g, dshHome())
		.replace(/\{\{desktop\}\}/g, desktopPath())
		.replace(/\{\{profiles\}\}/g, join(dshHome(), 'profiles'))
		.replace(/\{\{sessions\}\}/g, join(dshHome(), 'sessions'))
		.replace(/\{\{appData\}\}/g, process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'))
}

function wildcardToRegex(pattern) {
	let out = ''
	for (const char of pattern.replace(/\\/g, '/')) {
		if (char === '*') out += '[^/]*'
		else if (char === '?') out += '[^/]'
		else out += char.replace(/[.+^${}()|[\]\\]/g, '\\$&')
	}
	return new RegExp('^' + out + '$', 'i')
}

function listFiles(dir, maxFiles) {
	const found = []
	let rootReal = ''
	try { rootReal = realpathSync(dir) } catch (error) { return found }
	const walk = (current, depth) => {
		if (found.length >= maxFiles || depth > 6) return
		let entries = []
		try { entries = readdirSync(current, { withFileTypes: true }) } catch (error) { return }
		for (const entry of entries) {
			if (found.length >= maxFiles) return
			if (entry.isSymbolicLink()) continue
			const full = join(current, entry.name)
			let info = null
			try { info = lstatSync(full) } catch (error) { continue }
			if (info.isSymbolicLink()) continue
			if (info.isDirectory()) { walk(full, depth + 1); continue }
			if (!info.isFile()) continue
			try { if (!isPathInside(realpathSync(full), rootReal)) continue } catch (error) { continue }
			found.push(full)
		}
	}
	walk(dir, 0)
	return found
}

/** 每个原语只读、纯函数式：输入声明，输出 finding。 */
const DETECTORS = {
	'workspace-risky-path': () => checkWorkspaces(),
	'workspace-missing': () => checkWorkspaces(),
	'desktop-low-label': () => checkDesktopAcl().filter(item => item.id === 'desktop-low-label'),
	'profile-host-duplicate': () => checkProfileHostDuplicates(),
	'profile-entry-locked': () => checkProfileEntryLocked(),
	'desktop-session-activity': () => checkDesktopSessions(),
	'crash-logs': () => checkCrashLogs(),
	'plugin-boot-failure': () => checkPluginBootFailure(),
	'session-legacy-kind': () => checkLegacySessions(),
	'credentials-version': () => checkCredentials(),
	'credential-record-bloat': () => checkCredentialRecords(),
	'patch-layer-missing': () => checkPatchLayer(),
	'mcp-entry-broken': () => checkMcpEntries(),
	'path-dead-dsh': () => checkPathVariable(),
	'stale-home-backup': () => checkStaleHomeBackup(),
	'storage-corrupt': () => checkStorageCorrupt(),
	'rescue-instance-dead': () => checkRescueInstance(),
	'workspace-not-writable': () => checkWorkspaceWritability(),
	'workspace-not-grantable': () => checkWorkspaceGrantability(),
	'workspace-low-label': () => checkWorkspaceLabels().filter(item => item.id === 'workspace-low-label'),
	'workspace-everyone-deny': () => checkWorkspaceLabels().filter(item => item.id === 'workspace-everyone-deny'),
	'zombie-dsh-process': () => checkZombieProcesses(),
	'bundle-identity-drift': () => checkBundleIdentityDrift(),
	'bundle-version-skew': () => checkBundleVersionSkew(),
	'runtime-metadata-stale': () => checkRuntimeMetadataStale(),
	'permission-too-broad': () => checkPermissionTooBroad(),
	'file-regex': (check) => {
		const findings = []
		const dir = expandVars(check.path)
		const maxFiles = typeof check.maxFiles === 'number' ? Math.min(check.maxFiles, 2000) : 400
			validatePackRegex(check.pattern)
		if (!existsSync(dir)) return findings
		for (const file of listFiles(dir, maxFiles)) {
			let text = ''
			try {
				// 每个文件有界，避免一份大型日志同时消耗内存和正则时间。
				if (statSync(file).size > 1024 * 1024) continue
				text = readFileSync(file, 'utf8')
			} catch (error) { continue }
			if (!matchPackRegex(check.pattern, text)) continue
			findings.push(finding(check.id, check.severity || 'medium', check.title,
				(check.detail || '') + ' 命中文件：' + file, file, null, check.pack))
		}
		return findings
	},
	'acl': (check) => {
		const path = expandVars(check.path)
		if (!existsSync(path)) return []
		const sddl = aclSddl(path)
		const isLow = LOW_LABEL_PATTERN.test(sddl)
		const hasDeny = /\(D;[^)]*;;;WD\)/.test(sddl)
		const hit = check.test === 'low-label' ? isLow : check.test === 'everyone-deny' ? hasDeny : false
		if (!hit) return []
		return [finding(check.id, check.severity || 'medium', check.title, check.detail || '', path,
			check.fix ? check.fix.type : null, check.pack)]
	},
	'dir-contains': (check) => {
		const findings = []
		const base = expandVars(check.path)
		const wanted = Array.isArray(check.names) ? check.names : []
		if (!existsSync(base)) return findings
		const hit = readDirNames(base).filter(name => wanted.includes(name))
		if (hit.length === 0) return findings
		findings.push(finding(check.id, check.severity || 'medium', check.title,
			(check.detail || '') + ' 命中：' + hit.join(', '), base,
			check.fix ? check.fix.type : null, check.pack))
		return findings
	},
}

function loadCheckPacks() {
	const findings = []
	const dir = PACK_DIR()
	if (!existsSync(dir)) return findings
	let files = []
	try { files = readdirSync(dir).filter(name => name.toLowerCase().endsWith('.json')) } catch (error) { return findings }
	if (files.length > PACK_MAX_FILES) {
		findings.push(packError('pack-directory', '检查包数量超过 ' + PACK_MAX_FILES + '，仅处理前 ' + PACK_MAX_FILES + ' 个'))
		files = files.slice(0, PACK_MAX_FILES)
	}
	for (const name of files) {
		let pack = null
		let packId = name.replace(/\.json$/i, '')
		try {
			const file = join(dir, name)
			const info = lstatSync(file)
			if (!info.isFile() || info.isSymbolicLink()) throw new Error('检查包必须是普通文件，不能是符号链接')
			if (!isPathInside(realpathSync(file), dir)) throw new Error('检查包路径越界')
			if (info.size > PACK_MAX_BYTES) throw new Error('检查包不能超过 1 MiB')
			pack = validateCheckPack(JSON.parse(readFileSync(file, 'utf8')))
			packId = pack.id
		} catch (error) {
			findings.push(packError(packId, error && error.message ? error.message : error))
			continue
		}
		for (const check of pack.checks) {
			const detector = DETECTORS[check.detect.type]
			const spec = Object.assign({}, check, {
				path: check.detect.path === undefined ? undefined : expandPackPath(check.detect.path),
				pattern: check.detect.pattern,
				test: check.detect.test,
				names: check.detect.names,
				maxFiles: check.detect.maxFiles,
				pack: packId,
			})
			try {
				for (const item of detector(spec)) {
					findings.push(Object.assign({}, item, {
						id: check.id,
						severity: check.severity,
						title: check.title,
						detail: (check.detail ? check.detail + ' ' : '') + (item.detail || ''),
						path: item.path || '',
						source: packId,
						fixId: check.fix ? check.fix.type : item.fixId,
					}))
				}
			} catch (error) {
				findings.push(packError(packId, error && error.message ? error.message : error))
			}
		}
	}
	return findings
}


/* ── 兼容保护（接入 DSH 0.3.0 官方 compatibility.json）────────────────── */

const COMPATIBILITY_FILE = 'compatibility.json'
const PACKAGE_NAME_PATTERN = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/
const EXACT_SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/

function profilesRoot() {
	return join(dshHome(), 'profiles')
}

function compatibilityFile(profileDir) {
	return join(profileDir, COMPATIBILITY_FILE)
}

/**
 * 读取官方 profile 级兼容豁免。格式见 dsh-app-boot profile-compatibility.ts：
 * { "包名@精确版本": ["精确 DSH 版本", ...] }
 * 任何一条坏记录都让整个文件不可重写，避免在损坏文件上继续追加。
 */
function readCompatibility(profileDir) {
	const file = compatibilityFile(profileDir)
	if (!existsSync(file)) return { exemptions: {}, warnings: [], rewritable: true, file }
	let text = ''
	try {
		const info = statSync(file)
		if (!info.isFile() || info.size > 1024 * 1024) {
			return { exemptions: {}, warnings: [file + ': 文件过大或不是普通文件'], rewritable: false, file }
		}
		text = readFileSync(file, 'utf8')
	} catch (error) {
		return { exemptions: {}, warnings: [file + ': ' + String(error && error.message ? error.message : error)], rewritable: false, file }
	}
	let value = null
	try { value = JSON.parse(text) } catch (error) {
		return { exemptions: {}, warnings: [file + ': 不是合法 JSON'], rewritable: false, file }
	}
	if (!isPlainObject(value)) return { exemptions: {}, warnings: [file + ': 顶层必须是对象'], rewritable: false, file }
	const exemptions = {}
	const warnings = []
	for (const [key, versions] of Object.entries(value)) {
		const separator = key.lastIndexOf('@')
		const name = separator > 0 ? key.slice(0, separator) : ''
		const version = separator > 0 ? key.slice(separator + 1) : ''
		if (!PACKAGE_NAME_PATTERN.test(name) || !EXACT_SEMVER_PATTERN.test(version)) {
			warnings.push(file + ': ' + JSON.stringify(key) + ' 不是精确的 包名@版本')
			continue
		}
		if (!Array.isArray(versions) || versions.length === 0 || versions.some(item => typeof item !== 'string' || !EXACT_SEMVER_PATTERN.test(item))) {
			warnings.push(file + ': ' + key + ' 必须是精确 DSH 版本数组')
			continue
		}
		exemptions[key] = [...new Set(versions)]
	}
	return { exemptions, warnings, rewritable: warnings.length === 0, file }
}

function pluginEntries(profileDir) {
	const manifest = readJson(join(profileDir, 'package.json'))
	if (!isPlainObject(manifest) || !isPlainObject(manifest.dependencies)) return []
	const entries = []
	for (const name of Object.keys(manifest.dependencies).sort()) {
		const pluginDir = join(profileDir, 'node_modules', name)
		const installed = readJson(join(pluginDir, 'package.json'))
		entries.push({
			name,
			declared: String(manifest.dependencies[name]),
			manifest: isPlainObject(installed) ? installed : null,
			path: pluginDir,
		})
	}
	return entries
}

function checkPluginCompatibilityProtection() {
	const findings = []
	const runtime = installedRuntime()
	if (runtime === null || runtime.exact !== true) return findings
	if (!existsSync(profilesRoot())) return findings
	for (const profileName of readDirNames(profilesRoot())) {
		const profileDir = join(profilesRoot(), profileName)
		const compatibility = readCompatibility(profileDir)
		for (const entry of pluginEntries(profileDir)) {
			if (entry.manifest === null) continue
			const unmet = unmetDshRequirements(entry.manifest, runtime.version)
			if (unmet === null || Object.keys(unmet).length === 0) continue
			const version = typeof entry.manifest.version === 'string' ? entry.manifest.version : ''
			if (!EXACT_SEMVER_PATTERN.test(version)) continue
			const key = entry.name + '@' + version
			const exempted = Array.isArray(compatibility.exemptions[key]) && compatibility.exemptions[key].includes(runtime.version)
			const requirements = Object.keys(unmet).map(name => name + ' 要求 ' + unmet[name]).join('、')
			const item = finding(
				exempted ? 'plugin-compat-exempt' : 'plugin-compat-protected',
				'medium',
				(exempted ? '插件已强制放行：' : '插件已被兼容保护：') + entry.name,
				'profile「' + profileName + '」中为 ' + version + '，当前 DSH 为 ' + runtime.version + '；' + requirements + '，不满足当前内核。'
					+ (exempted
						? '已存在精确版本豁免，DSH 会继续加载该插件。跨版本运行仍可能崩溃或数据丢失；升级插件后应撤销豁免。'
						: 'DSH 0.3.0 会在挂载前禁用该插件，profile 仍可启动。可「允许运行」写入官方精确版本豁免，或升级/卸载插件。'),
				entry.path,
				exempted ? 'revoke-plugin-version' : 'allow-plugin-version',
				'official-compat')
			item.plugin = {
				profile: profileName,
				packageName: entry.name,
				packageVersion: version,
				runtimeVersion: runtime.version,
				exempted,
				requirements: unmet,
			}
			item.params = {
				profile: profileName,
				packageName: entry.name,
				packageVersion: version,
				runtimeVersion: runtime.version,
				acceptRisk: exempted ? false : true,
			}
			findings.push(item)
		}
	}
	return findings
}

function acquireWriteLock(file) {
	const lock = file + '.lock'
	const payload = JSON.stringify({ pid: process.pid, at: new Date().toISOString() })
	try {
		writeFileSync(lock, payload, { encoding: 'utf8', flag: 'wx' })
		return lock
	} catch (error) {
		try {
			if (Date.now() - statSync(lock).mtimeMs > 120000) {
				unlinkSync(lock)
				writeFileSync(lock, payload, { encoding: 'utf8', flag: 'wx' })
				return lock
			}
		} catch (inner) { /* 锁不可读时按失败处理 */ }
		return null
	}
}

function releaseWriteLock(lock) {
	if (typeof lock !== 'string' || lock.length === 0) return
	try { unlinkSync(lock) } catch (error) { /* 锁已消失 */ }
}

function setPluginVersionExemption(params, enabled) {
	const input = isPlainObject(params) ? params : {}
	const profileName = typeof input.profile === 'string' ? input.profile : ''
	const packageName = typeof input.packageName === 'string' ? input.packageName : ''
	const packageVersion = typeof input.packageVersion === 'string' ? input.packageVersion : ''
	const runtimeVersion = typeof input.runtimeVersion === 'string' ? input.runtimeVersion : ''
	if (!/^[A-Za-z0-9._-]+$/.test(profileName)) return { ok: false, message: 'profile 名称不合法。' }
	if (!PACKAGE_NAME_PATTERN.test(packageName)) return { ok: false, message: '插件包名不合法。' }
	if (!EXACT_SEMVER_PATTERN.test(packageVersion)) return { ok: false, message: '插件版本必须是精确 semver。' }
	if (!EXACT_SEMVER_PATTERN.test(runtimeVersion)) return { ok: false, message: 'DSH 版本必须是精确 semver。' }
	const runtime = installedRuntime()
	if (runtime === null || runtime.exact !== true) return { ok: false, message: '无法确认当前 DSH 版本，已拒绝写入兼容豁免。' }
	if (runtime.version !== runtimeVersion) return { ok: false, message: '当前 DSH 为 ' + runtime.version + '，不是请求的 ' + runtimeVersion + '。' }
	if (enabled === true && input.acceptRisk !== true) return { ok: false, message: '允许不兼容插件运行需要显式确认风险。' }
	const profileDir = join(profilesRoot(), profileName)
	if (!existsSync(profileDir) || !isPathInside(profileDir, profilesRoot())) return { ok: false, message: 'profile 不存在或路径越界。' }
	const file = compatibilityFile(profileDir)
	const lock = acquireWriteLock(file)
	if (lock === null) return { ok: false, message: '兼容配置正在被其他进程修改，请稍后重试。' }
	try {
		const current = readCompatibility(profileDir)
		if (!current.rewritable) return { ok: false, message: 'compatibility.json 存在无法识别的记录，请先修复该文件：' + current.warnings.join('；') }
		const next = Object.assign({}, current.exemptions)
		const key = packageName + '@' + packageVersion
		const versions = Array.isArray(next[key]) ? [...next[key]] : []
		let changed = false
		if (enabled === true) {
			if (!versions.includes(runtimeVersion)) { versions.push(runtimeVersion); changed = true }
			if (versions.length > 0) next[key] = versions
		} else {
			const retained = versions.filter(item => item !== runtimeVersion)
			if (retained.length !== versions.length) changed = true
			if (retained.length > 0) next[key] = retained
			else delete next[key]
		}
		if (!changed) return { ok: true, unchanged: true, message: '兼容豁免状态未变化。' }
		let backup = null
		if (existsSync(file)) {
			mkdirp(backupDir())
			backup = join(backupDir(), 'compatibility-' + stampForFile() + '-' + randomBytes(4).toString('hex') + '.json')
			copyFileSync(file, backup)
		}
		mkdirp(profileDir)
		writeFileAtomic(file, JSON.stringify(next, null, 2) + '\n')
		return {
			ok: true,
			changed: true,
			backup,
			message: (enabled ? '已允许 ' : '已撤销 ') + key + ' 在 DSH ' + runtimeVersion + ' 上运行。重启 DSH 后生效。',
		}
	} finally {
		releaseWriteLock(lock)
	}
}

function fixAllowPluginVersion(params) {
	return setPluginVersionExemption(params, true)
}

function fixRevokePluginVersion(params) {
	return setPluginVersionExemption(params, false)
}


/* ── 升级快照与恢复 ─────────────────────────────────────────────────── */

const SNAPSHOT_DIR = () => join(dshHome(), 'dsh-doctor', 'snapshots')
const SNAPSHOT_KEEP = 5
const SNAPSHOT_FILES = ['package.json', 'pnpm-lock.yaml', 'cordis.patch.yml', 'cordis.yml', COMPATIBILITY_FILE]

function snapshotId() {
	const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
	return stamp + '-' + randomBytes(3).toString('hex')
}

function pruneSnapshots() {
	let entries = []
	try { entries = readdirSync(SNAPSHOT_DIR(), { withFileTypes: true }).filter(entry => entry.isDirectory()) } catch (error) { return }
	const rows = []
	for (const entry of entries) {
		const full = join(SNAPSHOT_DIR(), entry.name)
		try { rows.push({ full, at: statSync(full).mtimeMs }) } catch (error) { /* ignore */ }
	}
	rows.sort((left, right) => right.at - left.at)
	for (const row of rows.slice(SNAPSHOT_KEEP)) {
		if (isPathInside(row.full, SNAPSHOT_DIR())) {
			try { rmSync(row.full, { recursive: true, force: true }) } catch (error) { /* 清理失败不阻断 */ }
		}
	}
}

function snapshotAllProfiles(reason) {
	const runtime = installedRuntime()
	const id = snapshotId()
	const root = join(SNAPSHOT_DIR(), id)
	const profiles = []
	try {
		mkdirp(root)
		for (const profileName of readDirNames(profilesRoot())) {
			const profileDir = join(profilesRoot(), profileName)
			const saved = {}
			for (const filename of SNAPSHOT_FILES) {
				const source = join(profileDir, filename)
				if (!existsSync(source)) continue
				try {
					const info = statSync(source)
					if (!info.isFile() || info.size > JSON_MAX_BYTES * 2) continue
					const target = join(root, 'profiles', profileName, filename)
					mkdirp(dirname(target))
					copyFileSync(source, target)
					saved[filename] = { size: info.size, sha256: sha256File(source) }
				} catch (error) { /* 单个文件失败不阻断整体快照 */ }
			}
			profiles.push({
				name: profileName,
				files: saved,
				plugins: pluginEntries(profileDir).map(entry => ({
					name: entry.name,
					declared: entry.declared,
					version: entry.manifest !== null && typeof entry.manifest.version === 'string' ? entry.manifest.version : null,
				})),
			})
		}
		const manifest = {
			schema: 1,
			id,
			createdAt: new Date().toISOString(),
			reason: typeof reason === 'string' ? reason : 'manual',
			runtime: runtime === null ? null : { version: runtime.version, source: runtime.source, exact: runtime.exact === true },
			profiles,
		}
		writeFileAtomic(join(root, 'snapshot.json'), JSON.stringify(manifest, null, 2) + '\n')
		pruneSnapshots()
		return {
			ok: true,
			id,
			path: root,
			profiles: profiles.map(profile => profile.name),
			message: '升级前快照已保存：' + root + '（profile 配置文件与插件清单；不含 node_modules）',
		}
	} catch (error) {
		return { ok: false, message: '快照失败：' + String(error && error.message ? error.message : error) }
	}
}

function listSnapshots(limit) {
	let entries = []
	try { entries = readdirSync(SNAPSHOT_DIR(), { withFileTypes: true }).filter(entry => entry.isDirectory()) } catch (error) { return [] }
	const rows = []
	for (const entry of entries) {
		const manifest = readJson(join(SNAPSHOT_DIR(), entry.name, 'snapshot.json'))
		if (!isPlainObject(manifest) || typeof manifest.id !== 'string') continue
		rows.push({
			id: manifest.id,
			createdAt: typeof manifest.createdAt === 'string' ? manifest.createdAt : '',
			reason: typeof manifest.reason === 'string' ? manifest.reason : '',
			runtime: manifest.runtime !== undefined ? manifest.runtime : null,
			profiles: Array.isArray(manifest.profiles) ? manifest.profiles.map(profile => profile.name) : [],
			path: join(SNAPSHOT_DIR(), entry.name),
		})
	}
	rows.sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)))
	const max = Number.isInteger(limit) && limit > 0 ? limit : 20
	return rows.slice(0, max)
}

function restoreSnapshot(id) {
	const wanted = typeof id === 'string' ? id : ''
	if (!/^[A-Za-z0-9._-]+$/.test(wanted)) return { ok: false, message: '快照 id 不合法。' }
	const root = join(SNAPSHOT_DIR(), wanted)
	if (!isPathInside(root, SNAPSHOT_DIR())) return { ok: false, message: '快照路径越界。' }
	const manifest = readJson(join(root, 'snapshot.json'))
	if (!isPlainObject(manifest) || !Array.isArray(manifest.profiles)) return { ok: false, message: '快照清单不可读。' }
	const safety = snapshotAllProfiles('pre-restore')
	if (safety.ok !== true) return { ok: false, message: '恢复前安全快照失败：' + safety.message }
	let restored = 0
	for (const profile of manifest.profiles) {
		const profileName = profile !== null && typeof profile.name === 'string' ? profile.name : ''
		if (!/^[A-Za-z0-9._-]+$/.test(profileName)) continue
		const profileDir = join(profilesRoot(), profileName)
		if (!isPathInside(profileDir, profilesRoot())) continue
		mkdirp(profileDir)
		const files = isPlainObject(profile.files) ? profile.files : {}
		for (const filename of Object.keys(files)) {
			if (!SNAPSHOT_FILES.includes(filename)) continue
			const source = join(root, 'profiles', profileName, filename)
			if (!existsSync(source)) continue
			const target = join(profileDir, filename)
			const temp = target + '.dsh-doctor-tmp-' + process.pid + '-' + Date.now()
			try {
				copyFileSync(source, temp)
				renameSync(temp, target)
				restored += 1
			} catch (error) {
				try { unlinkSync(temp) } catch (inner) { /* ignore */ }
			}
		}
	}
	return {
		ok: true,
		restored,
		backup: safety.path,
		message: '已从快照 ' + wanted + ' 恢复 ' + restored + ' 个 profile 配置文件；当前状态已另存为 ' + safety.path + '。请完全退出并重开 DSH。',
	}
}

function ensureUpgradeSnapshot() {
	const runtime = installedRuntime()
	if (runtime === null || runtime.exact !== true) return null
	const stateFile = join(dshHome(), 'dsh-doctor', 'snapshot-state.json')
	const state = readJson(stateFile)
	const snapshots = listSnapshots(1)
	const last = snapshots.length > 0 ? snapshots[0] : null
	const stale = last === null || Date.now() - new Date(last.createdAt).getTime() > 6 * 3600000
	const versionChanged = state === null || state.version !== runtime.version
	if (!stale && !versionChanged) return last
	const created = snapshotAllProfiles(versionChanged ? 'dsh-version-change' : 'scheduled')
	if (created.ok !== true) return null
	mkdirp(dirname(stateFile))
	writeFileAtomic(stateFile, JSON.stringify({ version: runtime.version, at: new Date().toISOString(), id: created.id }, null, 2) + '\n')
	return created
}


/* ── DSH 运行时路径漂移 ─────────────────────────────────────────────── */

function checkRuntimePathDrift(entryOverride) {
	const findings = []
	if (!isWindows) return findings
	const entry = isPlainObject(entryOverride) ? entryOverride : windowsDesktopEntry()
	if (entry === null || typeof entry.installDir !== 'string' || entry.installDir.length === 0) return findings
	const legacyRoot = join(entry.installDir, 'resources', 'runtime')
	const legacyPnpm = join(legacyRoot, 'primary-runtime', 'dependencies', 'pnpm', 'bin', 'pnpm.mjs')
	const actualRoot = join(dshHome(), 'dsh-runtimes', 'dsh-primary-runtime')
	const actualPnpm = join(actualRoot, 'dependencies', 'pnpm', 'bin', 'pnpm.mjs')
	if (!existsSync(actualPnpm)) return findings
	let legacyEmpty = false
	try { legacyEmpty = !existsSync(legacyRoot) || readdirSync(legacyRoot).length === 0 } catch (error) { legacyEmpty = false }
	if (!legacyEmpty && existsSync(legacyPnpm)) return findings
	findings.push(finding(
		'runtime-path-drift',
		'medium',
		'DSH 运行时路径未迁移，检查更新不可用',
		'安装目录内置运行时路径 ' + legacyPnpm + ' 不存在或为空，但实际运行时 pnpm 位于 ' + actualPnpm + '。'
			+ 'DSH 0.3.0 的更新器仍引用旧的安装目录路径时，「检查更新 / 默认安装源」会报 Cannot find module。'
			+ '该问题位于 DSH 更新器，本工具只报告，不修改安装目录。请保留用户目录运行时，等待官方修复。',
		legacyRoot,
		null))
	return findings
}

/* ── 汇总 ───────────────────────────────────────────────────────────── */

/* ── 启动审计与运行期新坑（v0.16.0）────────────────────────────────── */

/**
 * 宿主 app.asar 里能解析到的包名集合。
 * 读不到就返回 null：宿主包集合是"这条目到底能不能加载"的判据，
 * 拿不到判据时宁可不报，也不能拿过期数据误报。
 */
let hostPackageCache = { at: 0, names: null }

function hostAsarPath() {
	if (typeof process.resourcesPath === 'string' && process.resourcesPath.length > 0) {
		const candidate = join(process.resourcesPath, 'app.asar')
		if (existsSync(candidate)) return candidate
	}
	const entry = windowsDesktopEntry()
	if (entry !== null && entry.installDir.length > 0) {
		const candidate = join(entry.installDir, 'resources', 'app.asar')
		if (existsSync(candidate)) return candidate
	}
	return null
}

/** asar 目录树里凡是 node_modules 下的包都记下来（包名 = 最后一段 node_modules 之后）。 */
function collectAsarPackages(node, prefix, out) {
	for (const [name, child] of Object.entries(node.files || {})) {
		const next = prefix === '' ? name : prefix + '/' + name
		if (child.files) { collectAsarPackages(child, next, out); continue }
		if (name !== 'package.json') continue
		const marker = 'node_modules/'
		const index = next.lastIndexOf(marker)
		if (index < 0) continue
		const tail = next.slice(index + marker.length)
		if (!tail.endsWith('/package.json')) continue
		out.add(tail.slice(0, -'/package.json'.length))
	}
}

function hostPackageNames() {
	if (hostPackageCache.names !== null && Date.now() - hostPackageCache.at < 60000) return hostPackageCache.names
	hostPackageCache = { at: Date.now(), names: null }
	const asarPath = hostAsarPath()
	if (asarPath === null) return null
	let fd
	try {
		fd = openSync(asarPath, 'r')
		const head = Buffer.alloc(16)
		if (readSync(fd, head, 0, 16, 0) !== 16 || head.readUInt32LE(0) !== 4) return null
		const jsonLength = head.readUInt32LE(12)
		if (!(jsonLength > 0 && jsonLength <= 64 * 1024 * 1024)) return null
		const buffer = Buffer.alloc(jsonLength)
		if (readSync(fd, buffer, 0, jsonLength, 16) !== jsonLength) return null
		const header = JSON.parse(buffer.toString('utf8'))
		const collected = new Set()
		collectAsarPackages(header, '', collected)
		hostPackageCache = { at: Date.now(), names: collected }
		return collected
	} catch (error) {
		return null
	} finally {
		try { if (fd !== undefined) closeSync(fd) } catch (error) { /* ignore */ }
	}
}

/** 这个包能不能被解析出来：宿主 app.asar 里有，或者 profile 自己装了。 */
function packageResolves(packageName, profileDir, hostNames) {
	if (typeof packageName !== 'string' || packageName.length === 0) return true
	if (hostNames !== null && hostNames.has(packageName)) return true
	try {
		if (existsSync(join(profileDir, 'node_modules', ...packageName.split('/')))) return true
	} catch (error) { /* 路径不合法就当解析不了 */ }
	return false
}

/** 崩溃日志里"条目加载失败"的记录：{ entryId, packageName, file, at } */
function crashImportFailures() {
	const dir = crashLogDir()
	const out = []
	let names = []
	try { names = readdirSync(dir).filter(name => name.startsWith('crash-') && name.endsWith('.log')).sort().reverse() } catch (error) { return out }
	for (const name of names) {
		const file = join(dir, name)
		let text = ''
		try { text = readFileSync(file, 'utf8') } catch (error) { continue }
		const pattern = /([A-Za-z0-9._-]+) \(([^)]+)\): failed to import:/g
		let matched = null
		while ((matched = pattern.exec(text)) !== null) {
			out.push({
				entryId: matched[1],
				packageName: matched[2],
				file,
				at: name.replace(/^crash-/, '').replace(/\.log$/, ''),
			})
		}
	}
	return out
}

/** profile package.json 里登记的 bundle 数量。 */
function bundleCount(manifest) {
	if (!isPlainObject(manifest)) return 0
	const profile = isPlainObject(manifest.dsh) ? manifest.dsh.profile : null
	if (!isPlainObject(profile) || !Array.isArray(profile.bundles)) return 0
	return profile.bundles.length
}

/**
 * 条目指向的包根本不存在 → 启动审计必然失败 → 宿主 exit 1 → 桌面版崩溃。
 * 典型场景：patch 层里留着别的平台专属条目（Windows 上没有 cua-macos 这种包）。
 */
function resolveHostNames(options) {
	if (options !== null && typeof options === 'object' && options.hostNames instanceof Set) return options.hostNames
	return hostPackageNames()
}

function checkProfileEntryUnresolvable(options) {
	const findings = []
	const hostNames = resolveHostNames(options)
	if (hostNames === null) return findings
	if (!existsSync(profilesRoot())) return findings
	const failures = crashImportFailures()
	for (const profileName of readDirNames(profilesRoot())) {
		const profileDir = join(profilesRoot(), profileName)
		const patchFile = join(profileDir, 'cordis.patch.yml')
		let text = ''
		try { text = readFileSync(patchFile, 'utf8') } catch (error) { continue }
		for (const entry of parsePatchEntries(text)) {
			if (!isEntryActive(entry)) continue
			if (entry.name === '') continue
			if (packageResolves(entry.name, profileDir, hostNames)) continue
			const evidence = failures.find(item => item.packageName === entry.name || item.entryId === entry.id)
			const item = finding(
				'profile-entry-unresolvable',
				'high',
				'启动审计会失败：' + entry.id,
				'profile「' + profileName + '」的 patch 层启用了条目 ' + entry.id + '（包 ' + entry.name + '），'
					+ '但这个包在宿主 app.asar 和 profile 的 node_modules 里都不存在——别的平台专属的包留在本机就是这样。'
					+ 'DSH 启动审计会判定「1 entry did not activate」，宿主直接退出 1，桌面版跟着崩溃。'
					+ (evidence !== undefined ? '崩溃日志里已有同款记录：' + evidence.file + '（' + evidence.at + '）。' : '')
					+ '可一键把该条目标记为 disabled，或装上对应包。',
				patchFile,
				'disable-profile-entry')
			item.params = { profile: profileName, entryId: entry.id, packageName: entry.name }
			findings.push(item)
		}
	}
	return findings
}

/** profile 登记的 bundle 解析不了：这一条不会激活，功能随之缺失。 */
function checkProfileBundleMissing(options) {
	const findings = []
	const hostNames = resolveHostNames(options)
	if (hostNames === null) return findings
	if (!existsSync(profilesRoot())) return findings
	for (const profileName of readDirNames(profilesRoot())) {
		const profileDir = join(profilesRoot(), profileName)
		const manifestFile = join(profileDir, 'package.json')
		const manifest = readJson(manifestFile)
		if (!isPlainObject(manifest)) continue
		const profile = isPlainObject(manifest.dsh) ? manifest.dsh.profile : null
		if (!isPlainObject(profile) || !Array.isArray(profile.bundles)) continue
		for (const bundle of profile.bundles) {
			if (typeof bundle !== 'string' || bundle.length === 0) continue
			if (packageResolves(bundle, profileDir, hostNames)) continue
			findings.push(finding(
				'profile-bundle-missing',
				'medium',
				'profile 登记的 bundle 解析不了：' + bundle,
				'profile「' + profileName + '」的 package.json 登记了 ' + bundle + '，但宿主 app.asar 和 profile 的 node_modules 里都没有它。'
					+ '启动审计会跳过这一条，相关功能不会出现。要么装上这个包，要么从 package.json 的 bundles 里删掉它。',
				manifestFile,
				null))
		}
	}
	return findings
}

/**
 * 配置被"批量清空/覆写"：当前 patch 层与 bundles 相对最近一份快照大幅缩水。
 * 典型场景：排查故障时点过"强制关闭所有插件"，profile 被打残（预设丢失、provider 消失）。
 */
function checkProfileConfigWiped() {
	const findings = []
	const snapshots = listSnapshots(1)
	if (snapshots.length === 0) return findings
	const snapshot = snapshots[0]
	if (!existsSync(profilesRoot())) return findings
	for (const profileName of readDirNames(profilesRoot())) {
		const profileDir = join(profilesRoot(), profileName)
		const source = join(snapshot.path, 'profiles', profileName)
		if (!existsSync(source)) continue
		const currentBundles = bundleCount(readJson(join(profileDir, 'package.json')))
		const snapshotBundles = bundleCount(readJson(join(source, 'package.json')))
		let currentEntries = 0
		let snapshotEntries = 0
		try { currentEntries = parsePatchEntries(readFileSync(join(profileDir, 'cordis.patch.yml'), 'utf8')).length } catch (error) { currentEntries = 0 }
		try { snapshotEntries = parsePatchEntries(readFileSync(join(source, 'cordis.patch.yml'), 'utf8')).length } catch (error) { snapshotEntries = 0 }
		const bundlesCollapsed = snapshotBundles >= 8 && currentBundles <= Math.max(2, Math.floor(snapshotBundles / 2))
		const entriesCollapsed = snapshotEntries >= 8 && currentEntries <= Math.max(3, Math.floor(snapshotEntries / 2))
		if (!bundlesCollapsed && !entriesCollapsed) continue
		const item = finding(
			'profile-config-wiped',
			'high',
			'profile 配置疑似被批量清空：' + profileName,
			'最近一份快照（' + snapshot.id + '，' + snapshot.createdAt + '）里这个 profile 有 '
				+ snapshotBundles + ' 个 bundle、' + snapshotEntries + ' 个 patch 条目；现在只剩 '
				+ currentBundles + ' 个 bundle、' + currentEntries + ' 个 patch 条目。'
				+ '这种程度的缩水通常不是正常编辑造成的——"强制关闭所有插件"一类动作会把 profile 打残，'
				+ '表现为预设找不到（Unknown agent preset）、本地 provider 消失、MCP 全部失效。'
				+ '可从这份快照恢复；恢复后若插件实体缺失，再执行 pnpm install --no-frozen-lockfile 重装。',
			profileDir,
			'restore-profile-snapshot')
		item.params = { profile: profileName, snapshotId: snapshot.id }
		findings.push(item)
	}
	return findings
}

/** 本机自建端点没在监听：走这个 provider 的请求全部 503。 */
function checkLocalProviderOffline(options) {
	const findings = []
	const probe = options !== null && typeof options === 'object' && typeof options.portInUse === 'function' ? options.portInUse : portInUse
	if (!existsSync(profilesRoot())) return findings
	for (const profileName of readDirNames(profilesRoot())) {
		const profileDir = join(profilesRoot(), profileName)
		const patchFile = join(profileDir, 'cordis.patch.yml')
		let text = ''
		try { text = readFileSync(patchFile, 'utf8') } catch (error) { continue }
		for (const provider of parseProviders(text)) {
			const endpoint = loopbackEndpoint(provider.baseURL)
			if (endpoint === null) continue
			if (probe(endpoint.port)) continue
			const models = provider.models.map(model => model.id).filter(id => id !== '')
			findings.push(finding(
				'local-provider-offline',
				'medium',
				'本地模型服务没在跑：' + endpoint.host + ':' + endpoint.port,
				'profile「' + profileName + '」的 provider「' + provider.provider + '」指向 ' + provider.baseURL
					+ '，但这个端口现在没有进程在监听。选这个 provider 的模型时，DSH 会一直收到 503（Loading model）。'
					+ (models.length > 0 ? '涉及的模型：' + models.join('、') + '。' : '')
					+ '先把本地模型服务起起来，再重开会话。',
				patchFile,
				null))
		}
	}
	return findings
}

/**
 * 本地 provider 把 max 档映射到 max：llama.cpp 系列的 chat template 只认 low/high/xhigh，
 * 于是每一轮都 400。NVIDIA 这类云端接口支持 max，不能一概而论，所以只看本机自建端点。
 */
function checkReasoningEffortCompatibility() {
	const findings = []
	if (!existsSync(profilesRoot())) return findings
	for (const profileName of readDirNames(profilesRoot())) {
		const profileDir = join(profilesRoot(), profileName)
		const patchFile = join(profileDir, 'cordis.patch.yml')
		let text = ''
		try { text = readFileSync(patchFile, 'utf8') } catch (error) { continue }
		const defaults = parseAgentDefault(text)
		for (const provider of parseProviders(text)) {
			const endpoint = loopbackEndpoint(provider.baseURL)
			if (endpoint === null) continue
			for (const model of provider.models) {
				if (model.efforts.max === undefined || model.efforts.max !== 'max') continue
				const alsoDefault = defaults !== null && defaults.reasoningEffort === 'max' && defaults.model === model.id
				const item = finding(
					'reasoning-effort-unsupported',
					'medium',
					'本地模型的 max 档不被 chat template 支持：' + provider.provider + ' / ' + model.id,
					'profile「' + profileName + '」里 ' + provider.provider + ' 的 ' + model.id + ' 把 max 档映射到 max，'
						+ '本机自建端点（' + provider.baseURL + '）的 chat template 通常只认 low / high / xhigh，'
						+ '直接发 max 会每一轮都收到 400：reasoning_effort [max] is not supported by the chat template。'
						+ 'UI 上仍然显示 Max、实际发 xhigh 即可。'
						+ (alsoDefault ? '默认模型的 reasoningEffort 也还是 max，会一并改掉。' : ''),
					patchFile,
					'remap-reasoning-effort')
				item.params = { profile: profileName, provider: provider.provider, model: model.id, effort: 'max', to: 'xhigh', alsoDefault }
				findings.push(item)
			}
		}
	}
	return findings
}

/** 把 CPU 采样结果翻译成结论：单核被占满就是界面卡死的信号。 */
function hostCpuFindings(rows) {
	const findings = []
	for (const row of rows) {
		if (row === null || typeof row !== 'object') continue
		const delta = Number(row.delta)
		if (!Number.isFinite(delta) || delta < 1.2) continue
		findings.push(finding(
			'host-cpu-saturated',
			'high',
			'宿主进程占满一个 CPU 核：' + String(row.name || ''),
			'1.5 秒采样里 ' + String(row.name || '宿主') + '（PID ' + String(row.id || '?') + '）吃掉了 '
				+ String(delta) + ' 秒 CPU 时间，也就是把一整个核占满了。这种情况下界面会整体无响应。'
				+ '常见原因是某个第三方插件的刷新循环——先看「已知缺陷插件」那一条，再考虑用 CDP 采样定位到具体调用栈。',
			String(row.path || ''),
			null))
	}
	return findings
}

/** 宿主进程占满一个 CPU 核：界面多半已经卡住。 */
function checkHostCpuSaturation() {
	const findings = []
	if (!isWindows) return findings
	const entry = windowsDesktopEntry()
	const installDir = entry !== null ? entry.installDir : ''
	const filter = installDir.length > 0
		? "$_.Path -like '" + installDir.replace(/'/g, "''") + "*'"
		: "$_.ProcessName -like '*DeepSeek*'"
	const script = "$ErrorActionPreference = 'SilentlyContinue'; "
		+ '$targets = Get-Process | Where-Object { ' + filter + ' } | Select-Object -First 8; '
		+ '$rows = @(); foreach ($p in $targets) { $t0 = $p.TotalProcessorTime.TotalSeconds; '
		+ 'Start-Sleep -Milliseconds 1500; $p.Refresh(); $t1 = $p.TotalProcessorTime.TotalSeconds; '
		+ '$rows += [pscustomobject]@{ id = $p.Id; name = $p.ProcessName; path = $p.Path; delta = [math]::Round($t1 - $t0, 3) } }; '
		+ '$rows | ConvertTo-Json -Compress'
	const result = powershell(script, 30000)
	if (result.ok !== true || result.out.length === 0) return findings
	let parsed = null
	try { parsed = JSON.parse(result.out) } catch (error) { return findings }
	return hostCpuFindings(Array.isArray(parsed) ? parsed : [parsed])
}

/** 已经踩过的第三方插件缺陷：留指纹，下次重装插件后一眼认出来。 */
const KNOWN_PLUGIN_DEFECTS = [
	{
		package: 'dsh-our-free-model',
		file: 'index.js',
		pattern: /^[ \t]*let\s+nativeModelTraeMaxContext[ \t]*$/m,
		title: 'dsh-our-free-model 里有已知的无限刷新缺陷',
		detail: '插件把 nativeModelTraeMaxContext 声明成了没有初始值的 let。'
			+ '本机没有 TRAE 账号时这个缓存永远是 undefined，于是每次比对都判定"需要刷新"，'
			+ 'refresh 触发 emitTopology 又绕回来重新比对——形成死循环，宿主吃满一个 CPU 核，界面整体无响应。'
			+ '修法：把声明改成 let nativeModelTraeMaxContext = readNativeTraeMaxContext()。'
			+ '插件装在 node_modules 里，重装会被覆盖，最终要提交到上游仓库 Ebony-Vinyl/dsh-our-free-model。',
	},
]

function checkKnownPluginDefects() {
	const findings = []
	if (!existsSync(profilesRoot())) return findings
	for (const profileName of readDirNames(profilesRoot())) {
		const profileDir = join(profilesRoot(), profileName)
		for (const defect of KNOWN_PLUGIN_DEFECTS) {
			const file = join(profileDir, 'node_modules', ...defect.package.split('/'), defect.file)
			let text = ''
			try { text = readFileSync(file, 'utf8') } catch (error) { continue }
			if (!defect.pattern.test(text)) continue
			findings.push(finding('known-plugin-loop', 'high', defect.title, defect.detail, file, null))
		}
	}
	return findings
}

/* ── 新增修复（v0.16.0）──────────────────────────────────────────────── */

/** 把 patch 层里的某一条标记成 disabled：先备份，再改一处，最后逐字复检。 */
function fixDisableProfileEntry(params) {
	const profile = params !== null && typeof params === 'object' && typeof params.profile === 'string' ? params.profile : ''
	const entryId = params !== null && typeof params === 'object' && typeof params.entryId === 'string' ? params.entryId : ''
	if (profile.length === 0 || entryId.length === 0) {
		// 不带参数 = 把所有解析不了的条目都禁掉（面板「一键修复全部」走这条路）。
		const targets = checkProfileEntryUnresolvable()
		if (targets.length === 0) return { ok: true, unchanged: true, message: '没有解析不了的条目，无需处理。' }
		const done = []
		for (const item of targets) {
			const result = disableProfileEntryOne(item.params.profile, item.params.entryId)
			if (result.ok === true) done.push(item.params.entryId)
		}
		return { ok: true, verified: true, message: '已禁用 ' + done.length + ' 个解析不了的条目：' + (done.length > 0 ? done.join('、') : '（均未成功）') + '。完全退出并重新打开 DSH 后生效。' }
	}
	return disableProfileEntryOne(profile, entryId)
}

function disableProfileEntryOne(profile, entryId) {
	if (!/^[A-Za-z0-9._-]+$/.test(profile) || entryId.length === 0) return { ok: false, message: '参数不合法（profile 或条目 id）。' }
	const profileDir = join(profilesRoot(), profile)
	if (!isPathInside(profileDir, profilesRoot())) return { ok: false, message: 'profile 路径越界。' }
	const patchFile = join(profileDir, 'cordis.patch.yml')
	let original = null
	try { original = readFileSync(patchFile) } catch (error) { return { ok: false, message: '读取 patch 层失败：' + String(error && error.message ? error.message : error) } }
	const edited = disableEntry(original.toString('utf8'), entryId)
	if (edited.ok !== true) return { ok: false, message: edited.reason }
	if (edited.changed !== true) return { ok: true, unchanged: true, message: '条目 ' + entryId + ' 已经是 disabled，无需改动。' }
	const stamp = Date.now()
	const backup = join(backupDir(), 'patch-' + stamp + '-' + randomBytes(4).toString('hex') + '-' + profile)
	mkdirp(backup)
	writeFileSync(join(backup, 'original.yml'), original)
	const sibling = patchFile + '.bak-' + stamp
	try { writeFileSync(sibling, original) } catch (error) { /* 同目录备份写不了也继续，备份目录里还有一份 */ }
	try {
		writeFileAtomic(patchFile, edited.text)
		const after = readFileSync(patchFile, 'utf8')
		if (after !== edited.text) throw new Error('写回后内容与预期不一致')
		const entry = parsePatchEntries(after).find(item => item.id === entryId)
		if (entry === undefined || entry.disabled !== true) throw new Error('复检失败：条目没有被标记为 disabled')
	} catch (error) {
		try { writeFileAtomic(patchFile, original) } catch (inner) { /* 回滚失败也要如实说 */ }
		return { ok: false, backup, message: '修改或复检失败，已按原字节回滚：' + String(error && error.message ? error.message : error) }
	}
	return {
		ok: true,
		verified: true,
		backup,
		message: '已把条目 ' + entryId + ' 标记为 disabled（原文件备份：' + sibling + '）。完全退出并重新打开 DSH 后生效。',
	}
}

/** 从最近一份快照恢复 profile 配置：先存当前状态，再恢复，再逐字复检。 */
function fixRestoreProfileSnapshot(params) {
	const profile = params !== null && typeof params === 'object' && typeof params.profile === 'string' ? params.profile : ''
	const wanted = params !== null && typeof params === 'object' && typeof params.snapshotId === 'string' ? params.snapshotId : ''
	const snapshots = listSnapshots(20)
	// 不带参数 = 恢复最近一份快照（面板「一键修复全部」走这条路）。
	const snapshotId = wanted.length > 0 ? wanted : (snapshots.length > 0 ? snapshots[0].id : '')
	if (!/^[A-Za-z0-9._-]+$/.test(snapshotId)) return { ok: false, message: '快照 id 不合法。' }
	const target = snapshots.find(item => item.id === snapshotId)
	if (target === undefined) return { ok: false, message: '找不到快照 ' + snapshotId + '。' }
	const result = restoreSnapshot(snapshotId)
	if (result.ok !== true) return { ok: false, message: result.message }
	const mismatches = []
	for (const filename of ['cordis.patch.yml', 'package.json']) {
		const source = join(target.path, 'profiles', profile, filename)
		const dest = join(profilesRoot(), profile, filename)
		if (!existsSync(source) || !existsSync(dest)) continue
		if (!readFileSync(source).equals(readFileSync(dest))) mismatches.push(filename)
	}
	if (mismatches.length > 0) {
		return { ok: false, backup: result.backup, message: '恢复后复检不一致（' + mismatches.join('、') + '），当前状态仍留在安全快照 ' + result.backup + '。' }
	}
	return {
		ok: true,
		verified: true,
		backup: result.backup,
		message: '已从快照 ' + snapshotId + '（' + target.createdAt + '）恢复 ' + profile + ' 的配置，恢复前的内容另存为 '
			+ result.backup + '。若插件实体缺失，再执行 pnpm install --no-frozen-lockfile 重装；完全退出并重开 DSH 后生效。',
	}
}

/** 把本地 provider 的 max 档改映射到 xhigh：先备份，再改一处，最后逐字复检。 */
function fixRemapReasoningEffort(params) {
	const profile = params !== null && typeof params === 'object' && typeof params.profile === 'string' ? params.profile : ''
	const provider = params !== null && typeof params === 'object' && typeof params.provider === 'string' ? params.provider : ''
	const model = params !== null && typeof params === 'object' && typeof params.model === 'string' ? params.model : ''
	const effort = params !== null && typeof params === 'object' && typeof params.effort === 'string' ? params.effort : 'max'
	const to = params !== null && typeof params === 'object' && typeof params.to === 'string' ? params.to : 'xhigh'
	const alsoDefault = params !== null && typeof params === 'object' && params.alsoDefault === true
	if (profile.length === 0 || provider.length === 0 || model.length === 0) {
		// 不带参数 = 把所有本地 provider 的 max 档都改掉（面板「一键修复全部」走这条路）。
		const targets = checkReasoningEffortCompatibility()
		if (targets.length === 0) return { ok: true, unchanged: true, message: '没有需要改写的档位映射。' }
		const done = []
		for (const item of targets) {
			const result = remapReasoningEffortOne(item.params)
			if (result.ok === true) done.push(item.params.provider + '/' + item.params.model)
		}
		return { ok: true, verified: true, message: '已改写 ' + done.length + ' 处档位映射：' + (done.length > 0 ? done.join('、') : '（均未成功）') + '。重开会话后生效。' }
	}
	return remapReasoningEffortOne(params)
}

function remapReasoningEffortOne(params) {
	const profile = params !== null && typeof params === 'object' && typeof params.profile === 'string' ? params.profile : ''
	const provider = params !== null && typeof params === 'object' && typeof params.provider === 'string' ? params.provider : ''
	const model = params !== null && typeof params === 'object' && typeof params.model === 'string' ? params.model : ''
	const effort = params !== null && typeof params === 'object' && typeof params.effort === 'string' ? params.effort : 'max'
	const to = params !== null && typeof params === 'object' && typeof params.to === 'string' ? params.to : 'xhigh'
	const alsoDefault = params !== null && typeof params === 'object' && params.alsoDefault === true
	if (!/^[A-Za-z0-9._-]+$/.test(profile)) return { ok: false, message: '参数不合法（profile / provider / model）。' }
	if (provider.length === 0 || model.length === 0) return { ok: false, message: '参数不合法（profile / provider / model）。' }
	if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(effort) || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(to)) return { ok: false, message: '档位名不合法。' }
	const profileDir = join(profilesRoot(), profile)
	if (!isPathInside(profileDir, profilesRoot())) return { ok: false, message: 'profile 路径越界。' }
	const patchFile = join(profileDir, 'cordis.patch.yml')
	let original = null
	try { original = readFileSync(patchFile) } catch (error) { return { ok: false, message: '读取 patch 层失败：' + String(error && error.message ? error.message : error) } }
	let expected = original.toString('utf8')
	const edited = remapEffort(expected, provider, model, effort, to)
	if (edited.ok !== true) return { ok: false, message: edited.reason }
	expected = edited.text
	let defaultChanged = false
	if (alsoDefault) {
		const defaultEdit = setEntryField(expected, 'agent-default-model', 'reasoningEffort', to)
		if (defaultEdit.ok === true) { expected = defaultEdit.text; defaultChanged = true }
	}
	const stamp = Date.now()
	const backup = join(backupDir(), 'effort-' + stamp + '-' + randomBytes(4).toString('hex') + '-' + profile)
	mkdirp(backup)
	writeFileSync(join(backup, 'original.yml'), original)
	const sibling = patchFile + '.bak-' + stamp
	try { writeFileSync(sibling, original) } catch (error) { /* 同目录备份写不了也继续，备份目录里还有一份 */ }
	try {
		writeFileAtomic(patchFile, expected)
		const after = readFileSync(patchFile, 'utf8')
		if (after !== expected) throw new Error('写回后内容与预期不一致')
		const check = parseProviders(after).find(item => item.provider === provider)
		const target = check !== undefined ? check.models.find(item => item.id === model) : undefined
		if (target === undefined || target.efforts[effort] !== to) throw new Error('复检失败：档位映射没有改成功')
	} catch (error) {
		try { writeFileAtomic(patchFile, original) } catch (inner) { /* 回滚失败也要如实说 */ }
		return { ok: false, backup, message: '修改或复检失败，已按原字节回滚：' + String(error && error.message ? error.message : error) }
	}
	return {
		ok: true,
		verified: true,
		backup,
		message: '已把 ' + provider + ' 的 ' + model + ' 的 ' + effort + ' 档改映射到 ' + to
			+ (defaultChanged ? '，默认模型的 reasoningEffort 也一并改了' : '')
			+ '（原文件备份：' + sibling + '）。重开会话后生效。',
	}
}

function scan() {
	const builtin = [
		checkDesktopAcl,
		checkWorkspaces,
		checkDesktopSessions,
		checkProfileHostDuplicates,
		checkProfileEntryLocked,
		checkCrashLogs,
		checkPluginBootFailure,
		checkLegacySessions,
		checkCredentials,
		checkCredentialRecords,
		checkPatchLayer,
		checkMcpEntries,
		checkPathVariable,
		checkStaleHomeBackup,
		checkStorageCorrupt,
		checkRescueInstance,
		checkWorkspaceWritability,
		checkWorkspaceGrantability,
		checkWorkspaceLabels,
		checkZombieProcesses,
		checkBundleIdentityDrift,
		checkPluginCompatibilityProtection,
		checkBundleVersionSkew,
		checkRuntimePathDrift,
		checkRuntimeMetadataStale,
		checkPermissionTooBroad,
		checkProfileEntryUnresolvable,
		checkProfileBundleMissing,
		checkProfileConfigWiped,
		checkLocalProviderOffline,
		checkReasoningEffortCompatibility,
		checkHostCpuSaturation,
		checkKnownPluginDefects,
	]
	const findings = []
	for (const check of builtin) {
		try { for (const item of check()) findings.push(item) } catch (error) {
			findings.push(finding('check-failed:' + check.name, 'low', '检查失败：' + check.name,
				String(error && error.message ? error.message : error), '', null))
		}
	}
	findings.push(...loadCheckPacks())
	// 去重键必须含 finding id：不同检查（desktop-low-label / workspace-low-label）
	// 可能对同一路径给出同严重度、同 fixId，只按 severity|path|fixId 会误并。
	const seen = new Set()
	const unique = []
	for (const item of findings) {
		const key = [item.id, item.severity, item.path, item.fixId].join('|')
		if (seen.has(key)) continue
		seen.add(key)
		unique.push(item)
	}
	return unique
}

/* ── 异步体检（worker 线程 + 缓存，别卡住宿主）───────────────────────── */

let scanWorker = null
let scanRequestId = 0
const scanWaiters = new Map()
let scanCache = { at: 0, findings: null }

/** 上次体检结果落盘：面板打开时直接读它，不再一进来就全量扫描。 */
function lastScanFile() {
	return join(dshHome(), 'dsh-doctor', 'last-scan.json')
}

function readLastScan() {
	const data = readJson(lastScanFile())
	if (data === null || !Array.isArray(data.findings)) return null
	return { at: typeof data.at === 'number' ? data.at : 0, findings: data.findings }
}

/**
 * 自动修复/后台隔离之后把上次体检缓存作废：否则面板照着旧缓存继续亮红点，
 * 用户看到的是"已经修好了但还暴红"。
 */
function invalidateLastScan() {
	scanCache = { at: 0, findings: null }
	try { unlinkSync(lastScanFile()) } catch (error) { /* 没有缓存也无所谓 */ }
}

function saveLastScan(findings) {
	try {
		mkdirSync(join(dshHome(), 'dsh-doctor'), { recursive: true })
		writeFileSync(lastScanFile(), JSON.stringify({ at: Date.now(), findings }))
	} catch (error) { /* 落盘失败不影响体检 */ }
}

function ensureScanWorker() {
	if (scanWorker !== null) return scanWorker
	try {
		// 发行 CLI 把宿主改名为 index.mjs，worker 会自动选择实际存在的入口。
		scanWorker = new Worker(new URL('./scan-worker.mjs', import.meta.url), {
			execArgv: process.execArgv.filter(argument => !argument.startsWith('--input-type')),
		})
		scanWorker.unref()
		scanWorker.on('message', (message) => {
			const waiter = scanWaiters.get(message && message.id)
			if (waiter === undefined) return
			scanWaiters.delete(message.id)
			if (message.ok === true) waiter.resolve(message.findings)
			else waiter.reject(new Error(String(message.message || 'scan worker failed')))
		})
		scanWorker.on('error', (error) => {
			for (const waiter of scanWaiters.values()) waiter.reject(error)
			scanWaiters.clear()
			scanWorker = null
		})
		scanWorker.on('exit', () => { scanWorker = null })
	} catch (error) {
		scanWorker = null
	}
	return scanWorker
}

function scanInWorker() {
	const worker = ensureScanWorker()
	if (worker === null) return Promise.reject(new Error('worker unavailable'))
	const id = (scanRequestId += 1)
	return new Promise((resolve, reject) => {
		scanWaiters.set(id, { resolve, reject })
		try {
			worker.postMessage({ id })
		} catch (error) {
			scanWaiters.delete(id)
			reject(error)
			return
		}
		setTimeout(() => {
			if (!scanWaiters.has(id)) return
			scanWaiters.delete(id)
			reject(new Error('scan worker timeout'))
		}, 30000)
	})
}

/** 体检结果缓存 8 秒：面板打开、图标轮询、报告生成不会反复全量扫描。 */
async function scanCached() {
	const now = Date.now()
	if (scanCache.findings !== null && now - scanCache.at < 8000) return scanCache.findings
	try {
		const findings = await scanInWorker()
		scanCache = { at: Date.now(), findings }
		saveLastScan(findings)
		return findings
	} catch (error) {
		const message = String(error && error.message ? error.message : error)
		// 超时/崩溃：先终止卡住的 worker，再如实报错；不要退回同步扫描把宿主也拖死。
		if (scanWorker !== null) {
			try { scanWorker.terminate() } catch (terminateError) { /* ignore */ }
			scanWorker = null
		}
		if (/timeout/i.test(message)) {
			throw new Error('体检超时（后台扫描超过 30 秒），请重试；如果反复超时，先把体检交给独立 EXE：dsh-doctor.exe scan')
		}
		// worker 起不来（老运行时 / 权限）就退回同步扫描，功能不能因此消失。
		const findings = scan()
		scanCache = { at: Date.now(), findings }
		saveLastScan(findings)
		return findings
	}
}

function environment() {	return {
		platform: process.platform,
		electron: process.versions.electron || null,
		execPath: process.execPath,
		dshHome: dshHome(),
		desktop: desktopPath(),
		profiles: readDirNames(join(dshHome(), 'profiles')),
		packDir: PACK_DIR(),
		packs: existsSync(PACK_DIR()) ? readdirSync(PACK_DIR()).filter(name => name.toLowerCase().endsWith('.json')) : [],
		node: process.version,
		dshVersion: (() => { const runtime = installedRuntime(); return runtime === null ? null : runtime.version })(),
		snapshots: listSnapshots(3),
		at: new Date().toISOString(),
	}
}

/* ── 修复 ───────────────────────────────────────────────────────────── */

function mkdirp(dir) {
	if (existsSync(dir)) return
	try { mkdirSync(dir, { recursive: true }) } catch (error) { /* ignore */ }
}

/** JSON/文本先在同目录完整落盘，再替换，避免进程中断留下半个文件。 */
function writeFileAtomic(file, text) {
	const temp = join(dirname(file), '.' + String(process.pid) + '-' + randomBytes(12).toString('hex') + '.doctor-tmp')
	try {
		writeFileSync(temp, text, { encoding: 'utf8', flag: 'wx' })
		renameSync(temp, file)
	} finally {
		try { unlinkSync(temp) } catch (error) { /* 已替换或写入失败 */ }
	}
}

function backupDir() {
	const dir = join(dshHome(), 'dsh-doctor-backups')
	mkdirp(dir)
	return dir
}

/** 改 ACL 的互斥锁：自动巡检和手动修复可能同时动手，互相覆盖。 */
function acquireAclLock() {
	const file = join(dshHome(), 'dsh-doctor', 'acl.lock')
	try {
		mkdirp(dirname(file))
		if (existsSync(file)) {
			let age = 0
			try { age = Date.now() - statSync(file).mtimeMs } catch (error) { age = 0 }
			if (age < 120000) return null
			try { unlinkSync(file) } catch (error) { /* 过期锁清掉 */ }
		}
		writeFileSync(file, String(process.pid), { encoding: 'utf8', flag: 'wx' })
		return file
	} catch (error) {
		return null
	}
}

function releaseAclLock(file) {
	try {
		if (readFileSync(file, 'utf8').trim() === String(process.pid)) unlinkSync(file)
	} catch (error) { /* 已清理或不属于本进程 */ }
}

function fixDesktopLabel() {
	const lock = acquireAclLock()
	if (lock === null) return { ok: false, message: '另一个 ACL 修复正在进行，稍后再试。' }
	try {
		return fixDesktopLabelUnlocked()
	} finally {
		releaseAclLock(lock)
	}
}

function fixDesktopLabelUnlocked() {
	return fixIntegrityLabelOnPath(desktopPath(), { what: '桌面', refreshShell: true })
}

/**
 * 把任意目录的完整性标签改回 Medium（+ 摘掉 Everyone 删除拒绝项）。
 * 桌面修复（desktop-label）和工作区修复（workspace-label）共用同一条链路：
 * icacls /save 备份 → 引擎优先 / icacls 兜底 → 复检 fail-closed → 刷新外壳（可选）。
 */
function fixIntegrityLabelOnPath(target, options = {}) {
	// 仅单元测试注入系统适配器；生产路由/检查包/MCP 都无法设置此入口。
	if (options.system !== undefined) return repairIntegrityLabel(target, options, options.system)
	return repairIntegrityLabel(target, options, { aclSddl, doctorSys, powershell, isWindows })
}

function repairIntegrityLabel(target, options, system) {
	const { aclSddl: readAcl, doctorSys: sys, powershell: ps, isWindows: windows = isWindows } = system
	const what = options.what || '目录'
	if (!windows) return { ok: false, message: '当前平台没有 Windows 的完整性标签机制，这一项不适用。' }
	if (!existsSync(target)) return { ok: false, message: '目录不存在：' + target }
	const before = readAcl(target)
	if (before.length === 0) return { ok: false, message: '读不到 ' + what + '的 ACL，未做任何修改。' }
	if (!LOW_LABEL_PATTERN.test(before) && !/\(D;[^)]*;;;WD\)/.test(before)) {
		return { ok: true, unchanged: true, message: what + '的 ACL 已经是干净的，不需要修。' }
	}

	// 优先使用引擎的完整 SDDL 备份；icacls 仅作没有引擎时的兼容兜底。
	const stamp = Date.now() + '-' + randomBytes(6).toString('hex')
	const jsonBackup = join(backupDir(), 'integrity-acl-' + stamp + '.json')
	const nativeBackup = join(backupDir(), 'integrity-acl-' + stamp + '.txt')
	let backup = null
	let restore = null
	const saved = sys('acl-save', { path: target, file: jsonBackup })
	if (saved !== null && saved.ok === true && existsSync(jsonBackup)) {
		backup = jsonBackup
		restore = () => sys('acl-restore', { file: jsonBackup })
	} else {
		const save = ps('icacls ' + quote(target) + ' /save ' + quote(nativeBackup))
		if (save.ok && existsSync(nativeBackup)) {
			backup = nativeBackup
			restore = () => ps('icacls ' + quote(dirname(target)) + ' /restore ' + quote(nativeBackup))
		}
	}
	if (backup === null) return { ok: false, message: what + '的 ACL 备份失败，未做任何修改。' }

	const changed = []
	const rollback = () => {
		const result = restore()
		if (result === null || result.ok !== true) return { restored: false, sddl: readAcl(target) }
		const sddl = readAcl(target)
		return { restored: sddl === before, sddl }
	}
	const fail = (message, recoveryRequired = false) => {
		if (!recoveryRequired) return { ok: false, message: message + ' 尚未修改 ACL。', backup }
		const recovered = rollback()
		return {
			ok: false, backup, restored: recovered.restored,
			message: message + (recovered.restored
				? ' 已从备份恢复原 ACL，并逐字复检一致。'
				: ' 自动恢复未完成或未通过逐字复检，请立即使用备份人工恢复：' + backup),
		}
	}
	const useEngine = backup.endsWith('.json')
	if (LOW_LABEL_PATTERN.test(before)) {
		const result = useEngine
			? sys('set-integrity-label', { path: target, label: 'medium', recursive: true }, 120000)
			: ps('icacls ' + quote(target) + " /setintegritylevel '(OI)(CI)Medium'")
		// 引擎已应答但动作失败时，不能再用另一种方式重复修改；走已备份的回滚。
		if (result === null || result.ok !== true) return fail('改完整性标签失败：' + String(result && (result.error || result.err || result.out) || '引擎不可用'), useEngine)
		changed.push('label')
	}
	if (/\(D;[^)]*;;;WD\)/.test(before)) {
		const result = useEngine
			? sys('remove-deny-ace', { path: target, everyone: true }, 120000)
			: ps('icacls ' + quote(target) + " /remove:d '*S-1-1-0'")
		if (result === null || result.ok !== true) return fail('删除 Everyone 拒绝项失败：' + String(result && (result.error || result.err || result.out) || '引擎不可用'), useEngine || changed.length > 0)
		changed.push('deny')
	}
	const after = readAcl(target)
	const verified = after.length > 0 && !LOW_LABEL_PATTERN.test(after) && !/\(D;[^)]*;;;WD\)/.test(after)
	if (!verified) return fail('改完后 Low 标签或 Everyone 拒绝项仍存在，或 ACL 无法读回。', changed.length > 0)
	if (options.refreshShell === true) refreshShellIcons()
	return {
		ok: true, verified: true, backup,
		message: what + '的 ACL 已修复并复检通过，写入能力保留。' + (options.refreshShell === true ? '已通知外壳重新取图标。' : ''),
	}
}

/** 工作区被打上 Low 标签：合法项目目录被当成沙箱内部，编译产物/安装器/拖放全受影响。 */
function fixWorkspaceLabel() {
	if (!isWindows) {
		return { ok: false, message: '当前平台没有 Windows 的完整性标签机制，这一项不适用。' }
	}
	const registry = readWorkspaceRegistry()
	if (registry === null) return { ok: false, message: '找不到工作区注册表，没有可修的目录。' }
	const lock = acquireAclLock()
	if (lock === null) return { ok: false, message: '另一个 ACL 修复正在进行，稍后再试。' }
	try {
		const repaired = []
		const failed = []
		for (const workspace of registry.list) {
			const target = workspace.path
			if (!existsSync(target)) continue
			const result = fixIntegrityLabelOnPath(target, { what: '工作区「' + (workspace.title || target) + '」' })
			if (result.unchanged === true) continue
			if (result.ok === true) {
				repaired.push(target + (result.backup ? '（备份 ' + result.backup + '）' : ''))
			} else {
				failed.push(target + '：' + (result.message || '失败原因未知'))
			}
		}
		if (repaired.length === 0 && failed.length === 0) {
			return { ok: true, unchanged: true, message: '所有工作区的标签都是干净的，不需要修。' }
		}
		if (failed.length > 0) {
			return { ok: false, message: '部分工作区修复失败：' + failed.join('；') }
		}
		return {
			ok: true,
			verified: true,
			message: '已把 ' + repaired.length + ' 个工作区的标签改回 Medium（能力 ACE 保留，沙箱写入不受影响）。'
				+ '如果 DSH 之后又盖上（反复复发），请把该工作区移出注册表（workspace-entry）断根。',
		}
	} finally {
		releaseAclLock(lock)
	}
}

/** 优先用 DSH 自己的 workspaceRegistry 删除；它不可用时才改文件。 */
async function fixWorkspaceEntries() {
	const risky = riskyWorkspaces()
	if (risky.length === 0) {
		return { ok: true, unchanged: true, message: '没有发现危险的工作区注册，不需要修。' }
	}

	const registry = hostContext !== null && hostContext.workspaceRegistry ? hostContext.workspaceRegistry : null
	if (registry !== null && typeof registry.delete === 'function') {
		const removed = []
		for (const workspace of risky) {
			try {
				await registry.delete(workspace.id)
				removed.push(workspace.path)
			} catch (error) {
				return { ok: false, message: '删除工作区失败（' + workspace.path + '）：' + String(error && error.message ? error.message : error) }
			}
		}
		const remaining = riskyWorkspaces()
		return {
			ok: remaining.length === 0,
			verified: remaining.length === 0,
			message: '已移除 ' + removed.length + ' 个危险工作区：' + removed.join('、') + '。会话文件仍留在磁盘上。',
		}
	}

	// 兜底：直接改注册表文件（结构级删除，删记录 + 引用，不玩字符串）
	const file = workspaceFile()
	const raw = readFileSync(file, 'utf8')
	let data = null
	try { data = JSON.parse(raw) } catch (error) { return { ok: false, message: 'workspace.json 不是合法 JSON，先不动它。' } }
	if (!data || !data.tables || !data.tables.workspaces) return { ok: false, message: 'workspace.json 结构不认识，先不动它。' }
	const backup = file + '.bak-' + Date.now()
	copyFileSync(file, backup)
	const removedIds = []
	for (const [id, record] of Object.entries(data.tables.workspaces)) {
		if (record && typeof record.path === 'string' && workspaceRisk(record.path) !== null) {
			delete data.tables.workspaces[id]
			removedIds.push(id)
		}
	}
	if (Array.isArray(data.global && data.global.workspaceIds)) {
		data.global.workspaceIds = data.global.workspaceIds.filter(id => !removedIds.includes(id))
	}
	try {
		writeFileAtomic(file, JSON.stringify(data, null, 2))
		const verified = readWorkspaceRegistry()
		if (verified === null || verified.list.some(item => workspaceRisk(item.path) !== null)) throw new Error('危险工作区引用仍存在')
	} catch (error) {
		try { copyFileSync(backup, file) } catch (restoreError) {
			return { ok: false, backup, restored: false, message: '写入或复检失败，且原文件恢复失败，请立即使用备份：' + backup }
		}
		return { ok: false, backup, restored: true, message: '写入或复检失败，已从备份恢复原注册表。' }
	}
	return {
		ok: true,
		verified: true,
		message: '已从工作区注册表移除 ' + removedIds.length + ' 条记录（含 global 引用）。重启桌面端后生效。',
		backup,
	}
}

function fixProfileHostDup() {
	const dirs = profileHostDirs().filter(dir => hostPackagesIn(dir).length > 0)
	if (dirs.length === 0) return { ok: true, unchanged: true, message: '没有发现宿主包副本，不需要修。' }
	const quarantineRoot = join(backupDir(), 'hostpkgs-' + Date.now() + '-' + randomBytes(6).toString('hex'))
	const moved = []
	try { mkdirSync(quarantineRoot, { recursive: true }) } catch (error) {
		return { ok: false, message: '创建隔离备份目录失败，未移动任何包：' + String(error.message || error) }
	}
	for (const dir of dirs) {
		// 每个来源有独立路径，多个 profile 的同名宿主包不会互相覆盖。
		const key = Buffer.from(resolve(dir)).toString('hex')
		for (const name of hostPackagesIn(dir)) {
			const source = join(dir, name)
			const target = join(quarantineRoot, key, name)
			try {
				mkdirSync(dirname(target), { recursive: true })
				renameSync(source, target)
				moved.push({ source, target, name })
			} catch (error) {
				const rollbackErrors = []
				for (const item of moved.slice().reverse()) {
					try { renameSync(item.target, item.source) } catch (rollbackError) { rollbackErrors.push(item.name) }
				}
				return {
					ok: false, restored: rollbackErrors.length === 0, quarantine: quarantineRoot,
					message: '隔离 ' + name + ' 失败：' + String(error.message || error) + (rollbackErrors.length === 0
						? '；已把本轮移动的包按相反顺序移回原位。' : '；以下包未能移回：' + rollbackErrors.join('、') + '，请从 ' + quarantineRoot + ' 手动恢复。'),
				}
			}
		}
	}
	const remaining = profileHostDirs().flatMap(dir => hostPackagesIn(dir))
	if (remaining.length > 0) {
		const rollbackErrors = []
		for (const item of moved.slice().reverse()) {
			try { renameSync(item.target, item.source) } catch (error) { rollbackErrors.push(item.name) }
		}
		return { ok: false, restored: rollbackErrors.length === 0, quarantine: quarantineRoot,
			message: '隔离后仍能扫描到宿主包副本：' + remaining.join('、') + '。' + (rollbackErrors.length === 0 ? '本轮已移回。' : '部分包未能移回，请检查 ' + quarantineRoot) }
	}
	return {
		ok: true, verified: true, moved: moved.map(item => item.name), quarantine: quarantineRoot,
		message: '已隔离并复检 ' + moved.length + ' 个宿主包副本，其它插件未动。完整退出并重启 DSH 后生效。',
	}
}

function fixRestorePatchLayer(options = {}) {
	const profilesRoot = join(dshHome(), 'profiles')
	if (!existsSync(profilesRoot)) return { ok: false, message: '找不到 profiles 目录：' + profilesRoot }
	const targets = []
	for (const name of readDirNames(profilesRoot)) {
		if (name.includes('.stale')) continue
		const dir = join(profilesRoot, name)
		const backups = patchBackupNames(dir)
		if (backups.length === 0) continue
		const patchFile = join(dir, 'cordis.patch.yml')
		let size = -1
		try { size = statSync(patchFile).size } catch (error) { size = -1 }
		if (size <= 2) targets.push({ name, dir, patchFile, source: join(dir, backups[0]), backupName: backups[0] })
	}
	if (targets.length === 0) return { ok: true, unchanged: true, message: '没有需要恢复的 patch 层。' }
	const snapshots = []
	try {
		for (const target of targets) {
			const original = existsSync(target.patchFile) ? readFileSync(target.patchFile) : null
			const expected = readFileSync(target.source)
			const backup = join(backupDir(), 'patch-' + Date.now() + '-' + randomBytes(6).toString('hex') + '-' + snapshots.length)
			mkdirSync(backup, { recursive: true })
			if (original !== null) writeFileSync(join(backup, 'original.yml'), original)
			snapshots.push({ ...target, original, expected, backup })
		}
	} catch (error) {
		return { ok: false, message: '恢复前读取或备份 patch 层失败，未修改任何文件：' + String(error.message || error) }
	}
	const completed = []
	const attempted = []
	const rollback = () => {
		const errors = []
		for (const item of attempted.slice().reverse()) {
			try {
				if (item.original === null) {
					if (existsSync(item.patchFile)) unlinkSync(item.patchFile)
					if (existsSync(item.patchFile)) throw new Error('原文件不存在，但回滚后文件仍存在')
				} else {
					writeFileAtomic(item.patchFile, item.original)
					if (!readFileSync(item.patchFile).equals(item.original)) throw new Error('回滚后内容与原始文件不一致')
				}
			} catch (error) { errors.push(item.name + '（' + String(error.message || error) + '）') }
		}
		return errors
	}
	for (const target of snapshots) {
		// 在第一次可能覆盖之前登记当前项，写后复检失败也必须恢复它。
		attempted.push(target)
		try {
			copyFileSync(target.source, target.patchFile)
			const verified = typeof options.verify === 'function'
				? options.verify(target) === true
				: readFileSync(target.patchFile).equals(target.expected)
			if (!verified) throw new Error('恢复后内容与备份不一致')
			completed.push(target)
		} catch (error) {
			const errors = rollback()
			return { ok: false, restored: errors.length === 0, backup: target.backup,
				message: '恢复或复检失败（' + target.name + '）：' + String(error.message || error) + (errors.length === 0 ? '；当前项及此前改动已逐项读回并恢复。' : '；以下项目未通过恢复复检：' + errors.join('、')) }
		}
	}
	return { ok: true, verified: true, backup: snapshots[0].backup,
		message: '已按备份逐字复检并恢复 ' + completed.length + ' 个 patch 层：' + completed.map(item => item.name + ' <- ' + item.backupName).join('、') + '。重启桌面端生效。' }
}

function fixWorkspaceAcl() {
	const lock = acquireAclLock()
	if (lock === null) return { ok: false, message: '另一个 ACL 修复正在进行，稍后再试。' }
	try {
		return fixWorkspaceAclUnlocked()
	} finally {
		releaseAclLock(lock)
	}
}

function fixWorkspaceAclUnlocked() {
	if (!isWindows) return { ok: false, message: '当前平台不支持自动补 ACL，请手动检查目录权限。' }
	const registry = readWorkspaceRegistry()
	if (registry === null) return { ok: true, unchanged: true, message: '没有工作区注册表，不需要修。' }
	const sidResult = powershell('[Console]::Out.Write(([Security.Principal.WindowsIdentity]::GetCurrent()).User.Value)')
	const sid = sidResult.ok ? sidResult.out.trim() : ''
	if (sid.length === 0) return { ok: false, message: '拿不到当前用户 SID，无法补 ACL。' }

	const repaired = []
	const failed = []
	for (const workspace of registry.list) {
		const target = workspace.path
		if (!existsSync(target)) continue
		const probe = join(target, '.dsh-doctor-write-test-' + process.pid + '-' + Date.now() + '.tmp')
		let writable = true
		try { writeFileSync(probe, 'ok', 'utf8') } catch (error) { writable = false }
		finally { try { unlinkSync(probe) } catch (error) { /* ignore */ } }
		if (writable) continue

		const stamp = Date.now() + '-' + randomBytes(6).toString('hex')
		const jsonBackup = join(backupDir(), 'workspace-acl-' + stamp + '.json')
		const nativeBackup = join(backupDir(), 'workspace-acl-' + stamp + '.txt')
		let backup = null
		let restore = null
		const saved = doctorSys('acl-save', { path: target, file: jsonBackup })
		if (saved !== null && saved.ok === true && existsSync(jsonBackup)) {
			backup = jsonBackup
			restore = () => doctorSys('acl-restore', { file: jsonBackup })
		} else {
			const save = powershell('icacls ' + quote(target) + ' /save ' + quote(nativeBackup))
			if (save.ok && existsSync(nativeBackup)) {
				backup = nativeBackup
				restore = () => powershell('icacls ' + quote(dirname(target)) + ' /restore ' + quote(nativeBackup))
			}
		}
		if (backup === null) { failed.push(target + '：ACL 备份失败，未修改'); continue }
		const grant = powershell('icacls ' + quote(target) + ' /grant "*' + sid + ':(OI)(CI)F" /C')
		let verified = false
		try { writeFileSync(probe, 'ok', 'utf8'); verified = true } catch (error) { verified = false }
		finally { try { unlinkSync(probe) } catch (error) { /* ignore */ } }
		if (grant.ok && verified) { repaired.push(target + '（备份 ' + backup + '）'); continue }
		const restored = restore()
		const rollbackOk = restored !== null && restored.ok === true
		failed.push(target + '：' + (grant.err || grant.out || '仍然写不进去') + (rollbackOk
			? '；已执行 ACL 恢复，请重新体检确认' : '；恢复未确认，请立即使用备份人工恢复：' + backup))
	}
	if (repaired.length === 0 && failed.length === 0) return { ok: true, unchanged: true, message: '所有工作区都可写，不需要修。' }
	if (failed.length > 0) return { ok: false, message: '部分工作区修复失败：' + failed.join('；') }
	return { ok: true, verified: true, message: '已给当前账号补上完全控制并复测通过：' + repaired.join('、') + '。' }
}

/** 在 sessions/<workspace>/<sessionId>/ 里找该会话的日志文件。 */
function findSessionFile(sessionId) {
	const root = join(dshHome(), 'sessions')
	let workspaces = []
	try { workspaces = readdirSync(root) } catch (error) { return null }
	for (const workspace of workspaces) {
		const dir = join(root, workspace, sessionId)
		for (const name of ['session.v4.jsonl.zstd', 'session.jsonl.zstd', 'session.v3.jsonl.zstd']) {
			const file = join(dir, name)
			if (existsSync(file)) return file
		}
	}
	return null
}

/**
 * 一键把 danger-full-access 的旧会话改回 workspace-write + ask：
 * 往会话日志末尾追加三条合法事件（permission/preset、sandbox/mode、approval/policy），
 * 回放时最后一条生效；同时更新投影缓存并备份原文件。跳过当前正在用的会话。
 */
function fixPermissionTooBroad() {
	const cacheFile = join(dshHome(), 'storages', 'session_projcache.json')
	const cache = readJson(cacheFile)
	if (cache === null || typeof cache !== 'object') return { ok: false, message: '找不到会话权限投影缓存（' + cacheFile + '），无法修改。' }
	const tables = cache.tables !== undefined && cache.tables !== null ? cache.tables : null
	const sessions = tables !== null && tables.sessions !== undefined && tables.sessions !== null ? tables.sessions : null
	if (sessions === null) return { ok: false, message: '投影缓存里没有 sessions 表，无法修改。' }

	const targets = []
	for (const [sessionId, row] of Object.entries(sessions)) {
		const value = row !== null && row !== undefined && row.rows !== undefined && row.rows !== null
			&& row.rows.permissions !== undefined && row.rows.permissions !== null
			&& row.rows.permissions.val !== undefined && row.rows.permissions.val !== null
			? row.rows.permissions.val
			: null
		if (value === null) continue
		if (value.sandbox !== 'danger-full-access' && value.preset !== 'danger-full-access') continue
		targets.push({ sessionId, row, value })
	}
	if (targets.length === 0) return { ok: true, message: '没有 danger-full-access 的会话，不需要修。' }

	const backupDir = join(dshHome(), 'dsh-doctor-backups', 'session-perm-' + Date.now() + '-' + randomBytes(6).toString('hex'))
	try { mkdirSync(backupDir, { recursive: true }) } catch (error) { return { ok: false, message: '创建备份目录失败：' + String(error && error.message ? error.message : error) } }
	try { copyFileSync(cacheFile, join(backupDir, 'session_projcache.json')) } catch (error) { return { ok: false, message: '备份投影缓存失败：' + String(error && error.message ? error.message : error) } }

	const currentSession = typeof process.env.DSH_SESSION_ID === 'string' ? process.env.DSH_SESSION_ID : ''
	if (typeof zlib.zstdCompressSync !== 'function' || zstdDecompress === null) return { ok: false, message: '当前 Node 不支持 zstd，不能安全修改会话日志；请在各会话用 /permission 调整。' }
	const fixed = []
	const skipped = []
	const changed = []
	const rollback = () => {
		const errors = []
		for (const item of changed.slice().reverse()) {
			try { copyFileSync(item.backup, item.file) } catch (error) { errors.push(item.sessionId) }
		}
		try { copyFileSync(join(backupDir, 'session_projcache.json'), cacheFile) } catch (error) { errors.push('session_projcache.json') }
		return errors
	}
	for (const target of targets) {
		if (target.sessionId === currentSession) { skipped.push(target.sessionId + '（当前会话）'); continue }
		const file = findSessionFile(target.sessionId)
		if (file === null) { skipped.push(target.sessionId + '（找不到会话日志）'); continue }
		const backup = join(backupDir, target.sessionId + '.zstd')
		try {
			const text = decodeZstdFile(file)
			if (text === null) throw new Error('zstd 解压失败')
			const lines = text.split('\n').filter(line => line.trim().length > 0)
			let maxSeq = -1
			let lastPreset = null
			for (const line of lines) {
				try {
					const event = JSON.parse(line)
					if (typeof event.seq === 'number' && event.seq > maxSeq) maxSeq = event.seq
					if (event.type === 'permission/preset' && event.data !== undefined && event.data !== null) lastPreset = event.data.preset
				} catch (error) { /* 跳过坏行 */ }
			}
			if (lastPreset === 'workspace-write') { skipped.push(target.sessionId + '（已经是安全权限）'); continue }
			copyFileSync(file, backup)
			const now = Date.now()
			const appended = [
				{ type: 'permission/preset', seq: maxSeq + 1, time: now, data: { preset: 'workspace-write' } },
				{ type: 'sandbox/mode', seq: maxSeq + 2, time: now, data: { mode: 'workspace-write' } },
				{ type: 'approval/policy', seq: maxSeq + 3, time: now, data: { policy: 'ask' } },
			].map(event => JSON.stringify(event)).join('\n') + '\n'
			appendFileSync(file, zlib.zstdCompressSync(Buffer.from(appended, 'utf8')))
			const verified = decodeZstdFile(file)
			if (verified === null || !verified.includes('"preset":"workspace-write"') || !verified.includes('"policy":"ask"')) throw new Error('会话日志追加后无法复检')
			changed.push({ file, backup, sessionId: target.sessionId })
			target.row.rows.permissions.val = { preset: 'workspace-write', sandbox: 'workspace-write', approval: 'ask' }
			fixed.push(target.sessionId)
		} catch (error) {
			try { if (existsSync(backup)) copyFileSync(backup, file) } catch (restoreError) {
				const errors = rollback()
				return { ok: false, backup: backupDir, restored: errors.length === 0, message: '会话日志恢复失败：' + target.sessionId + '；请使用 ' + backupDir + ' 中的备份人工恢复。' }
			}
			skipped.push(target.sessionId + '（' + String(error && error.message ? error.message : error) + '，已恢复原日志）')
		}
	}
	if (fixed.length === 0) return { ok: true, unchanged: true, backup: backupDir, message: '没有可安全修改的旧会话；当前会话请用 /permission 调整。' + (skipped.length > 0 ? '跳过：' + skipped.join('；') : '') }
	try {
		writeFileAtomic(cacheFile, JSON.stringify(cache))
		const verified = readJson(cacheFile)
		for (const id of fixed) {
			const value = verified.tables.sessions[id].rows.permissions.val
			if (value.preset !== 'workspace-write' || value.sandbox !== 'workspace-write' || value.approval !== 'ask') throw new Error('投影缓存复检失败：' + id)
		}
	} catch (error) {
		const errors = rollback()
		return { ok: false, backup: backupDir, restored: errors.length === 0, message: '投影缓存更新或复检失败：' + String(error.message || error) + (errors.length === 0 ? '；日志和缓存均已从备份恢复。' : '；以下文件未恢复：' + errors.join('、')) }
	}
	const parts = ['已把并复检 ' + fixed.length + ' 个会话改成 workspace-write + ask']
	if (skipped.length > 0) parts.push('跳过 ' + skipped.length + ' 个：' + skipped.slice(0, 5).join('；') + (skipped.length > 5 ? ' 等' : ''))
	parts.push('会话日志与投影缓存已备份到 ' + backupDir)
	parts.push('重开/重启这些会话后生效；当前会话请用 /permission 自己切换')
	return { ok: true, verified: true, backup: backupDir, message: parts.join('。') }
}

const FIXES = {
	'desktop-label': fixDesktopLabel,
	'workspace-label': fixWorkspaceLabel,
	'compact-credentials': fixCompactCredentials,
	'create-workspace-dir': fixCreateWorkspaceDir,
	'workspace-entry': fixWorkspaceEntries,
	'profile-host-dup': fixProfileHostDup,
	'restore-patch-layer': fixRestorePatchLayer,
	'allow-plugin-version': fixAllowPluginVersion,
	'revoke-plugin-version': fixRevokePluginVersion,
	'workspace-acl': fixWorkspaceAcl,
	'permission-too-broad': fixPermissionTooBroad,
	'reap-zombies': fixReapZombies,
	'disable-profile-entry': fixDisableProfileEntry,
	'restore-profile-snapshot': fixRestoreProfileSnapshot,
	'remap-reasoning-effort': fixRemapReasoningEffort,
	'refresh-shell': () => {
		const ok = refreshShellIcons()
		return { ok, message: ok ? '已通知外壳重新取图标（不用重启资源管理器）。' : '刷新外壳失败，可以手动重启资源管理器。' }
	},
}

/* ── 修复录（history.jsonl）──────────────────────────────────────────── */

function historyPath() {
	return join(dshHome(), 'dsh-doctor', 'history.jsonl')
}

/** 修复录超过 256 KB 就轮转到 history.1.jsonl（只留一代），不会一直长。 */
const HISTORY_ROTATE_BYTES = 256 * 1024

function appendHistory(entry) {
	try {
		mkdirp(dirname(historyPath()))
		try {
			if (statSync(historyPath()).size > HISTORY_ROTATE_BYTES) {
				try { unlinkSync(historyPath() + '.1') } catch (error) { /* ignore */ }
				renameSync(historyPath(), historyPath() + '.1')
			}
		} catch (error) { /* 没有旧文件或轮转失败都不影响记录 */ }
		appendFileSync(historyPath(), JSON.stringify(entry) + '\n', 'utf8')
	} catch (error) { /* 记录失败不影响修复本身 */ }
}

function readHistoryLines(file, limit) {
	if (limit <= 0 || !existsSync(file)) return []
	try { return readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).slice(-limit) } catch (error) { return [] }
}

function readHistory(limit = 50) {
	// 刚轮转完主文件会很薄：不够 limit 条就从上一代补齐，面板修复录不断档。
	let lines = readHistoryLines(historyPath(), limit)
	if (lines.length < limit) {
		lines = readHistoryLines(historyPath() + '.1', limit - lines.length).concat(lines)
	}
	const entries = []
	for (const line of lines) {
		try { entries.push(JSON.parse(line)) } catch (error) { /* 跳过坏行 */ }
	}
	return entries.reverse()
}

/* ── 跨平台通知 / 打开浏览器 ─────────────────────────────────────────── */

function psQuote(value) {
	return "'" + String(value).replace(/'/g, "''") + "'"
}

function applescriptString(value) {
	return '"' + String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'
}

function openBrowser(url) {
	try {
		if (isWindows) spawn('cmd.exe', ['/c', 'start', '', url], { windowsHide: true, stdio: 'ignore', detached: true }).unref()
		else if (process.platform === 'darwin') spawn('open', [url], { stdio: 'ignore', detached: true }).unref()
		else spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref()
	} catch (error) { /* ignore */ }
}

/** 系统级通知：Windows 气泡 / macOS 通知中心 / Linux notify-send。 */
/** Electron 的 CJS 互操作在不同版本里形态不同（default / 'module.exports'），挨个找。 */
function pickElectronNotification(subject) {
	const seen = new Set()
	const queue = [subject]
	let guard = 0
	while (queue.length > 0 && guard < 20) {
		guard += 1
		const current = queue.shift()
		if (current === null || current === undefined || typeof current !== 'object' || seen.has(current)) continue
		seen.add(current)
		if (typeof current.Notification === 'function') return current.Notification
		for (const key of ['default', 'module.exports']) {
			try {
				if (current[key] !== undefined && current[key] !== null) queue.push(current[key])
			} catch (error) { /* ignore */ }
		}
	}
	return null
}

/** 跨平台系统通知。优先用宿主自己的 Electron 通知，让系统上显示的是 DSH 而不是 PowerShell。 */
async function notify(title, body) {
	const detail = []
	if (process.versions.electron) {
		let subject = null
		try {
			subject = await import('electron')
		} catch (error) {
			detail.push('import: ' + String(error && error.message ? error.message : error))
		}
		if (subject === null || subject === undefined) {
			try {
				subject = requireFromHere('electron')
			} catch (error) {
				detail.push('require: ' + String(error && error.message ? error.message : error))
			}
		}
		const Notification = pickElectronNotification(subject)
		if (typeof Notification === 'function') {
			const supported = typeof Notification.isSupported === 'function' ? Notification.isSupported() : true
			if (supported) {
				try {
					new Notification({ title: String(title), body: String(body) }).show()
					return { via: 'electron', detail: detail.join(' | ') }
				} catch (error) {
					detail.push('show: ' + String(error && error.message ? error.message : error))
				}
			} else {
				detail.push('Notification.isSupported() === false')
			}
		} else {
			const describe = (value, depth) => {
				if (value === null) return 'null'
				if (value === undefined) return 'undefined'
				if (typeof value !== 'object') return typeof value
				if (depth > 0) return 'object'
				let keys = []
				try { keys = Object.keys(value).slice(0, 14) } catch (error) { keys = ['(unreadable)'] }
				return 'object[' + keys.join(',') + ']'
			}
			detail.push('dump: top=' + describe(subject, 0)
				+ ' default=' + describe(subject !== null && subject !== undefined ? subject.default : undefined, 0)
				+ " module.exports=" + describe(subject !== null && subject !== undefined ? subject['module.exports'] : undefined, 0))
		}
	}
	try {
		if (isWindows) {
			const script = [
				'Add-Type -AssemblyName System.Windows.Forms',
				'Add-Type -AssemblyName System.Drawing',
				'$n = New-Object System.Windows.Forms.NotifyIcon',
				'$n.Icon = [System.Drawing.SystemIcons]::Warning',
				'$n.Visible = $true',
				'$n.ShowBalloonTip(8000, ' + psQuote(title) + ', ' + psQuote(body) + ', [System.Windows.Forms.ToolTipIcon]::Warning);',
				'Start-Sleep -Seconds 6',
				'$n.Dispose()',
			].join('; ')
			const encoded = Buffer.from(script, 'utf16le').toString('base64')
			spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { windowsHide: true, timeout: 20000 })
			return { via: 'powershell', detail: detail.join(' | ') }
		}
		if (process.platform === 'darwin') {
			spawnSync('osascript', ['-e', 'display notification ' + applescriptString(body) + ' with title ' + applescriptString(title)], { timeout: 10000 })
			return { via: 'osascript', detail: detail.join(' | ') }
		}
		spawnSync('notify-send', [title, body], { timeout: 10000 })
		return { via: 'notify-send', detail: detail.join(' | ') }
	} catch (error) {
		return { via: 'none', detail: String(error && error.message ? error.message : error) }
	}
}

/** 除交互面板外，只有显式开启时才由 host 自己弹系统通知（默认关闭：PowerShell 弹窗的归因是错的）。 */
function hostNotifyEnabled() {
	return String(process.env.DSH_DOCTOR_NOTIFY || '').toLowerCase() === 'host'
}

function findRuntime() {
	const pick = (out) => {
		const lines = out.split(/\r?\n/).map(line => line.trim()).filter(line => line.length > 0)
		const preferred = lines.find(line => /\.(cmd|exe|bat)$/i.test(line))
		return preferred !== undefined ? preferred : lines[0]
	}
	const dsh = shell(isWindows ? 'where.exe dsh' : 'which -a dsh 2>/dev/null || command -v dsh 2>/dev/null')
	if (dsh.ok && dsh.out.length > 0) {
		const first = pick(dsh.out)
		if (first && existsSync(first)) return { command: first, args: [], label: first, kind: 'dsh' }
	}
	const npx = shell(isWindows ? 'where.exe npx' : 'which -a npx 2>/dev/null || command -v npx 2>/dev/null')
	if (npx.ok && npx.out.length > 0) {
		const first = pick(npx.out)
		if (first && existsSync(first)) return { command: first, args: ['-y', '@deepseek-ai/dsh@next'], label: 'npx @deepseek-ai/dsh@next', kind: 'npx' }
	}
	return null
}

/**
 * Windows 的 dsh.cmd shim 会把子进程 stdout 写到自己的控制台，Node 的管道/文件
 * 重定向抓不到 token。直接解析出 node_modules/.../dsh/lib/bin.js，用 node 启动。
 */
function nodeEntryFor(runtime) {
	if (!isWindows || runtime === null) return null
	const command = String(runtime.command || '')
	if (!/\.(cmd|bat)$/i.test(command)) return null
	const bin = join(dirname(command), 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js')
	if (!existsSync(bin)) return null
	return { command: 'node', prefix: [bin], label: 'node ' + bin }
}

function portFree(port) {
	return new Promise((resolve) => {
		const server = createServer()
		server.once('error', () => resolve(false))
		server.once('listening', () => server.close(() => resolve(true)))
		server.listen(port, '127.0.0.1')
	})
}

async function waitForHttp(url, timeoutMs) {
	const deadline = Date.now() + timeoutMs
	while (Date.now() < deadline) {
		try {
			const response = await fetch(url, { signal: AbortSignal.timeout(1500) })
			if (response.status < 500) return true
		} catch (error) { /* 还没起来 */ }
		await new Promise(resolve => setTimeout(resolve, 500))
	}
	return false
}

function stampForFile() {
	const now = new Date()
	const pad = (value) => String(value).padStart(2, '0')
	return String(now.getFullYear()) + pad(now.getMonth() + 1) + pad(now.getDate()) + '-' + pad(now.getHours()) + pad(now.getMinutes())
}

/** 逃生时给网页版 DSH 的交接报告：现状 + 问题清单 + 已经试过什么。 */
/** 逃生交接 = 求助报告 + 一段"你先看这个"的话，直接丢给网页版 DSH 就能接着修。 */
async function writeHandoffReport() {
	try {
		const findings = await scanCached()
		const report = buildAiReport(findings)
		const head = [
			'# DSH 桌面端 · 逃生交接报告',
			'',
			'> 由「DSH 私人医生」生成 · ' + new Date().toLocaleString(),
			'> 桌面端已经修不动了，所以把问题清单交给网页版继续。下面这份是给 AI 看的报告，问题点已按严重度排好。',
			'',
			'```text',
			'我是从 DSH 桌面端逃过来的：桌面端起不来，或者我修不好。',
			'这份文件是桌面端「私人医生」生成的体检报告，问题点已经列出来了。',
			'请按严重度从高到低处理；每条都告诉我改了什么、怎么验证、怎么回滚。',
			'网页版和桌面端共享同一个 ~/.dsh，修的是同一份数据。',
			'```',
			'',
			'---',
			'',
		].join('\n')
		const text = head + report
		const directory = existsSync(desktopPath()) ? desktopPath() : join(dshHome(), 'dsh-doctor')
		mkdirp(directory)
		const file = join(directory, 'dsh-doctor-交接-' + stampForFile() + '.md')
		writeFileSync(file, text, 'utf8')
		return file
	} catch (error) {
		return null
	}
}

/** 从逃生实例的启动日志里抠出带 token 的地址；没有就退回裸地址。 */
function tokenizedUrl(port, logFile) {
	if (typeof logFile === 'string') {
		try {
			const text = readFileSync(logFile, 'utf8')
			const matches = text.match(/https?:\/\/127\.0\.0\.1:(\d+)\/\?token=([A-Za-z0-9._~-]+)/g)
			if (matches !== null && matches.length > 0) return matches[matches.length - 1]
		} catch (error) { /* ignore */ }
	}
	return 'http://127.0.0.1:' + port + '/'
}

/** 把带 token 的地址落到桌面：浏览器没自动弹出来时，用户还能手动复制。 */
function writeUrlHint(url) {
	try {
		const directory = existsSync(desktopPath()) ? desktopPath() : join(dshHome(), 'dsh-doctor')
		mkdirp(directory)
		const file = join(directory, 'dsh-doctor-网页版地址.txt')
		writeFileSync(file,
			'DSH 网页版（逃生）地址：\n' + url + '\n\n'
			+ '如果浏览器没有自动打开，把上面那行整段复制到浏览器地址栏（注意要带上 token）。\n'
			+ '这个实例会一直开着；再点「起网页版」会复用同一个实例，不会新开。\n', 'utf8')
		return file
	} catch (error) {
		return null
	}
}

/** 逃生启动互斥锁：两个窗口同时点「起网页版」会各起一个实例、互不知情。 */
function acquireRescueLock() {
	const file = join(dshHome(), 'dsh-doctor', 'rescue.lock')
	try {
		mkdirp(dirname(file))
		if (existsSync(file)) {
			let age = 0
			try { age = Date.now() - statSync(file).mtimeMs } catch (error) { age = 0 }
			// npx 首次要联网下载，等待上限 3 分钟，锁的过期时间不能比它短。
			if (age < 180000) return { busy: true }
			try { unlinkSync(file) } catch (error) { /* 过期锁清掉 */ }
		}
		writeFileSync(file, String(process.pid), { encoding: 'utf8', flag: 'wx' })
		return { file }
	} catch (error) {
		return { error: String(error && error.message ? error.message : error) }
	}
}

function releaseRescueLock(file) {
	try {
		if (readFileSync(file, 'utf8').trim() === String(process.pid)) unlinkSync(file)
	} catch (error) { /* 已清理或不属于本进程 */ }
}

async function rescueWeb(options = {}) {
	const safe = options !== null && typeof options === 'object' && options.safe === true
	const lock = acquireRescueLock()
	if (lock.busy === true) {
		return {
			ok: false,
			message: '已经有另一个窗口在启动' + (safe ? '安全模式' : '逃生实例') + '（互斥锁 3 分钟内有效）。\n'
				+ '等它起好后再点一次就会复用；一直没起来就看日志 ~/.dsh/dsh-doctor/rescue-*.log。',
		}
	}
	// 锁建不起来（目录不可写等）不该拦住逃生本身：直接继续，只是失去互斥保护。
	if (typeof lock.file !== 'string') return await rescueWebUnlocked({ safe })
	try {
		return await rescueWebUnlocked({ safe })
	} finally {
		releaseRescueLock(lock.file)
	}
}

async function rescueWebUnlocked(options = {}) {
	const safe = options !== null && typeof options === 'object' && options.safe === true
	const runtime = findRuntime()
	if (runtime === null) {
		return {
			ok: false,
			message: '这台电脑没有可用的 dsh 运行时（PATH 里既没有 dsh 也没有 npx）。\n'
				+ '两种情况：① 只装了 DSH 桌面端、没装命令行——请用「环境包」（自带 node，解压即用）；'
				+ '② 装了 Node 但没配进 PATH——装一遍 Node 再点一次。',
		}
	}

	// 1) 先复用已经在跑的逃生实例，避免每次点都新开一个、旧标签页变成"尸体"。
	const previous = readRescueRegistry()
	if (previous !== null && typeof previous.port === 'number' && (previous.safe === true) === safe && portInUse(previous.port)) {
		const previousBase = 'http://127.0.0.1:' + previous.port + '/'
		if (await waitForHttp(previousBase, 5000)) {
			const previousUrl = tokenizedUrl(previous.port, previous.log)
			openBrowser(previousUrl)
			const handoffFile = await writeHandoffReport()
			const urlHint = writeUrlHint(previousUrl)
			return {
				ok: true,
				reused: true,
				url: previousBase,
				handoff: handoffFile,
				urlFile: urlHint,
				message: '复用已在运行的逃生实例：' + previousBase + '\n'
					+ (urlHint !== null ? '桌面上已写好地址：' + urlHint + '\n' : '')
					+ '（已用带 token 的地址重开浏览器；之前那些报 Failed to fetch 的旧标签页可以直接关掉。）',
			}
		}
	}

	let port = 0
	for (let attempt = 0; attempt < 6; attempt += 1) {
		const candidate = 47000 + Math.floor(Math.random() * 1900)
		if (await portFree(candidate)) { port = candidate; break }
	}
	if (port === 0) return { ok: false, message: '在 47000–48999 里找不到空闲端口。' }
	const url = 'http://127.0.0.1:' + port + '/'

	const appArgs = safe ? ['rescue', '--from-default-profile', 'web'] : ['web']
	// 2) 逃生实例的 stdout/stderr 落盘，起不来时才有证据可查。
	const logFile = join(dshHome(), 'dsh-doctor', 'rescue-' + port + '.log')
	mkdirp(dirname(logFile))
	let logFd = -1
	try { logFd = openSync(logFile, 'a') } catch (error) { logFd = -1 }
	const stdio = logFd >= 0 ? ['ignore', logFd, logFd] : 'ignore'

	try {
		const direct = nodeEntryFor(runtime)
		if (isWindows) {
			if (direct !== null) {
				spawn(direct.command, direct.prefix.concat(appArgs, ['--port', String(port), '--no-open']), {
					cwd: homedir(), windowsHide: true, stdio, detached: true,
				}).unref()
			} else {
				// Windows 下 Node 不能直接 spawn .cmd/.bat（会抛 EINVAL），必须套一层 cmd.exe /c。
				const isBatch = /\.(cmd|bat)$/i.test(runtime.command)
				const command = isBatch ? (process.env.ComSpec || 'cmd.exe') : runtime.command
				const args = isBatch
					? ['/c', runtime.command].concat(runtime.args, appArgs, ['--port', String(port), '--no-open'])
					: runtime.args.concat(appArgs, ['--port', String(port), '--no-open'])
				spawn(command, args, { cwd: homedir(), windowsHide: true, stdio, detached: true }).unref()
			}
		} else {
			spawn(runtime.command, runtime.args.concat(appArgs, ['--port', String(port), '--no-open']), {
				cwd: homedir(), stdio, detached: true,
			}).unref()
		}
	} catch (error) {
		return { ok: false, message: '启动失败：' + String(error && error.message ? error.message : error) }
	}
	// npx 第一次要下载，给它最多 3 分钟；本机 dsh 30 秒足够。
	const waitMs = runtime.kind === 'npx' ? 180000 : 30000
	const ready = await waitForHttp(url, waitMs)
	if (!ready) {
		const npxHint = runtime.kind === 'npx'
			? '\n这次走的是 npx（需要联网下载 DSH）。如果一直没反应或报错，说明这台机器没有可用的 Node 环境——下载「环境包」解压后运行即可，不需要装 Node。'
			: ''
		return {
			ok: false,
			log: logFile,
			message: '已尝试启动（' + runtime.label + ' --port ' + port + '），但 ' + Math.round(waitMs / 1000) + ' 秒内没起来。'
				+ '\n日志：' + logFile + npxHint,
		}
	}
	writeRescueRegistry({ port, url, log: logFile, startedAt: new Date().toISOString(), safe })
	let authenticatedUrl = tokenizedUrl(port, logFile)
	// node 启动后输出可能比 HTTP 就绪晚几十毫秒，给 token 最多 3 秒。
	for (let attempt = 0; attempt < 10 && authenticatedUrl.indexOf('token=') < 0; attempt += 1) {
		await new Promise(resolve => setTimeout(resolve, 300))
		authenticatedUrl = tokenizedUrl(port, logFile)
	}
	try {
		openBrowser(authenticatedUrl)
	} catch (error) { /* 浏览器打不开也不影响服务 */ }
	const handoff = await writeHandoffReport()
	const urlHint = writeUrlHint(authenticatedUrl)
	const lines = [(safe ? '安全模式已启动：' : '网页版已启动：') + url]
	if (urlHint !== null) lines.push('桌面上已写好地址：' + urlHint + '（浏览器没弹出来就手动复制它）')
	lines.push(authenticatedUrl.indexOf('token=') >= 0
		? '已用带 token 的地址打开浏览器（不带 token 的页面会报 Failed to fetch）。'
		: '注意：启动日志里没找到 token，如果页面报 Failed to fetch，看日志：' + logFile)
	if (handoff === null) {
		lines.push('（交接报告写入失败，可以在面板里手动导出。）')
	} else {
		lines.push('桌面上已生成交接报告：' + handoff)
		lines.push('把它拖给网页版 DSH，让它按里面的问题清单接着修。')
	}
	if (safe) lines.push('安全模式使用官方 rescue profile（从 web 模板重建），不加载桌面 profile 的插件。')
	lines.push('（以后再点同样的入口会复用这个实例，不会新开。）')
	return {
		ok: true,
		safe,
		url,
		handoff,
		urlFile: urlHint,
		log: logFile,
		message: lines.join('\n'),
	}
}

/* ── 自动巡检 / 刷新外壳 / 僵尸进程回收 ─────────────────────────────── */

function autoFixEnabled() {
	if (String(process.env.DSH_DOCTOR_AUTOFIX || '1').toLowerCase() === '0') return false
	// 手动测试/演示时暂停自动修复：touch 这个文件即可，不用改环境变量或重启。
	if (existsSync(join(dshHome(), 'dsh-doctor', 'autofix.pause'))) return false
	return true
}

/** 让 Explorer 重新取图标（SHChangeNotify），不用重启资源管理器、不闪。 */
function refreshShellIcons() {
	if (!isWindows) return false
	// 引擎优先（原生调用，不起 PowerShell 进程）；没配或失败走 Add-Type。
	const viaEngine = doctorSys('shell-refresh', {})
	if (viaEngine !== null && viaEngine.ok === true) return true
	const script = [
		"$sig = @'",
		'using System;',
		'using System.Runtime.InteropServices;',
		'public class DshDocShell {',
		'  [DllImport("shell32.dll")] public static extern void SHChangeNotify(int e, uint f, IntPtr i1, IntPtr i2);',
		'}',
		"'@",
		'Add-Type -TypeDefinition $sig',
		'[DshDocShell]::SHChangeNotify(0x08000000, 0x1000, [IntPtr]::Zero, [IntPtr]::Zero)',
	].join('; ')
	const result = powershell(script)
	return result.ok
}

/** 列出"命令行里带 dsh + web + --port"的进程。 */
function listDshWebProcesses() {
	if (!isWindows) return []
	const script = [
		'$items = @()',
		'Get-CimInstance Win32_Process -Filter "Name=\'node.exe\' OR Name=\'cmd.exe\'" | ForEach-Object {',
		'  $line = [string]$_.CommandLine',
		'  if ($line -match "dsh" -and $line -match "web" -and $line -match "--port\\s+(\\d+)") {',
		'    $items += [pscustomobject]@{ pid = $_.ProcessId; port = [int]$Matches[1]; cmd = $line }',
		'  }',
		'}',
		'[Console]::Out.Write(($items | ConvertTo-Json -Compress -Depth 3))',
	].join('; ')
	const result = powershell(script)
	if (!result.ok || result.out.length === 0) return []
	try {
		const parsed = JSON.parse(result.out)
		return Array.isArray(parsed) ? parsed : [parsed]
	} catch (error) {
		return []
	}
}

/** 读一个包的 clients 导出路径（exports["./client"]）。 */
function clientExportPath(installed) {
	const exp = installed.exports
	if (exp === null || typeof exp !== 'object') return null
	const entry = exp['./client']
	if (typeof entry === 'string') return entry
	if (entry !== null && typeof entry === 'object' && typeof entry.default === 'string') return entry.default
	return null
}

/**
 * 依赖名 / 包名 / 客户端模块 id 必须三者一致。
 * 改了 npm 包名却忘了同步 cordis.patch.yml 的 name 或 client.js 里的
 * `window.__ModuleLoader__.load({ id })` 时：宿主半边还能跑（接口正常），
 * 浏览器半边却会静默不注册——表现就是侧边栏图标和面板"被挤掉了"。
 */
function checkBundleIdentityDrift() {
	const findings = []
	const profilesRoot = join(dshHome(), 'profiles')
	for (const profileName of readDirNames(profilesRoot)) {
		if (profileName.includes('.stale')) continue
		const profileDir = join(profilesRoot, profileName)
		const pkg = readJson(join(profileDir, 'package.json'))
		if (pkg === null || pkg.dependencies === undefined || pkg.dependencies === null) continue
		for (const depName of Object.keys(pkg.dependencies)) {
			const packageDir = join(profileDir, 'node_modules', depName)
			const installed = readJson(join(packageDir, 'package.json'))
			if (installed === null || typeof installed.name !== 'string') continue

			if (installed.name !== depName) {
				findings.push(finding('bundle-identity-drift', 'high',
					'依赖名与包名不一致：' + depName,
					'profile「' + profileName + '」的依赖名为 `' + depName + '`，安装包声明的名称为 `' + installed.name + '`。'
						+ 'DSH 以包名标识客户端模块：名称不一致时宿主插件仍可加载（接口与体检正常），'
						+ '但侧边栏图标与面板不会注册。处理方式：将 `name:` 与依赖名对齐后重新安装 bundle。',
					packageDir, null))
				continue
			}

			const decl = installed.dsh !== undefined && installed.dsh !== null && installed.dsh.client !== undefined ? installed.dsh.client : null
			if (decl === null) continue
			const clientRel = clientExportPath(installed)
			if (clientRel === null) continue
			const clientFile = join(packageDir, clientRel)
			let source = ''
			try { source = readFileSync(clientFile, 'utf8').slice(0, 4096) } catch (error) { continue }
			const match = /__ModuleLoader__\.load\(\{\s*id:\s*['"]([^'"]+)['"]/.exec(source)
			if (match !== null && match[1] !== depName) {
				findings.push(finding('bundle-identity-drift', 'high',
					'客户端模块 id 与包名不一致：' + depName,
					'`' + clientFile + '` 注册的模块 id 为 `' + match[1] + '`，包名为 `' + installed.name + '`。'
						+ '该不一致在宿主侧不可见，但浏览器端会静默失败，导致侧边栏图标与面板不显示。'
						+ '处理方式：将 id 改为包名后重新安装 bundle。',
					clientFile, null))
			}
		}
	}
	return findings
}

/**
 * 直接解 asar，不依赖 Electron。
 * 头格式：[uint32 4][uint32 载荷长度][uint32 JSON 长度][JSON][补齐到 4 字节]，
 * 数据区从 16 + 对齐后的 JSON 长度开始，条目 offset 相对数据区。
 * 任何一步不对（文件不存在、头损坏、条目缺失）都返回 null，由调用方降级。
 */
function readAsarJson(asarPath, entryName) {
	let fd
	try {
		fd = openSync(asarPath, 'r')
		const head = Buffer.alloc(16)
		if (readSync(fd, head, 0, 16, 0) !== 16) return null
		if (head.readUInt32LE(0) !== 4) return null
		const jsonLength = head.readUInt32LE(12)
		if (!(jsonLength > 0 && jsonLength <= 64 * 1024 * 1024)) return null
		const headerBuffer = Buffer.alloc(jsonLength)
		if (readSync(fd, headerBuffer, 0, jsonLength, 16) !== jsonLength) return null
		const header = JSON.parse(headerBuffer.toString('utf8'))
		const entry = header !== null && header.files ? header.files[entryName] : null
		if (entry === null || entry === undefined || entry.files !== undefined) return null
		const size = Number(entry.size)
		const offset = Number(entry.offset)
		if (!Number.isFinite(size) || !Number.isFinite(offset) || size <= 0) return null
		const dataOffset = 16 + Math.ceil(jsonLength / 4) * 4
		const buffer = Buffer.alloc(size)
		if (readSync(fd, buffer, 0, size, dataOffset + offset) !== size) return null
		return JSON.parse(buffer.toString('utf8'))
	} catch (error) {
		return null
	} finally {
		try { if (fd !== undefined) closeSync(fd) } catch (error) { /* ignore */ }
	}
}

/**
 * Windows 卸载表里的 DeepSeek Harness 条目：安装目录 + DisplayVersion。
 * Electron 宿主里用不上；CLI / EXE / 环境包靠它找到安装位置。
 */
function windowsDesktopEntry() {
	if (!isWindows) return null
	const roots = [
		'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
		'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
		'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
	]
	for (const root of roots) {
		const found = spawnSync('reg', ['query', root, '/s', '/f', 'DeepSeek Harness', '/d'], { encoding: 'utf8', windowsHide: true })
		if (found === null || found.status !== 0 || typeof found.stdout !== 'string') continue
		const key = found.stdout.split(/\r?\n/).map(line => line.trim()).find(line => line.startsWith('HKEY_'))
		if (key === undefined) continue
		const detail = spawnSync('reg', ['query', key], { encoding: 'utf8', windowsHide: true })
		if (detail === null || detail.status !== 0 || typeof detail.stdout !== 'string') continue
		const values = {}
		for (const line of detail.stdout.split(/\r?\n/)) {
			const match = /^\s+(\S+)\s+REG_[A-Z_]+\s+(.*)$/.exec(line)
			if (match !== null) values[match[1]] = match[2].trim()
		}
		return {
			version: typeof values.DisplayVersion === 'string' ? values.DisplayVersion : '',
			installDir: typeof values.InstallLocation === 'string' ? values.InstallLocation : '',
		}
	}
	return null
}

/**
 * 从磁盘上的安装包读桌面端版本：先读 app.asar 里的 package.json，
 * 读不到再用卸载表的 DisplayVersion（两者由同一次安装写入，值一致）。
 * 都拿不到就返回 null——版本判断宁可不报，也不能拿过期数据误报。
 */
function installedRuntimeFromDisk() {
	const entry = windowsDesktopEntry()
	if (entry !== null && entry.installDir.length > 0) {
		const asarPath = join(entry.installDir, 'resources', 'app.asar')
		const meta = readAsarJson(asarPath, 'package.json')
		if (meta !== null && typeof meta.version === 'string') {
			return { version: meta.version, source: asarPath, exact: true }
		}
	}
	if (process.platform === 'darwin') {
		for (const asarPath of [
			'/Applications/DeepSeek Harness.app/Contents/Resources/app.asar',
			join(homedir(), 'Applications', 'DeepSeek Harness.app', 'Contents', 'Resources', 'app.asar'),
		]) {
			const meta = readAsarJson(asarPath, 'package.json')
			if (meta !== null && typeof meta.version === 'string') {
				return { version: meta.version, source: asarPath, exact: true }
			}
		}
	}
	if (entry !== null && entry.version.length > 0) {
		return { version: entry.version, source: 'registry:uninstall', exact: true }
	}
	return null
}

let runtimeCache = null

/**
 * 当前 DSH 运行时的真实版本：
 *   - Electron 宿主里 fs 能读 app.asar（process.resourcesPath），最准；
 *   - CLI / EXE / 环境包自己解磁盘上的 app.asar，或读卸载表（都是精确值）；
 *   - 都拿不到才退回 ~/.dsh/dsh-runtimes 的 runtime.json（桌面端更新后经常不刷新）。
 */
function installedRuntime() {
	const forced = process.env.DSH_DOCTOR_RUNTIME_VERSION
	if (typeof forced === 'string' && EXACT_SEMVER_PATTERN.test(forced)) return { version: forced, source: 'env:DSH_DOCTOR_RUNTIME_VERSION', exact: true }
	if (runtimeCache !== null && Date.now() - runtimeCache.at < 60000) return runtimeCache.value
	let value = null
	if (typeof process.resourcesPath === 'string' && process.resourcesPath.length > 0) {
		const meta = readJson(join(process.resourcesPath, 'app.asar', 'package.json'))
		if (meta !== null && typeof meta.version === 'string') {
			value = { version: meta.version, source: join(process.resourcesPath, 'app.asar'), exact: true }
		}
	}
	if (value === null) value = installedRuntimeFromDisk()
	if (value === null) {
		const runtimeFile = join(dshHome(), 'dsh-runtimes', 'dsh-primary-runtime', 'runtime.json')
		const meta = readJson(runtimeFile)
		if (meta !== null && typeof meta.desktopVersion === 'string') {
			value = { version: meta.desktopVersion, source: runtimeFile, exact: false }
		}
	}
	runtimeCache = { at: Date.now(), value }
	return value
}

/**
 * profile 里 @deepseek-ai/* 插件固定在旧版本时，运行时的兼容性守卫会直接禁用它们。
 * 表现是插件仍在列表里、但功能不工作（或启动时 "did not activate"）。
 */
/** 解析 `1.2.3-rc.4+build`；非法返回 null。build 元数据不参与比较。 */
function parseSemver(text) {
	const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(text).trim())
	if (match === null) return null
	return {
		main: [Number(match[1]), Number(match[2]), Number(match[3])],
		pre: match[4] === undefined ? [] : match[4].split('.'),
	}
}

/** semver 大小比较：-1 / 0 / 1；任一侧非法返回 null。 */
function compareSemver(left, right) {
	const a = typeof left === 'string' ? parseSemver(left) : left
	const b = typeof right === 'string' ? parseSemver(right) : right
	if (a === null || b === null) return null
	for (let i = 0; i < 3; i += 1) {
		if (a.main[i] !== b.main[i]) return a.main[i] < b.main[i] ? -1 : 1
	}
	if (a.pre.length === 0 && b.pre.length === 0) return 0
	// 有预发布标记的版本小于同号正式版：1.0.0-rc.1 < 1.0.0
	if (a.pre.length === 0) return 1
	if (b.pre.length === 0) return -1
	for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i += 1) {
		const x = a.pre[i]
		const y = b.pre[i]
		if (x === undefined) return -1
		if (y === undefined) return 1
		if (x === y) continue
		const xNumeric = /^\d+$/.test(x)
		const yNumeric = /^\d+$/.test(y)
		if (xNumeric && yNumeric) return Number(x) < Number(y) ? -1 : 1
		if (xNumeric) return -1
		if (yNumeric) return 1
		return x < y ? -1 : 1
	}
	return 0
}

/** 解析 `1` / `1.2` / `1.2.x` 这类可缺省的版本；x、* 与缺省段记为 null。 */
function parsePartialSemver(text) {
	const match = /^v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(text).trim())
	if (match === null) return null
	const part = value => (value === undefined || /^[xX*]$/.test(value) ? null : Number(value))
	return {
		main: [part(match[1]), part(match[2]), part(match[3])],
		pre: match[4] === undefined ? [] : match[4].split('.'),
	}
}

/**
 * 判断版本是否落在范围内，语义与 dsh-app-boot 用的 semver 一致（含预发布）。
 * 只覆盖生态里实际出现的写法：精确、^、~、>=、>、<=、<、x、*、空格并列。
 * 认不出的写法返回 null——宁可说"无法判定"，也不能瞎报不兼容。
 */
function semverSatisfies(version, range) {
	if (typeof range !== 'string') return null
	const alternatives = range.trim().split(/\s*\|\|\s*/)
	let unknown = false
	for (const alternative of alternatives) {
		const result = semverSatisfiesSingle(version, alternative)
		if (result === true) return true
		if (result === null) unknown = true
	}
	return unknown ? null : false
}

function semverSatisfiesSingle(version, range) {
	const target = parseSemver(version)
	if (target === null || typeof range !== 'string') return null
	const text = range.trim()
	if (text === '' || text === '*' || text === 'x' || text === 'X') return true
	if (text === 'workspace:*' || text === 'workspace:^' || text === 'workspace:~') return true

	const comparators = text.split(/\s+/)
	let result = true
	for (const comparator of comparators) {
		const match = /^(\^|~|>=|<=|>|<|=)?(.+)$/.exec(comparator)
		if (match === null) return null
		const operator = match[1] === undefined ? '=' : match[1]
		const partial = parsePartialSemver(match[2])
		if (partial === null) return null
		const lower = {
			main: [partial.main[0] === null ? 0 : partial.main[0], partial.main[1] === null ? 0 : partial.main[1], partial.main[2] === null ? 0 : partial.main[2]],
			pre: partial.pre,
		}
		let ok
		if (operator === '^' || operator === '~') {
			if (partial.main[0] === null) { result = result && true; continue }
			let upper
			if (operator === '~') {
				upper = partial.main[1] === null
					? [partial.main[0] + 1, 0, 0]
					: [partial.main[0], partial.main[1] + 1, 0]
			} else if (partial.main[0] > 0) {
				upper = [partial.main[0] + 1, 0, 0]
			} else if (partial.main[1] === null) {
				upper = [1, 0, 0]
			} else if (partial.main[1] > 0) {
				upper = [0, partial.main[1] + 1, 0]
			} else if (partial.main[2] === null) {
				upper = [0, 1, 0]
			} else {
				upper = [0, 0, partial.main[2] + 1]
			}
			ok = compareSemver(target, lower) >= 0 && compareSemver(target, { main: upper, pre: partial.pre.length > 0 ? ['0'] : [] }) < 0
		} else if (operator === '>=') {
			ok = compareSemver(target, lower) >= 0
		} else if (operator === '>') {
			ok = compareSemver(target, lower) > 0
		} else if (operator === '<=') {
			ok = compareSemver(target, lower) <= 0
		} else if (operator === '<') {
			ok = compareSemver(target, lower) < 0
		} else if (partial.main.some(value => value === null)) {
			// 1.2.x：只比较写出来的段
			ok = true
			for (let i = 0; i < 3; i += 1) {
				if (partial.main[i] === null) break
				if (target.main[i] !== partial.main[i]) { ok = false; break }
			}
		} else {
			ok = compareSemver(target, lower) === 0
		}
		if (!ok) result = false
	}
	return result
}

/**
 * 复刻 dsh-app-boot 的 unmetRequirements：
 * 有 engines.dsh 就只看它；否则只看 @deepseek-ai/dsh 与 @deepseek-ai/dsh-* 的 peer。
 * 返回 { 包名: 范围 }，空对象表示满足；null 表示清单读不到或范围语法不认识。
 */
function unmetDshRequirements(manifest, runtimeVersion) {
	if (manifest === null || typeof manifest !== 'object') return null
	const engines = manifest.engines !== undefined && manifest.engines !== null ? manifest.engines : {}
	if (Object.prototype.hasOwnProperty.call(engines, 'dsh')) {
		if (typeof engines.dsh !== 'string') return null
		const ok = semverSatisfies(runtimeVersion, engines.dsh)
		return ok === null ? null : (ok ? {} : { 'engines.dsh': engines.dsh })
	}
	const peers = manifest.peerDependencies
	if (peers === undefined || peers === null) return {}
	const unmet = {}
	for (const name of Object.keys(peers)) {
		if (name !== '@deepseek-ai/dsh' && !name.startsWith('@deepseek-ai/dsh-')) continue
		const range = peers[name]
		if (typeof range !== 'string') return null
		const effective = ['workspace:^', 'workspace:~', 'workspace:*'].includes(range) ? runtimeVersion : range
		const ok = semverSatisfies(runtimeVersion, effective)
		if (ok === null) return null
		if (!ok) unmet[name] = range
	}
	return unmet
}

function checkBundleVersionSkew() {
	const findings = []
	const runtime = installedRuntime()
	// runtime.json 在桌面端更新后经常不刷新（本机实测），拿它当基准会全是误报；
	// 只有从 app.asar 读到的版本才可信。
	if (runtime === null || runtime.exact !== true) return findings
	const profilesRoot = join(dshHome(), 'profiles')
	for (const profileName of readDirNames(profilesRoot)) {
		if (profileName.includes('.stale')) continue
		const profileDir = join(profilesRoot, profileName)
		const pkg = readJson(join(profileDir, 'package.json'))
		if (pkg === null || pkg.dependencies === undefined || pkg.dependencies === null) continue
		for (const depName of Object.keys(pkg.dependencies)) {
			if (!depName.startsWith('@deepseek-ai/')) continue
			const declared = String(pkg.dependencies[depName] || '')
			if (!/^\d/.test(declared)) continue
			const installed = readJson(join(profileDir, 'node_modules', depName, 'package.json'))
			const version = installed !== null && typeof installed.version === 'string' ? installed.version : declared
			if (version === runtime.version) continue
			// 版本号不一样不等于会被拦：DSH 只按插件声明的范围判断兼容性。
			const unmet = installed === null ? null : unmetDshRequirements(installed, runtime.version)
			const pluginPath = join(profileDir, 'node_modules', depName)
			if (unmet === null) {
				findings.push(finding('bundle-version-skew', 'low',
					'插件版本落后：' + depName,
					'profile「' + profileName + '」中为 `' + version + '`，运行时是 `' + runtime.version + '`。'
						+ '无法读取该插件的清单，或其声明的版本范围无法解析，因此不能确定是否会被兼容性校验拦截，需要手动确认。',
					pluginPath, null))
				continue
			}
			const requirementNames = Object.keys(unmet)
			// 不兼容项由 checkPluginCompatibilityProtection 统一报告（含官方豁免状态与操作）。
			if (requirementNames.length > 0) continue
			if (requirementNames.length === 0) {
				const declaredRanges = installed !== null && installed.peerDependencies !== undefined && installed.peerDependencies !== null
					? Object.keys(installed.peerDependencies).filter(name => name !== '@deepseek-ai/dsh' && name.startsWith('@deepseek-ai/dsh-'))
					: []
				findings.push(finding('bundle-version-skew', 'low',
					'插件版本落后但仍兼容：' + depName,
					'profile「' + profileName + '」中为 `' + version + '`，运行时是 `' + runtime.version + '`。'
						+ (declaredRanges.length === 0
							? '该插件未声明参与校验的 DSH 依赖，兼容性校验不会拦截。'
							: '其声明的范围（' + declaredRanges.join('、') + '）仍满足当前运行时，兼容性校验不会拦截。')
						+ '当前状态属于版本落后，不是故障，可在下次更新插件时一并升级。',
					pluginPath, null))
				continue
			}
			const requirements = requirementNames.map(name => '`' + name + '` 要求 `' + unmet[name] + '`').join('、')
			findings.push(finding('bundle-version-skew', 'medium',
				'插件将被兼容性校验跳过：' + depName,
				'profile「' + profileName + '」中为 `' + version + '`，运行时是 `' + runtime.version + '`；'
					+ requirements + '，已不满足。'
					+ 'DSH 加载时会跳过整个 bundle 层（skippedBundles），该插件提供的功能均不会加载。'
					+ '处理方式：将插件升级到 `' + runtime.version + '`；或为 `' + depName + '@' + version + '` 授权精确版本豁免（插件管理器 → 版本豁免）。豁免仅绕过检查，跨版本仍可能崩溃，建议优先升级。',
				pluginPath, null))
		}
	}
	return findings
}

/** runtime.json 在桌面端更新后可能不刷新，依赖它的版本判断会全部错位。 */
function checkRuntimeMetadataStale() {
	const findings = []
	const runtimeFile = join(dshHome(), 'dsh-runtimes', 'dsh-primary-runtime', 'runtime.json')
	const meta = readJson(runtimeFile)
	if (meta === null || typeof meta.desktopVersion !== 'string') return findings
	// CLI / EXE 现在也能读到安装包版本，不再只有 Electron 宿主可判。
	const runtime = installedRuntime()
	if (runtime === null || runtime.exact !== true) return findings
	if (meta.desktopVersion !== runtime.version) {
		findings.push(finding('runtime-metadata-stale', 'low',
			'运行时元数据版本过期',
			'`runtime.json` 记录的版本为 `' + String(meta.desktopVersion) + '`，实际桌面端版本为 `' + runtime.version + '`。'
				+ '任何依据 runtime.json 判断版本的工具或插件都会误判。',
			runtimeFile, null))
	}
	return findings
}

/**
 * 权限过宽：danger-full-access 等于把整台机器交给模型，approval: never 连确认都省了。
 * 用户的文件一旦被删，DSH 不经过回收站，常规手段找不回来。
 * 会话的权限投影在 ~/.dsh/storages/session_projcache.json 的 tables.sessions.<id>.rows.permissions。
 */
function checkPermissionTooBroad() {
	const findings = []
	const cacheFile = join(dshHome(), 'storages', 'session_projcache.json')
	const cache = readJson(cacheFile)
	if (cache === null || typeof cache !== 'object') return findings
	const sessions = cache.tables !== undefined && cache.tables !== null && cache.tables.sessions !== undefined && cache.tables.sessions !== null
		? cache.tables.sessions
		: {}
	const broad = []
	for (const [sessionId, row] of Object.entries(sessions)) {
		const value = row !== null && row !== undefined && row.rows !== undefined && row.rows !== null
			&& row.rows.permissions !== undefined && row.rows.permissions !== null
			&& row.rows.permissions.val !== undefined && row.rows.permissions.val !== null
			? row.rows.permissions.val
			: null
		if (value === null) continue
		if (value.sandbox !== 'danger-full-access' && value.preset !== 'danger-full-access') continue
		broad.push({ sessionId, approval: String(value.approval || '') })
	}
	if (broad.length === 0) return findings
	const noApproval = broad.filter(item => item.approval === 'never').length
	const sample = broad.slice(0, 5).map(item => item.sessionId.replace(/^session-/, '').slice(0, 8)).join('、')
	findings.push(finding('permission-too-broad', noApproval > 0 ? 'high' : 'medium',
		'有 ' + broad.length + ' 个会话启用 danger-full-access' + (noApproval > 0 ? '（其中 ' + noApproval + ' 个关闭审批）' : ''),
		'这些会话的沙箱模式为 danger-full-access' + (noApproval > 0 ? '、审批策略 never' : '')
			+ '，模型可对整台机器执行任意操作，误删文件不进入回收站且无法撤销。'
			+ '涉及会话：' + sample + (broad.length > 5 ? ' 等' : '') + '；'
			+ '处理方式：在会话中使用 `/permission` 切换至 `workspace-write` 与 `ask`，新会话可在设置中修改默认权限，'
			+ '「一键修复」会将旧会话（跳过当前会话）改回 `workspace-write` 与 `ask`，修改前备份原文件。'
			+ '已删除文件的恢复路径见 docs/recovery.md。',
		cacheFile, 'permission-too-broad'))
	return findings
}

/** 端口已经没人听、进程却还挂着的残余实例——回收它们，终结无限重载。 */
function checkZombieProcesses() {
	const findings = []
	if (!isWindows) return findings
	for (const item of listDshWebProcesses()) {
		if (typeof item.port !== 'number' || typeof item.pid !== 'number') continue
		if (item.pid === process.pid) continue
		if (portInUse(item.port)) continue
		findings.push(finding('zombie-dsh-process', 'medium',
			'检测到僵尸 DSH 进程：PID ' + item.pid + '（端口 ' + item.port + ' 已失效）',
			'进程仍然存在，但其端口已无监听，常见于网页版实例被终止后的残留，或启动过程被沙箱中断。使用「修复」回收该进程，不会影响正在使用的实例。',
			'', 'reap-zombies'))
	}
	return findings
}

function fixReapZombies() {
	const killed = []
	for (const item of listDshWebProcesses()) {
		if (typeof item.port !== 'number' || typeof item.pid !== 'number') continue
		if (item.pid === process.pid) continue
		if (portInUse(item.port)) continue
		// 杀之前再核一次命令行：防 PID 在扫描与杀之间被系统复用，误杀无关进程。
		const verify = powershell('$p = Get-CimInstance Win32_Process -Filter "ProcessId=' + item.pid + '"; if ($null -ne $p) { [Console]::Out.Write([string]$p.CommandLine) }')
		const commandLine = verify.ok ? verify.out : ''
		if (commandLine.indexOf('--port ' + item.port) < 0 || commandLine.toLowerCase().indexOf('dsh') < 0) continue
		const result = powershell('Stop-Process -Id ' + item.pid + ' -Force -ErrorAction SilentlyContinue')
		if (result.ok) killed.push(item.pid)
	}
	if (killed.length === 0) return { ok: true, unchanged: true, message: '没有发现可回收的僵尸进程。' }
	return { ok: true, verified: true, message: '已回收 ' + killed.length + ' 个僵尸进程（PID：' + killed.join(', ') + '）。' }
}

/**
 * 后台自动巡检：每 30 秒看一眼桌面完整性标签。
 * 一旦被 DSH 重新降级（或收回拒绝项），立刻重置 + 刷新外壳，不打扰用户。
 */
function startAutoGuard(ctx) {
	if (!isWindows || !autoFixEnabled()) return
	let lastRun = 0
	let fixCount = 0
	let windowStart = 0
	const tick = () => {
		try {
			const now = Date.now()
			if (now - lastRun < 30000) return
			lastRun = now
			const desktop = desktopPath()
			if (!existsSync(desktop)) return
			const sddl = aclSddl(desktop)
			if (sddl.length === 0) return
			const low = LOW_LABEL_PATTERN.test(sddl)
			const deny = /\(D;[^)]*;;;WD\)/.test(sddl)
			if (!low && !deny) return

			// 防抖：一小时内最多自动拉回 5 次。超过说明 DSH 在反复改写，
			// 这时硬拉只会造成反复闪屏，应该让用户去改工作区，而不是和它打乒乓。
			if (now - windowStart > 3600000) { windowStart = now; fixCount = 0 }
			if (fixCount >= 5) {
				appendHistory({
					at: new Date().toISOString(),
					id: 'auto-desktop-label', ok: false, changed: false,
					message: '自动巡检：一小时内已自动修复 5 次，暂停。请把桌面从 DSH 工作区里移走（否则会一直反复）。',
					backup: null,
				})
				return
			}

			fixCount += 1
			const result = fixDesktopLabel()
			appendHistory({
				at: new Date().toISOString(),
				id: 'auto-desktop-label',
				ok: result.ok === true,
				changed: !(result.unchanged === true),
				message: '自动巡检：' + String(result.message || ''),
				backup: typeof result.backup === 'string' ? result.backup : null,
			})
			if (result.ok === true && result.unchanged !== true) invalidateLastScan()
			// 只有标签被降级（会白图标）才需要刷新外壳；单纯残留拒绝项不必刷。
			if (result.ok === true && low) refreshShellIcons()
		} catch (error) { /* 守护自己不许抛 */ }
	}
	// 官方插件每次安装/升级都可能把 schemastery 等宿主包副本带回来；后台顺手隔离，
	// 避免下一次启动直接崩在 reading 'prepare'。同样有频率上限，不和用户抢写。
	let dupWindowStart = 0
	let dupFixCount = 0
	const dupTick = () => {
		try {
			if (!autoFixEnabled()) return
			if (checkProfileHostDuplicates().length === 0) return
			const now = Date.now()
			if (now - dupWindowStart > 3600000) { dupWindowStart = now; dupFixCount = 0 }
			if (dupFixCount >= 3) return
			dupFixCount += 1
			const result = fixProfileHostDup()
			if (result.ok === true) invalidateLastScan()
			appendHistory({
				at: new Date().toISOString(),
				id: 'auto-profile-host-dup',
				ok: result.ok === true,
				changed: true,
				message: '自动巡检：' + String(result.message || ''),
				backup: null,
			})
		} catch (error) { /* 守护自己不许抛 */ }
	}
	try {
		ctx.effect(() => {
			const timer = setInterval(tick, 30000)
			return () => clearInterval(timer)
		}, 'dsh-doctor: auto guard')
		ctx.effect(() => {
			const timer = setInterval(dupTick, 30000)
			return () => clearInterval(timer)
		}, 'dsh-doctor: auto guard host duplicates')
	} catch (error) { /* 老版本 ctx 没有 effect 时静默降级 */ }
}

/* ── 自动更新 ───────────────────────────────────────────────────────── */

const REPO = 'jincheng3870682453-hash/dsh-doctor'
const RELEASES_URL = 'https://github.com/' + REPO + '/releases'

function readOwnVersion() {
	try {
		return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || '0.0.0'
	} catch (error) {
		return '0.0.0'
	}
}

function compareVersions(left, right) {
	const a = String(left).replace(/^v/, '').split('.').map(part => Number(part.replace(/\D.*$/, '')) || 0)
	const b = String(right).replace(/^v/, '').split('.').map(part => Number(part.replace(/\D.*$/, '')) || 0)
	for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
		const x = a[index] || 0
		const y = b[index] || 0
		if (x !== y) return x > y ? 1 : -1
	}
	return 0
}

async function checkUpdate() {
	const current = readOwnVersion()
	try {
		const response = await fetch('https://api.github.com/repos/' + REPO + '/releases/latest', {
			headers: { 'user-agent': 'dsh-doctor', accept: 'application/vnd.github+json' },
			signal: AbortSignal.timeout(10000),
		})
		if (!response.ok) {
			return { ok: false, current, message: '检查更新失败：GitHub 返回 HTTP ' + response.status }
		}
		const data = await response.json()
		const latest = String(data.tag_name || '').replace(/^v/, '')
		return {
			ok: true,
			current,
			latest,
			newer: compareVersions(latest, current) > 0,
			url: String(data.html_url || RELEASES_URL),
			publishedAt: data.published_at || null,
			name: data.name || null,
		}
	} catch (error) {
		return { ok: false, current, message: '检查更新失败（可能连不上 GitHub）：' + String(error && error.message ? error.message : error) }
	}
}

/** 只允许打开本仓库的 Release 页面，避免变成任意 URL 的跳板。 */
function openReleasePage(url) {
	const fallback = RELEASES_URL
	let target = fallback
	try {
		const parsed = new URL(String(url || fallback))
		if (parsed.protocol === 'https:' && parsed.hostname === 'github.com' && parsed.pathname.startsWith('/' + REPO + '/releases')) target = parsed.href
		else return { ok: false, message: '只允许打开本仓库的 Release 页面。' }
	} catch (error) {
		return { ok: false, message: '下载页地址不合法。' }
	}
	openBrowser(target)
	return { ok: true, message: '已在浏览器打开下载页：' + target }
}

/* ── 脱敏：报告对外提交前，把能定位到"某个人"的东西换成占位符 ─────────── */

function escapeRegExp(value) {
	return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 替换规则（保留目录结构，方便维护者定位）：
 *   C:\Users\张三\...        -> C:\Users\user\...
 *   /home/zhangsan/...       -> /home/user/...
 *   /Users/zhangsan/...      -> /Users/user/...   (macOS)
 *   <当前用户名>（散落在日志里） -> user
 *   <当前主机名>             -> <machine>
 *   name@example.com         -> user@example.com
 */
function sanitizeText(input) {
	let out = String(input === null || input === undefined ? '' : input)
	if (out.length === 0) return out
	const user = String(process.env.USERNAME || process.env.USER || '').trim()
	const machine = hostname()

	// 用户名可能带空格（C:\Users\John Doe），所以匹配到下一个分隔符为止，不排除空格。
	out = out.replace(/([A-Za-z]:\\Users\\)([^\\\r\n]+)/gi, '$1user')
	out = out.replace(/(\/home\/)([^/\r\n]+)/g, '$1user')
	out = out.replace(/(\/Users\/)([^/\r\n]+)/g, '$1user')

	if (user.length >= 3) {
		try {
			out = out.replace(new RegExp('(?<![A-Za-z0-9_])' + escapeRegExp(user) + '(?![A-Za-z0-9_])', 'gi'), 'user')
		} catch (error) { /* 老运行时没有 lookbehind，退化为全局替换 */ out = out.split(user).join('user') }
	}
	if (machine.length >= 3) out = out.split(machine).join('<machine>')
	out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, 'user@example.com')
	return out
}

/* ── 环境差异报告（对照标准 DSH 基线）────────────────────────────────── */

const DEFAULT_BASELINE = {
	requiredBundles: ['@deepseek-ai/dsh-base'],
	guiProfiles: ['desktop', 'web'],
	guiRequiredBundles: ['@deepseek-ai/dsh-web-app'],
	requiredFiles: ['package.json', 'cordis.patch.yml'],
	forbiddenDependencies: ['@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-skill', '@deepseek-ai/schemastery', '@deepseek-ai/dsh-util-values', 'schemastery'],
	forbiddenTopLevel: ['dsh-tools', 'dsh-skill', 'schemastery', 'dsh-util-values'],
	submitAs: 'https://github.com/jincheng3870682453-hash/dsh-doctor/issues/new',
}

function readBaselineFile() {
	const candidates = [
		new URL('../../baseline/expected.json', import.meta.url),
		new URL('../baseline.json', import.meta.url),
	]
	for (const candidate of candidates) {
		try {
			const parsed = JSON.parse(readFileSync(candidate, 'utf8'))
			if (parsed !== null && typeof parsed === 'object') return normalizeBaseline(parsed)
		} catch (error) { /* 试下一个 */ }
	}
	return null
}

/** baseline/expected.json 是给人和文档看的，字段分组不同；这里归一成代码用的形状。 */
function normalizeBaseline(parsed) {
	const profiles = parsed.profiles !== undefined && parsed.profiles !== null ? parsed.profiles : {}
	const report = parsed.report !== undefined && parsed.report !== null ? parsed.report : {}
	return {
		requiredBundles: Array.isArray(profiles.requiredBundles) ? profiles.requiredBundles : DEFAULT_BASELINE.requiredBundles,
		requiredFiles: Array.isArray(profiles.requiredFiles) ? profiles.requiredFiles : DEFAULT_BASELINE.requiredFiles,
		guiProfiles: Array.isArray(profiles.guiProfiles) ? profiles.guiProfiles : DEFAULT_BASELINE.guiProfiles,
		guiRequiredBundles: Array.isArray(profiles.guiRequiredBundles) ? profiles.guiRequiredBundles : DEFAULT_BASELINE.guiRequiredBundles,
		forbiddenDependencies: Array.isArray(profiles.forbiddenDependencies) ? profiles.forbiddenDependencies : DEFAULT_BASELINE.forbiddenDependencies,
		forbiddenTopLevel: Array.isArray(profiles.forbiddenNodeModulesTopLevel) ? profiles.forbiddenNodeModulesTopLevel : DEFAULT_BASELINE.forbiddenTopLevel,
		submitAs: typeof report.submitAs === 'string' && report.submitAs.length > 0 ? report.submitAs : DEFAULT_BASELINE.submitAs,
	}
}

function crashLogSummary() {
	const dir = crashLogDir()
	if (!existsSync(dir)) return { count: 0, newest: null, firstLine: '' }
	let files = []
	try { files = readdirSync(dir).filter(name => name.startsWith('crash-')) } catch (error) { return { count: 0, newest: null, firstLine: '' } }
	let newest = null
	let firstLine = ''
	for (const name of files) {
		try {
			const stat = statSync(join(dir, name))
			if (newest === null || stat.mtimeMs > newest.mtimeMs) newest = { name, mtimeMs: stat.mtimeMs }
		} catch (error) { /* ignore */ }
	}
	if (newest !== null) {
		try {
			const lines = readFileSync(join(dir, newest.name), 'utf8').split(/\r?\n/).filter(line => line.trim().length > 0)
			firstLine = lines.length > 0 ? lines[0].trim().slice(0, 300) : ''
		} catch (error) { firstLine = '' }
	}
	return { count: files.length, newest: newest !== null ? new Date(newest.mtimeMs).toISOString() : null, firstLine }
}

function collectEnvironmentSnapshot() {
	const profilesRoot = join(dshHome(), 'profiles')
	const profileList = []
	for (const name of readDirNames(profilesRoot)) {
		if (name.includes('.stale')) continue
		const dir = join(profilesRoot, name)
		const pkg = readJson(join(dir, 'package.json')) || {}
		const bundles = pkg.dsh && Array.isArray(pkg.dsh.profile && pkg.dsh.profile.bundles) ? pkg.dsh.profile.bundles : []
		const dependencies = pkg.dependencies ? Object.keys(pkg.dependencies) : []
		const topLevel = readDirNames(join(dir, 'node_modules'))
		profileList.push({ name, dir, bundles, dependencies, topLevel })
	}
	const registry = readWorkspaceRegistry()
	const workspaces = registry === null ? [] : registry.list.map(item => ({ id: item.id, path: item.path, title: item.title }))
	const desktopSddl = aclSddl(desktopPath())
	const dshOnPath = shell(isWindows ? 'where.exe dsh' : 'which -a dsh 2>/dev/null || command -v dsh 2>/dev/null')
	const pathEntries = dshOnPath.ok
		? dshOnPath.out.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
		: []
	return {
		at: new Date().toISOString(),
		platform: process.platform,
		node: process.version,
		electron: process.versions.electron || null,
		dshHome: dshHome(),
		desktop: desktopPath(),
		desktopLow: LOW_LABEL_PATTERN.test(desktopSddl),
		desktopDeny: /\(D;[^)]*;;;WD\)/.test(desktopSddl),
		profiles: profileList,
		workspaces,
		crash: crashLogSummary(),
		pathEntries,
		zombies: listDshWebProcesses().length,
		packs: existsSync(PACK_DIR()) ? readdirSync(PACK_DIR()).filter(name => name.toLowerCase().endsWith('.json')) : [],
	}
}

function computeEnvironmentDiff(snapshot, baseline) {
	const diffs = []
	const add = (severity, title, detail, path) => diffs.push({ severity, title, detail, path: path || '' })

	for (const workspace of snapshot.workspaces) {
		const risk = workspaceRisk(workspace.path)
		if (risk !== null) add('high', '工作区注册到了危险位置', '「' + risk + '」被注册为工作区：' + workspace.path + '，DSH 每次授权都会改写它的 ACL。', workspace.path)
	}

	if (snapshot.desktopLow) add('high', '桌面被降为低完整性', '桌面的完整性标签是 Low，Explorer 取不到图标（图标会变白）。', snapshot.desktop)
	if (snapshot.desktopDeny) add('medium', '桌面残留拒绝删除项', '桌面上存在 Everyone 拒绝删除的 ACE。', snapshot.desktop)

	for (const profile of snapshot.profiles) {
		const bundles = Array.isArray(profile.bundles) ? profile.bundles : []
		const dependencies = Array.isArray(profile.dependencies) ? profile.dependencies : []
		const topLevel = Array.isArray(profile.topLevel) ? profile.topLevel : []
		const missing = baseline.requiredBundles.filter(bundle => !bundles.includes(bundle))
		if (missing.length > 0) add('medium', 'profile 缺少标准 bundle', 'profile「' + profile.name + '」缺少：' + missing.join('、'), profile.name)
		if (baseline.guiProfiles.includes(profile.name)) {
			const missingGui = baseline.guiRequiredBundles.filter(bundle => !bundles.includes(bundle))
			if (missingGui.length > 0) add('medium', 'GUI profile 缺少 web-app bundle', 'profile「' + profile.name + '」缺少：' + missingGui.join('、'), profile.name)
		}
		const badDeps = dependencies.filter(dep => baseline.forbiddenDependencies.includes(dep))
		if (badDeps.length > 0) add('medium', 'profile 依赖里出现宿主包', 'profile「' + profile.name + '」的 dependencies 含：' + badDeps.join('、') + '（应交给运行时提供）', profile.name)
		const badTop = topLevel.filter(name => baseline.forbiddenTopLevel.includes(name))
		if (badTop.length > 0) add('high', 'profile 里出现宿主包副本', 'profile「' + profile.name + '」的 node_modules 顶层有：' + badTop.join('、'), profile.name)
		for (const file of baseline.requiredFiles) {
			const target = join(profile.dir, file)
			if (!existsSync(target)) add('medium', 'profile 缺少必需文件', 'profile「' + profile.name + '」缺少：' + file, target)
		}
	}

	for (const entry of snapshot.pathEntries) {
		if (!existsSync(entry)) add('low', 'PATH 里有失效的 dsh 入口', '指向不存在的文件：' + entry, entry)
	}

	if (snapshot.crash.count > 0) {
		add('low', '存在桌面端崩溃日志', '共 ' + snapshot.crash.count + ' 个，最近 ' + String(snapshot.crash.newest || '未知')
			+ (snapshot.crash.firstLine ? '，首行：' + snapshot.crash.firstLine : ''), '')
	}
	if (snapshot.zombies > 0) add('low', '存在僵尸 DSH 进程', '检测到 ' + snapshot.zombies + ' 个"端口已死但进程还在"的实例。', '')

	return diffs
}

function buildDiffReport() {
	const baseline = readBaselineFile() || DEFAULT_BASELINE
	const snapshot = collectEnvironmentSnapshot()
	const diffs = computeEnvironmentDiff(snapshot, baseline)
	const high = diffs.filter(item => item.severity === 'high').length
	const lines = []
	lines.push('# DSH 环境差异报告')
	lines.push('')
	lines.push('> 生成时间：' + new Date(snapshot.at).toLocaleString() + '　平台：' + snapshot.platform)
	lines.push('> 对照基线：' + (readBaselineFile() !== null ? 'baseline/expected.json' : '内置默认基线'))
	lines.push('> 差异：' + high + ' 个高危 / ' + diffs.length + ' 条共')
	lines.push('')
	lines.push('## 环境快照')
	lines.push('')
	lines.push('- DSH 目录：`' + snapshot.dshHome + '`')
	lines.push('- 桌面：`' + snapshot.desktop + '`')
	lines.push('- Node：' + snapshot.node + (snapshot.electron ? ' · Electron ' + snapshot.electron : ''))
	lines.push('- profile：' + snapshot.profiles.map(profile => profile.name + '(' + profile.bundles.length + ' bundles / ' + profile.topLevel.length + ' pkgs)').join('、'))
	lines.push('- 工作区：' + (snapshot.workspaces.length > 0 ? snapshot.workspaces.map(item => item.title + ' -> ' + item.path).join('；') : '无'))
	lines.push('- 桌面完整性：' + (snapshot.desktopLow ? 'Low（异常）' : 'OK') + (snapshot.desktopDeny ? ' · 有拒绝项' : ''))
	lines.push('- 崩溃日志：' + snapshot.crash.count + ' 个' + (snapshot.crash.newest ? '（最近 ' + snapshot.crash.newest + '）' : ''))
	lines.push('- dsh 命令：' + (snapshot.pathEntries.length > 0 ? snapshot.pathEntries.join('、') : 'PATH 里没有'))
	lines.push('- 僵尸进程：' + snapshot.zombies)
	lines.push('- 检查包：' + (snapshot.packs.length > 0 ? snapshot.packs.join('、') : '无'))
	lines.push('')
	lines.push('## 与标准基线的差异（' + diffs.length + ' 条）')
	lines.push('')
	if (diffs.length === 0) {
		lines.push('没有发现差异——这台机器的 DSH 结构与标准基线一致。')
	}
	for (const diff of diffs) {
		lines.push('### [' + diff.severity + '] ' + diff.title)
		lines.push('')
		if (diff.detail) lines.push(diff.detail)
		if (diff.path) lines.push('')
		if (diff.path) lines.push('`' + diff.path + '`')
		lines.push('')
	}
	lines.push('## 后端报错')
	lines.push('')
	if (snapshot.crash.count === 0) {
		lines.push('没有崩溃日志。')
	} else {
		lines.push('- 崩溃日志数：' + snapshot.crash.count + '，最近：' + String(snapshot.crash.newest || '未知'))
		if (snapshot.crash.firstLine) lines.push('- 最近一次首行：`' + snapshot.crash.firstLine + '`')
		lines.push('- 完整日志目录：`' + crashLogDir() + '`')
	}
	lines.push('')
	lines.push('## 提交方式')
	lines.push('')
	lines.push('1. 想求助：把本文件贴到 issue / 浏览器里的 AI；')
	lines.push('2. 想贡献：按 CONTRIBUTING.md 整理成 bug 图鉴条目或检查包；')
	lines.push('3. 提交地址：' + String(baseline.submitAs || DEFAULT_BASELINE.submitAs))
	lines.push('')
	lines.push('> 已脱敏：用户名 / 主机名 / 邮箱 / 用户主目录已替换为占位符（user、<machine>、user@example.com），其余路径保留原样以便定位。')
	return sanitizeText(lines.join('\n'))
}

function writeDiffReport() {
	try {
		const markdown = buildDiffReport()
		const directory = existsSync(desktopPath()) ? desktopPath() : join(dshHome(), 'dsh-doctor')
		mkdirp(directory)
		const file = join(directory, 'dsh-doctor-环境差异-' + stampForFile() + '.md')
		writeFileSync(file, markdown, 'utf8')
		return file
	} catch (error) {
		return null
	}
}

/* ── 给 AI 的求助报告 ───────────────────────────────────────────────── */

function buildAiReport(findingsParam) {
	const findings = Array.isArray(findingsParam) ? findingsParam : scan()
	const env = environment()
	const history = readHistory(10)
	const lines = []
	lines.push('# DSH 桌面端 · 问题求助报告')
	lines.push('')
	lines.push('> 由「DSH 私人医生」生成 · ' + new Date().toLocaleString() + ' · 平台 ' + env.platform)
	lines.push('')
	lines.push('## 给 AI 的约束（请先读，再回答）')
	lines.push('')
	lines.push('1. 下面是**本机真实体检结果**，请基于证据判断，不要凭印象或通用经验。')
	lines.push('2. 每条建议都要写清：**要执行的命令 / 预期输出 / 失败时怎么回滚**。')
	lines.push('3. 不要建议"删图标缓存 / 重建图标 / 重启电脑"这类偏方——图标变白的真因是桌面目录被打上低完整性标签（Low integrity）。')
	lines.push('4. 涉及**改权限、删文件、改注册表**之前，先说影响面，等我确认再动手。')
	lines.push('5. 不确定就写"不确定，需要先查 X"，不要编造。')
	lines.push('')
	lines.push('## 现状')
	lines.push('')
	lines.push('- 症状：（把你能看到的现象补在这里，比如"桌面图标全白 / 打开会话就报错"）')
	lines.push('- 最近做过：（装过什么插件、改过什么配置、是不是刚更新过）')
	lines.push('')
	lines.push('## 体检结果（' + findings.length + ' 条）')
	lines.push('')
	if (findings.length === 0) {
		lines.push('_医生没有发现已知问题——可能是新问题，或不在当前检查目录里。_')
	} else {
		for (const item of findings) {
			lines.push('### [' + item.severity + '] ' + item.title)
			lines.push('')
			if (item.path) lines.push('- 路径：`' + item.path + '`')
			if (item.detail) lines.push('- 说明：' + item.detail)
			lines.push('- 可一键修：' + (item.fixId ? '是（' + item.fixId + '）' : '否，需要人工判断'))
			lines.push('')
		}
	}
	lines.push('## 已经试过的修复')
	lines.push('')
	if (history.length === 0) {
		lines.push('_还没有执行过修复。_')
	} else {
		for (const entry of history) {
			lines.push('- ' + entry.at + '　' + entry.id + '　' + (entry.ok === true ? '成功' : '失败')
				+ (entry.backup ? '　备份：`' + entry.backup + '`' : ''))
			if (entry.message) lines.push('  - ' + entry.message)
		}
	}
	lines.push('')
	lines.push('## 环境')
	lines.push('')
	lines.push('- DSH 目录：`' + env.dshHome + '`')
	lines.push('- 桌面：`' + env.desktop + '`')
	lines.push('- profile：' + (Array.isArray(env.profiles) ? env.profiles.join('、') : ''))
	lines.push('- 检查包：' + (Array.isArray(env.packs) && env.packs.length > 0 ? env.packs.join('、') : '无'))
	lines.push('- Node：' + env.node + (env.electron ? ' · Electron ' + env.electron : ''))
	lines.push('')
	lines.push('## 我想问')
	lines.push('')
	lines.push('（在这里写你的问题，例如"下一步应该先修哪个？"）')
	lines.push('')
	lines.push('> 已脱敏：用户名 / 主机名 / 邮箱 / 用户主目录已替换为占位符（user、<machine>、user@example.com）。')
	return sanitizeText(lines.join('\n'))
}

function writeAiReport(findingsParam) {
	try {
		const markdown = buildAiReport(findingsParam)
		const directory = existsSync(desktopPath()) ? desktopPath() : join(dshHome(), 'dsh-doctor')
		mkdirp(directory)
		const file = join(directory, 'dsh-doctor-求助报告-' + stampForFile() + '.md')
		writeFileSync(file, markdown, 'utf8')
		return file
	} catch (error) {
		return null
	}
}

/* ── HTTP 路由 ──────────────────────────────────────────────────────── */

function send(res, status, payload) {
	res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' })
	res.end(JSON.stringify(payload))
}

async function readBody(req, limit = 16384) {
	let body = ''
	for await (const chunk of req) {
		body += chunk
		if (body.length > limit) {
			const error = new Error('请求体超过 ' + limit + ' 字节')
			error.code = 'BODY_TOO_LARGE'
			throw error
		}
	}
	return body
}

async function handle(req, res) {
	const url = new URL(req.url, 'http://127.0.0.1')
	const path = url.pathname
	try {
		if (path === PREFIX + '/cached' && req.method === 'GET') {
		// 只读上次落盘结果，不触发扫描：面板打开秒开。
		const cached = readLastScan()
		if (cached === null) {
			send(res, 200, { ok: true, scannedAt: null, findings: [] })
			return
		}
		const findings = cached.findings
		const summary = {
			high: findings.filter(item => item.severity === 'high').length,
			medium: findings.filter(item => item.severity === 'medium').length,
		}
		send(res, 200, { ok: true, scannedAt: cached.at, findings, summary, environment: environment() })
		return
	}
	if (path === PREFIX + '/status' && req.method === 'GET') {
			// 修复之后面板要看到新结果，不能被 8 秒缓存挡住。
			if (url.searchParams.get('force') === '1') scanCache = { at: 0, findings: null }
			const findings = await scanCached()
			const summary = {
				high: findings.filter(item => item.severity === 'high').length,
				medium: findings.filter(item => item.severity === 'medium').length,
				fixableHigh: findings.filter(item => item.severity === 'high' && item.fixId !== null).length,
				unfixableHigh: findings.filter(item => item.severity === 'high' && item.fixId === null).length,
			}
			send(res, 200, { ok: true, findings, summary, environment: environment() })
			return
		}
		if (path === PREFIX + '/update' && req.method === 'GET') {
			send(res, 200, await checkUpdate())
			return
		}
		if (path === PREFIX + '/update/open' && req.method === 'POST') {
			const raw = await readBody(req)
			let url = RELEASES_URL
			try {
				const parsed = JSON.parse(raw)
				if (parsed !== null && typeof parsed.url === 'string') url = parsed.url
			} catch (error) { /* 用默认地址 */ }
			send(res, 200, openReleasePage(url))
			return
		}
		if (path === PREFIX + '/diff' && req.method === 'GET') {
			send(res, 200, { ok: true, markdown: buildDiffReport() })
			return
		}
		if (path === PREFIX + '/diff/save' && req.method === 'POST') {
			const file = writeDiffReport()
			send(res, 200, file === null
				? { ok: false, message: '差异报告写入失败（桌面不可写？）' }
				: { ok: true, path: file, message: '环境差异报告已保存到：' + file })
			return
		}
		if (path === PREFIX + '/report' && req.method === 'GET') {
			send(res, 200, { ok: true, markdown: buildAiReport(await scanCached()) })
			return
		}
		if (path === PREFIX + '/report/save' && req.method === 'POST') {
			const file = writeAiReport(await scanCached())
			send(res, 200, file === null
				? { ok: false, message: '报告写入失败，可以直接用「复制」把内容发给 AI。' }
				: { ok: true, path: file, message: '报告已保存到：' + file })
			return
		}
		if (path === PREFIX + '/notify' && req.method === 'POST') {
			const raw = await readBody(req)
			let title = 'DSH 私人医生'
			let body = '这是一条测试通知。'
			try {
				const parsed = JSON.parse(raw)
				if (parsed !== null && typeof parsed.title === 'string') title = parsed.title
				if (parsed !== null && typeof parsed.body === 'string') body = parsed.body
			} catch (error) { /* 用默认文案 */ }
			const outcome = await notify(title, body)
			send(res, 200, { ok: outcome.via !== 'none', via: outcome.via, detail: outcome.detail })
			return
		}
		if (path === PREFIX + '/history' && req.method === 'GET') {
			send(res, 200, { ok: true, entries: readHistory(50) })
			return
		}
		if (path === PREFIX + '/snapshots' && req.method === 'GET') {
			send(res, 200, { ok: true, snapshots: listSnapshots(10) })
			return
		}
		if (path === PREFIX + '/snapshot' && req.method === 'POST') {
			const result = snapshotAllProfiles('manual')
			appendHistory({ at: new Date().toISOString(), id: 'snapshot', ok: result.ok === true, changed: result.ok === true, message: result.message, backup: result.path || null })
			send(res, 200, result)
			return
		}
		if (path === PREFIX + '/snapshot/restore' && req.method === 'POST') {
			const raw = await readBody(req)
			let id = ''
			try { const parsed = JSON.parse(raw); if (parsed !== null && typeof parsed.id === 'string') id = parsed.id } catch (error) { send(res, 400, { ok: false, message: '请求体不是合法 JSON' }); return }
			const result = restoreSnapshot(id)
			appendHistory({ at: new Date().toISOString(), id: 'snapshot-restore', ok: result.ok === true, changed: result.ok === true, message: result.message, backup: result.backup || null })
			send(res, 200, result)
			return
		}
		if (path === PREFIX + '/rescue' && req.method === 'POST') {
			let result = null
			try { result = await rescueWeb() } catch (error) {
				result = { ok: false, message: String(error && error.message ? error.message : error) }
			}
			appendHistory({ at: new Date().toISOString(), id: 'rescue-web', ok: result.ok === true, message: result.message, backup: null })
			if (hostNotifyEnabled()) {
				notify(result.ok === true ? '网页版已启动 · DSH 私人医生' : '逃生失败 · DSH 私人医生', String(result.message || '')).catch(() => {})
			}
			send(res, 200, result)
			return
		}
		if (path === PREFIX + '/rescue/safe' && req.method === 'POST') {
			let result = null
			try { result = await rescueWeb({ safe: true }) } catch (error) {
				result = { ok: false, message: String(error && error.message ? error.message : error) }
			}
			appendHistory({ at: new Date().toISOString(), id: 'rescue-safe', ok: result.ok === true, message: result.message, backup: null })
			if (hostNotifyEnabled()) notify(result.ok === true ? '安全模式已启动 · DSH 私人医生' : '安全模式启动失败 · DSH 私人医生', String(result.message || '')).catch(() => {})
			send(res, 200, result)
			return
		}
		if (path === PREFIX + '/fix' && req.method === 'POST') {
			const raw = await readBody(req)
			let id = ''
			let quiet = false
			let params = null
			try {
				const parsed = JSON.parse(raw)
				if (parsed !== null && typeof parsed.id === 'string') id = parsed.id
				if (parsed !== null && parsed.quiet === true) quiet = true
				if (parsed !== null && parsed.params !== undefined) params = parsed.params
			} catch (error) { send(res, 400, { ok: false, message: '请求体不是合法 JSON' }); return }
			const fix = Object.prototype.hasOwnProperty.call(FIXES, id) ? FIXES[id] : null
			if (typeof fix !== 'function') { send(res, 404, { ok: false, message: '未知的修复项：' + id }); return }
			let result = null
			try { result = await fix(params) } catch (error) {
				result = { ok: false, message: String(error && error.message ? error.message : error) }
			}
			appendHistory({
				at: new Date().toISOString(),
				id,
				ok: result !== null && result.ok === true,
				changed: !(result !== null && result.unchanged === true),
				message: result !== null && typeof result.message === 'string' ? result.message : '',
				backup: result !== null && typeof result.backup === 'string' ? result.backup : null,
			})
			if (quiet !== true && result !== null && typeof result.message === 'string' && result.unchanged !== true) {
				if (hostNotifyEnabled()) {
					notify(result.ok === true ? '修复完成 · DSH 私人医生' : '修复失败 · DSH 私人医生', result.message).catch(() => {})
				}
			}
			send(res, 200, result)
			return
		}
		send(res, 404, { ok: false, message: 'not found' })
	} catch (error) {
		if (error && error.code === 'BODY_TOO_LARGE') { send(res, 413, { ok: false, message: String(error.message) }); return }
		send(res, 500, { ok: false, message: String(error && error.message ? error.message : error) })
	}
}

export const inject = ['workspaceRegistry']

export { scan, readHistory, rescueWeb, buildAiReport, writeAiReport, checkUpdate, buildDiffReport, writeDiffReport, doctorSys, doctorSysPath, LOW_LABEL_PATTERN, sanitizeText, readAsarJson, compareSemver, semverSatisfies, unmetDshRequirements, fixIntegrityLabelOnPath, fixRestorePatchLayer, loadCheckPacks, validateCheckPack, matchPackRegex, readCompatibility, setPluginVersionExemption, snapshotAllProfiles, listSnapshots, restoreSnapshot, checkRuntimePathDrift, checkProfileEntryUnresolvable, checkProfileBundleMissing, checkProfileConfigWiped, checkLocalProviderOffline, checkReasoningEffortCompatibility, checkHostCpuSaturation, hostCpuFindings, checkKnownPluginDefects, hostPackageNames, fixDisableProfileEntry, fixRestoreProfileSnapshot, fixRemapReasoningEffort }

export function applyFixById(id) {
	const fix = Object.prototype.hasOwnProperty.call(FIXES, id) ? FIXES[id] : null
	if (typeof fix !== 'function') return { ok: false, message: '未知的修复项：' + id }
	try {
		return fix()
	} catch (error) {
		return { ok: false, message: String(error && error.message ? error.message : error) }
	}
}

export function apply(ctx) {
	hostContext = ctx
	try { ensureUpgradeSnapshot() } catch (error) { /* 快照失败不影响插件加载 */ }
	ctx.inject(['webServer'], (scoped) => {
		scoped.effect(() => scoped.webServer.register({
			kind: 'prefix',
			path: PREFIX,
			handler: handle,
		}), 'dsh-doctor: status and fix routes')
	})
	// 后台巡检：DSH 再偷偷降级桌面标签，30 秒内自动拉回来。
	startAutoGuard(ctx)
}
