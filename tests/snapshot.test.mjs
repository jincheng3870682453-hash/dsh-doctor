// 升级快照与恢复的行为测试。
import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const scratch = mkdtempSync(join(tmpdir(), 'dsh-doctor-snapshot-'))
const home = join(scratch, 'home')
const profile = join(home, 'profiles', 'desktop')
process.env.DSH_HOME = home
process.env.DSH_DOCTOR_RUNTIME_VERSION = '0.3.0-rc.1'
mkdirSync(profile, { recursive: true })
const packageBefore = JSON.stringify({ name: 'dsh-profile-desktop', dependencies: { demo: '1.0.0' } }, null, 2)
const patchBefore = 'plugins:\n  demo: {}\n'
writeFileSync(join(profile, 'package.json'), packageBefore)
writeFileSync(join(profile, 'cordis.patch.yml'), patchBefore)
writeFileSync(join(profile, 'compatibility.json'), '{}\n')

try {
  const engine = await import('../plugin/lib/index.js')
  const created = engine.snapshotAllProfiles('test')
  assert.equal(created.ok, true, created.message)
  assert.ok(existsSync(join(created.path, 'snapshot.json')), '快照必须带清单')
  const listed = engine.listSnapshots(10)
  assert.ok(listed.some(item => item.id === created.id), '快照应出现在列表')

  writeFileSync(join(profile, 'package.json'), JSON.stringify({ name: 'broken' }))
  writeFileSync(join(profile, 'cordis.patch.yml'), 'broken: true\n')
  const restored = engine.restoreSnapshot(created.id)
  assert.equal(restored.ok, true, restored.message)
  assert.equal(readFileSync(join(profile, 'package.json'), 'utf8'), packageBefore)
  assert.equal(readFileSync(join(profile, 'cordis.patch.yml'), 'utf8'), patchBefore)
  assert.ok(restored.backup && existsSync(restored.backup), '恢复前必须先生成安全快照')

  assert.equal(engine.restoreSnapshot('../escape').ok, false, '快照 id 不得越界')
  console.log('snapshot OK (create / list / restore / pre-restore safety / traversal)')
} finally {
  delete process.env.DSH_HOME
  delete process.env.DSH_DOCTOR_RUNTIME_VERSION
  rmSync(scratch, { recursive: true, force: true })
}
