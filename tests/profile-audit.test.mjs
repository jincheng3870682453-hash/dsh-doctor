// v0.16.0：profile 层静态审计（启动审计失败 / 配置被清空 / 本地 provider / 推理档位 / 已知缺陷插件）。
import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
	parsePatchEntries,
	isEntryActive,
	parseProviders,
	parseAgentDefault,
	loopbackEndpoint,
	disableEntry,
	remapEffort,
	setEntryField,
} from '../plugin/lib/profile-audit.mjs'

const PATCH = `# 注释行不算内容
- id: agent-default-model
  name: "@deepseek-ai/dsh-agent-default-model"
  config:
    provider: llamacpp-local
    model: qwen4-35b
    reasoningEffort: max
- id: ui-cua
  name: "@deepseek-ai/dsh-cua"
- id: cua-macos
  disabled: false
- id: llm-pi-ai
  name: "@deepseek-ai/dsh-llm-pi-ai"
  config:
    providers:
      llamacpp-local:
        displayName: "本地"
        api: openai-completions
        baseURL: http://127.0.0.1:45123/v1
        models:
          - id: qwen4-35b
            name: Qwen4 35B
            reasoningEfforts:
              low: low
              high: high
              xhigh: xhigh
              max: max
      nvidia:
        api: openai-completions
        baseURL: https://integrate.api.nvidia.com/v1
        models:
          - id: kimi
            reasoningEfforts:
              max: max
- insert:
  - id: mcp-server-demo
`

// ── 1) 解析：条目 / provider / 默认模型 ──────────────────────────────
const entries = parsePatchEntries(PATCH)
assert.deepEqual(entries.map(entry => entry.id), ['agent-default-model', 'ui-cua', 'cua-macos', 'llm-pi-ai'], 'insert 块里的嵌套 id 不算顶层条目')
assert.equal(entries[1].name, '@deepseek-ai/dsh-cua')
assert.equal(entries[2].disabled, false)
assert.equal(isEntryActive(entries[0]), true)
assert.equal(isEntryActive(entries[2]), true)

const providers = parseProviders(PATCH)
assert.equal(providers.length, 2, '应解析出两个 provider')
const local = providers.find(item => item.provider === 'llamacpp-local')
assert.equal(local.baseURL, 'http://127.0.0.1:45123/v1')
assert.equal(local.api, 'openai-completions')
assert.deepEqual(local.models[0].efforts, { low: 'low', high: 'high', xhigh: 'xhigh', max: 'max' })
const cloud = providers.find(item => item.provider === 'nvidia')
assert.equal(cloud.baseURL, 'https://integrate.api.nvidia.com/v1')

const defaults = parseAgentDefault(PATCH)
assert.equal(defaults.provider, 'llamacpp-local')
assert.equal(defaults.model, 'qwen4-35b')
assert.equal(defaults.reasoningEffort, 'max')

// ── 2) 回环端点识别 ─────────────────────────────────────────────────
assert.deepEqual(loopbackEndpoint('http://127.0.0.1:45123/v1'), { host: '127.0.0.1', port: 45123 })
assert.deepEqual(loopbackEndpoint('http://localhost:1234/v1'), { host: 'localhost', port: 1234 })
assert.equal(loopbackEndpoint('https://integrate.api.nvidia.com/v1'), null, '云端地址不算本机端点')
assert.equal(loopbackEndpoint('http://192.168.3.13:8080/v1'), null, '局域网地址不算本机端点')
assert.equal(loopbackEndpoint(''), null)

// ── 3) 改写只动目标那一处 ───────────────────────────────────────────
const disabledExisting = disableEntry(PATCH, 'cua-macos')
assert.equal(disabledExisting.ok, true)
assert.ok(disabledExisting.text.includes('- id: cua-macos\n  disabled: true'), '已有的 disabled 字段应被改值')
const disabledInsert = disableEntry(PATCH, 'ui-cua')
assert.ok(disabledInsert.text.includes('- id: ui-cua\n  disabled: true\n  name: "@deepseek-ai/dsh-cua"'), '没有 disabled 字段时应紧跟 id 插一行')
assert.equal(disabledInsert.text.split('\n').length, PATCH.split('\n').length + 1, '只应多出一行')
assert.equal(disabledInsert.text.replace('  disabled: true\n', ''), PATCH, '其余字节应逐字保留')
assert.equal(disableEntry(PATCH, 'nope').ok, false, '条目不存在时要如实报错')

const remapped = remapEffort(PATCH, 'llamacpp-local', 'qwen4-35b', 'max', 'xhigh')
assert.equal(remapped.ok, true)
assert.ok(remapped.text.includes('              xhigh: xhigh\n              max: xhigh'), '目标模型应被改写')
assert.ok(remapped.text.includes('              max: max'), '云端 provider 不该被动到')
assert.equal(remapEffort(PATCH, 'llamacpp-local', 'nope', 'max', 'xhigh').ok, false)

