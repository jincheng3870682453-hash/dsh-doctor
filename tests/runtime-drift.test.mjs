// DSH 0.3.0 运行时路径漂移检查（只在 Windows 有磁盘布局语义）。
import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

if (process.platform === 'win32') {
  const scratch = mkdtempSync(join(tmpdir(), 'dsh-doctor-drift-'))
  const home = join(scratch, 'home')
  const install = join(scratch, 'install')
  process.env.DSH_HOME = home
  process.env.DSH_DOCTOR_RUNTIME_VERSION = '0.3.0-rc.1'
  const actual = join(home, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'pnpm', 'bin', 'pnpm.mjs')
  const legacy = join(install, 'resources', 'runtime', 'primary-runtime', 'dependencies', 'pnpm', 'bin', 'pnpm.mjs')
  mkdirSync(join(home, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'pnpm', 'bin'), { recursive: true })
  mkdirSync(join(install, 'resources', 'runtime'), { recursive: true })
  writeFileSync(actual, '// pnpm\n')
  try {
    const engine = await import('../plugin/lib/index.js')
    const found = engine.checkRuntimePathDrift({ installDir: install, version: '0.3.0-rc.1' })
    assert.equal(found.length, 1, '旧路径缺失、新路径存在时应报告漂移')
    assert.equal(found[0].id, 'runtime-path-drift')
    assert.equal(found[0].fixId, null, '不得自动修改安装目录')
    mkdirSync(join(install, 'resources', 'runtime', 'primary-runtime', 'dependencies', 'pnpm', 'bin'), { recursive: true })
    writeFileSync(legacy, '// pnpm\n')
    assert.equal(engine.checkRuntimePathDrift({ installDir: install }).length, 0, '旧路径也存在时不应误报')
    console.log('runtime drift OK (migrated / both present)')
  } finally {
    delete process.env.DSH_HOME
    delete process.env.DSH_DOCTOR_RUNTIME_VERSION
    rmSync(scratch, { recursive: true, force: true })
  }
} else {
  console.log('runtime drift skipped (non-Windows)')
}
