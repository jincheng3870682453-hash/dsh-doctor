# 18 · 配置被批量清空：预设、provider、MCP 一起消失

- **状态**：已确认
- **类型**：DSH 引起
- **发现**：2026-12-19 · dsh-doctor v0.16.0 起可检出并修复

## 现象

排障过程中点过一次「强制关闭所有插件」，之后 profile 被打残：

| 项目 | 之前 | 之后 |
|---|---|---|
| `cordis.patch.yml` | 668 行 / 32035 字节 | 22 行 / 661 字节 |
| 本地模型 provider | 有 | 无 |
| 全能预设 `preset-omni` | 有 | 无 |
| MCP（sculta / obscura / lightpanda / artcraft） | 4 个 | 无 |
| `package.json` 里的 bundles | 21 | 3 |

对外表现是开会话报 `RemoteError: Unknown agent preset: omni`、请求 503。

## 原因

批量关闭插件这个动作会整体重写 patch 层与 `package.json`。它留下的是一份「看起来合法」的精简配置，
没有任何自检能发现少了什么——预设 id 还在会话记录里，注册表里却已经没有了。

## 检测方式

拿当前 profile 与最近一份 doctor 快照对比：

```text
bundles 塌陷 = 快照 bundles ≥ 8 且 当前 bundles ≤ max(2, 快照/2)
条目塌陷   = 快照条目数 ≥ 8 且 当前条目数 ≤ max(3, 快照/2)
```

正常编辑只会让数字小幅变化，塌到一半以下只能是覆盖。

## 修复方式

`fix restore-profile-snapshot`：先存一份当前状态的安全快照 → 从快照恢复 `cordis.patch.yml` 与
`package.json` → 逐字复检。插件实体不在时需要自己补一次 `pnpm install --no-frozen-lockfile`——
doctor 不代跑 pnpm。

## 验证方式

`tests/profile-audit.test.mjs`：造一份 bundles 多一倍的快照，断言 finding id、fixId 与快照 id；
断言恢复后文件与快照逐字一致、快照 id 不得越界。
