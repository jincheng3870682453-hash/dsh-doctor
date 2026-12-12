// DSH 0.3.0 兼容保护与精确版本豁免的行为测试。
import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const scratch = mkdtempSync(join(tmpdir(), 'dsh-doctor-compat-'))
const home = join(scratch, 'home')
const profile = join(home, 'profiles', 'desktop')
const plugin = join(profile, 'node_modules', '@deepseek-ai', 'dsh-subagent-codex')
process.env.DSH_HOME = home
process.env.DSH_DOCTOR_RUNTIME_VERSION = '0.3.0-rc.1'
mkdirSync(plugin, { recursive: true })
writeFileSync(join(profile, 'package.json'), JSON.stringify({
  name: 'dsh-profile-desktop',
  private: true,
  dependencies: { '@deepseek-ai/dsh-subagent-codex': '0.2.2-rc.5' },
}, null, 2))
writeFileSync(join(plugin, 'package.json'), JSON.stringify({
  name: '@deepseek-ai/dsh-subagent-codex',
  version: '0.2.2-rc.5',
  peerDependencies: { '@deepseek-ai/dsh-llm': '0.2.2-rc.5' },
}, null, 2))

try {
  const engine = await import('../plugin/lib/index.js')
  const protectedFinding = async () => (await engine.scan()).find(item => item.id === 'plugin-compat-protected')
  const first = await protectedFinding()
  assert.ok(first, '不兼容插件应被保护')
  assert.equal(first.fixId, 'allow-plugin-version', '保护项应提供允许运行动作')
  assert.equal(first.params.profile, 'desktop')
  assert.equal(first.params.packageName, '@deepseek-ai/dsh-subagent-codex')
  assert.equal(first.params.packageVersion, '0.2.2-rc.5')
  assert.equal(first.params.runtimeVersion, '0.3.0-rc.1')

  const denied = engine.setPluginVersionExemption({ ...first.params, acceptRisk: false }, true)
  assert.equal(denied.ok, false, '未确认风险时不得写入豁免')

  const allowed = engine.setPluginVersionExemption({ ...first.params, acceptRisk: true }, true)
  assert.equal(allowed.ok, true, '确认风险后应写入豁免')
  assert.ok(allowed.backup === null || typeof allowed.backup === 'string')
  const saved = JSON.parse(readFileSync(join(profile, 'compatibility.json'), 'utf8'))
  assert.deepEqual(saved['@deepseek-ai/dsh-subagent-codex@0.2.2-rc.5'], ['0.3.0-rc.1'])

  const exempt = (await engine.scan()).find(item => item.id === 'plugin-compat-exempt')
  assert.ok(exempt, '写入豁免后应显示已强制放行')
  assert.equal(exempt.fixId, 'revoke-plugin-version')

  const revoked = engine.setPluginVersionExemption(exempt.params, false)
  assert.equal(revoked.ok, true, '应能撤销豁免')
  const after = JSON.parse(readFileSync(join(profile, 'compatibility.json'), 'utf8'))
  assert.deepEqual(after, {}, '撤销后兼容文件应为空对象')
  assert.ok(await protectedFinding(), '撤销后应重新显示保护项')

  const traversal = engine.setPluginVersionExemption({ ...first.params, profile: '..\\desktop' }, true)
  assert.equal(traversal.ok, false, 'profile 路径穿越必须拒绝')
  console.log('compat protection OK (protected / exempt / revoke / invalid input)')
} finally {
  delete process.env.DSH_HOME
  delete process.env.DSH_DOCTOR_RUNTIME_VERSION
  rmSync(scratch, { recursive: true, force: true })
}