const fieldSet = setEntryField(PATCH, 'agent-default-model', 'reasoningEffort', 'xhigh')
assert.ok(fieldSet.text.includes('    reasoningEffort: xhigh'))
assert.ok(PATCH.includes('    reasoningEffort: max'), '原内容不能被就地改掉')

// ── 4) 真实夹具：检查项在有故障时必须报警 ───────────────────────────
const scratch = mkdtempSync(join(tmpdir(), 'dsh-doctor-profile-'))
const home = join(scratch, 'home')
const profile = join(home, 'profiles', 'desktop')
const pluginDir = join(profile, 'node_modules', 'dsh-our-free-model')
process.env.DSH_HOME = home
mkdirSync(pluginDir, { recursive: true })
writeFileSync(join(profile, 'cordis.patch.yml'), PATCH)
const manifest = JSON.stringify({
	name: 'dsh-profile-desktop',
	private: true,
	dependencies: { 'dsh-our-free-model': '0.0.1' },
	dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-gone-bundle'] } },
}, null, 2)
writeFileSync(join(profile, 'package.json'), manifest)

const snapshotId = '20261219-131520-test'
const snapshotRoot = join(home, 'dsh-doctor', 'snapshots', snapshotId)
mkdirSync(join(snapshotRoot, 'profiles', 'desktop'), { recursive: true })
writeFileSync(join(snapshotRoot, 'snapshot.json'), JSON.stringify({
	id: snapshotId,
	createdAt: '2026-12-19T13:15:20.000Z',
	reason: 'test',
	profiles: [{ name: 'desktop', files: { 'cordis.patch.yml': 1, 'package.json': 1 } }],
}, null, 2))
const snapshotManifest = JSON.stringify({
	name: 'dsh-profile-desktop',
	private: true,
	dsh: { profile: { bundles: ['@deepseek-ai/pkg-0', '@deepseek-ai/pkg-1', '@deepseek-ai/pkg-2', '@deepseek-ai/pkg-3', '@deepseek-ai/pkg-4', '@deepseek-ai/pkg-5', '@deepseek-ai/pkg-6', '@deepseek-ai/pkg-7', '@deepseek-ai/pkg-8', '@deepseek-ai/pkg-9'] } },
}, null, 2)
writeFileSync(join(snapshotRoot, 'profiles', 'desktop', 'package.json'), snapshotManifest)
writeFileSync(join(snapshotRoot, 'profiles', 'desktop', 'cordis.patch.yml'), PATCH + PATCH)

