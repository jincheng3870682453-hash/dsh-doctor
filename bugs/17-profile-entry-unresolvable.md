# 17 · 启动审计失败：条目指向的包在本机不存在

- **状态**：已确认
- **类型**：DSH / 插件依赖
- **发现**：2026-12-19 · dsh-doctor v0.16.0 起可检出并修复

## 现象

桌面版双击后直接退出，进程不驻留。崩溃日志里有这么一段：

```text
Error: dsh desktop host exited with 1: dsh: warning: 1 entry did not activate
cua-macos (@deepseek-ai/dsh-cua-macos): failed to import:
  ModuleNotFoundError: Cannot find package '@deepseek-ai/dsh-cua-macos'
    at cordis-plugin-loader/lib/index.js:599:19
    at async auditStartupEntries (dsh-app-boot/lib/index.js:5828:19)
```

## 原因

`cordis.patch.yml` 里留了一条 `- id: cua-macos`（macOS 专属能力）。Windows 上根本没有这个包，
启动审计判定「1 entry did not activate」，宿主随即 `exit 1`，桌面版跟着崩溃。

关键在于 **patch 层里的 `name` 是 bundle 标识，不一定是磁盘上的物理包名**：
`@deepseek-ai/dsh-cua` 也不在宿主 `app.asar` 的 `dsh/node_modules` 里，却能正常加载。
所以判据不能是「这个包名在不在 node_modules」，必须是「宿主这一版到底带没带这个包」。

## 检测方式

读宿主 `resources/app.asar` 的头部索引，列出 `node_modules` 下真实存在的包名，
再逐条核对 patch 层里启用条目的 `name`。宿主包集合读不出来时直接不报（宁可不报，不能误报）。

```text
判定 = 条目已启用 && 条目有 name && name 不在宿主包集合 && name 不在 profile/node_modules
```

## 修复方式

`fix disable-profile-entry`：备份原文件 → 只把该条目标记为 `disabled: true` → 逐字复检。
失败按原字节回滚。禁用比删除安全：条目还在，出问题能立刻改回来。

## 验证方式

`tests/profile-audit.test.mjs`：注入一条指向不存在包的条目，断言 finding id、严重度、fixId 与参数；
断言修复后其余字节逐字不变、备份文件存在、重复修复是无操作、profile 路径穿越被拒绝。
另用真实 101 KB patch 层做过端到端复核：只报出注入的那一条，其余 13 条不误报。