try {
	const engine = await import('../plugin/lib/index.js')

	// 条目可解析性：包在宿主集合里就不该报，缺了就必须报
	const resolvable = new Set(['@deepseek-ai/dsh-agent-default-model', '@deepseek-ai/dsh-cua', '@deepseek-ai/dsh-llm-pi-ai'])
	assert.equal(engine.checkProfileEntryUnresolvable({ hostNames: resolvable }).length, 0, '都能解析时不应报警')
	const broken = new Set(['@deepseek-ai/dsh-agent-default-model', '@deepseek-ai/dsh-llm-pi-ai'])
	const entryHits = engine.checkProfileEntryUnresolvable({ hostNames: broken })
	assert.equal(entryHits.length, 1, '缺包时必须报警')
	assert.equal(entryHits[0].id, 'profile-entry-unresolvable')
	assert.equal(entryHits[0].severity, 'high')
	assert.equal(entryHits[0].fixId, 'disable-profile-entry')
	assert.equal(entryHits[0].params.entryId, 'ui-cua')
	assert.equal(entryHits[0].params.profile, 'desktop')

	// bundle 解析不了
	const bundleHits = engine.checkProfileBundleMissing({ hostNames: new Set(['@deepseek-ai/dsh-base']) })
	assert.equal(bundleHits.length, 1, '登记了但装不出来的 bundle 必须报警')
	assert.equal(bundleHits[0].id, 'profile-bundle-missing')
	assert.equal(bundleHits[0].fixId, null, '这一条不自动改，只报告')

	// 配置被批量清空
	const wiped = engine.checkProfileConfigWiped()
	assert.equal(wiped.length, 1, '相对快照大幅缩水必须报警')
	assert.equal(wiped[0].id, 'profile-config-wiped')
	assert.equal(wiped[0].fixId, 'restore-profile-snapshot')
	assert.equal(wiped[0].params.snapshotId, snapshotId)

	// 本地 provider 掉线
	const offline = engine.checkLocalProviderOffline({ portInUse: () => false })
	assert.equal(offline.length, 1, '回环端点没监听必须报警')
	assert.equal(offline[0].id, 'local-provider-offline')
	assert.equal(offline[0].severity, 'medium')
	assert.equal(engine.checkLocalProviderOffline({ portInUse: () => true }).length, 0, '端点在监听时不应报警')

	// 推理档位不被本地 chat template 支持
	const effort = engine.checkReasoningEffortCompatibility()
	assert.equal(effort.length, 1, '本地 provider 把 max 映射到 max 必须报警')
	assert.equal(effort[0].id, 'reasoning-effort-unsupported')
	assert.equal(effort[0].fixId, 'remap-reasoning-effort')
	assert.equal(effort[0].params.provider, 'llamacpp-local')
	assert.equal(effort[0].params.model, 'qwen4-35b')
	assert.equal(effort[0].params.alsoDefault, true, '默认模型也用 max 时应一并处理')

	// 已知缺陷插件指纹
	writeFileSync(join(pluginDir, 'index.js'), 'let nativeModels\nlet nativeModelTraeMaxContext\n')
	const defects = engine.checkKnownPluginDefects()
	assert.equal(defects.length, 1, '未初始化的缓存变量必须被认出来')
	assert.equal(defects[0].id, 'known-plugin-loop')
	assert.equal(defects[0].fixId, null, '第三方代码不自动改，只报告')
	writeFileSync(join(pluginDir, 'index.js'), 'let nativeModelTraeMaxContext = readNativeTraeMaxContext()\n')
	assert.equal(engine.checkKnownPluginDefects().length, 0, '打了补丁就不该再报')

	// 宿主 CPU 判据
	assert.equal(engine.hostCpuFindings([{ id: 1, name: 'DeepSeek Harness', path: 'x', delta: 0.1 }]).length, 0, '空闲宿主不该报')
	const busy = engine.hostCpuFindings([{ id: 1, name: 'DeepSeek Harness', path: 'x', delta: 1.5 }])
	assert.equal(busy.length, 1, '占满一个核必须报')
	assert.equal(busy[0].id, 'host-cpu-saturated')

	// ── 5) 修复：先备份、再改一处、立刻复检 ──────────────────────────
	const before = readFileSync(join(profile, 'cordis.patch.yml'), 'utf8')
	const disabled = engine.fixDisableProfileEntry({ profile: 'desktop', entryId: 'cua-macos' })
	assert.equal(disabled.ok, true, disabled.message)
	assert.equal(disabled.verified, true)
	const afterDisable = readFileSync(join(profile, 'cordis.patch.yml'), 'utf8')
	assert.ok(afterDisable.includes('- id: cua-macos\n  disabled: true'))
	assert.equal(afterDisable.replace('- id: cua-macos\n  disabled: true', '- id: cua-macos\n  disabled: false'), before, '除目标行外必须逐字不变')
	const backups = readdirSync(profile).filter(name => /^cordis\.patch\.yml\.bak-\d+$/.test(name))
	assert.equal(backups.length, 1, '同目录必须留一份可回滚的备份')
	assert.equal(engine.fixDisableProfileEntry({ profile: 'desktop', entryId: 'cua-macos' }).unchanged, true, '重复修复应是无操作')
	assert.equal(engine.fixDisableProfileEntry({ profile: 'desktop', entryId: 'nope' }).ok, false)
	assert.equal(engine.fixDisableProfileEntry({ profile: '../escape', entryId: 'cua-macos' }).ok, false, 'profile 路径穿越必须拒绝')

	const effortFixed = engine.fixRemapReasoningEffort({ profile: 'desktop', provider: 'llamacpp-local', model: 'qwen4-35b', effort: 'max', to: 'xhigh', alsoDefault: true })
	assert.equal(effortFixed.ok, true, effortFixed.message)
	const afterEffort = readFileSync(join(profile, 'cordis.patch.yml'), 'utf8')
	assert.ok(afterEffort.includes('              max: xhigh'), '本地 provider 的档位应被改写')
	assert.ok(afterEffort.includes('    reasoningEffort: xhigh'), '默认模型的档位应被改写')
	assert.ok(afterEffort.includes('              max: max'), '云端 provider 不该被动')
	assert.equal(engine.checkReasoningEffortCompatibility().length, 0, '修好之后不该再报')
	assert.equal(engine.fixRemapReasoningEffort({ profile: 'desktop', provider: 'llamacpp-local', model: 'nope', effort: 'max', to: 'xhigh' }).ok, false)

	const restored = engine.fixRestoreProfileSnapshot({ profile: 'desktop', snapshotId })
	assert.equal(restored.ok, true, restored.message)
	assert.equal(readFileSync(join(profile, 'package.json'), 'utf8'), snapshotManifest, '恢复后必须与快照逐字一致')
	assert.equal(readFileSync(join(profile, 'cordis.patch.yml'), 'utf8'), PATCH + PATCH)
	assert.equal(engine.fixRestoreProfileSnapshot({ profile: 'desktop', snapshotId: '../escape' }).ok, false, '快照 id 不得越界')

	const all = await engine.scan()
	assert.ok(Array.isArray(all), '整体扫描不得抛异常')
	console.log('profile audit OK (parse / resolvability / wiped / offline / effort / known defect / backup+verify+rollback)')
} finally {
	delete process.env.DSH_HOME
	rmSync(scratch, { recursive: true, force: true })
}
