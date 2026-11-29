# dsh-doctor 设计文档

> 状态：草案 v0.2（2026-10-23）
> 定位：**DSH 的私人医生**：处理桌面可见的故障，以及版本升级导致的环境损坏。
> 核心约束：**本工具独立于 DSH 运行，因此可在 DSH 无法启动时提供恢复能力。**

---

## 1. 目标 / 非目标

### 目标

1. **诊断**：将桌面图标变白、桌面闪烁、DSH 无法启动等故障转化为可复核的证据链。
2. **修复**：每条修复可回滚、有备份、有验证（以真实启动探针验证，而非修改后即视为成功）。
3. **兜底**：DSH 瘫痪时，仍为用户保留可用路径（原生通知 + 急救箱 + 网页版逃生）。
4. **版本无关**：DSH 升级或内部实现变更不影响引擎可用性。
5. **开源**：目录以数据描述，贡献者仅新增条目，不修改引擎。

### 非目标

- 不修复显卡 / 驱动 / 系统级显示问题（MPO、HDR、刷新率）：仅诊断、提供线索，并明确说明不属于 DSH 的问题范围。
- 不修改 DSH 的 `app.asar` / 安装文件（升级时会被覆盖，且超出工具边界）。
- 不做"万能系统修复"（DISM / SFC 一类），不复制已有工具。
- 不做云服务；默认全本地运行、无遥测。

---

## 2. 决策记录（ADR）

| # | 决策 | 理由 |
| --- | --- | --- |
| D1 | 底层使用 **Rust**，不使用 C++ | 编译期所有权 / 借用检查；静态单文件；毫秒级启动；无运行时依赖 |
| D2 | 编排层使用 **TypeScript**，零第三方依赖 | 与 DSH 插件宿主同构；供应链风险为 0 |
| D3 | C++ 仅允许在 **虚拟机 / 云端**编写、编译与运行；本机最多执行冒烟测试 | 不在用户机器上承担 C++ 的未知风险 |
| D4 | **MCP 作为可选组件** | 安装后可让 AI 自行调用；未安装不影响主流程 |
| D5 | 通知：图标状态点常开，toast 去重，时间线被动，**瘫痪时使用 Windows 原生通知** | 见 §6 |
| D6 | 修复仅使用 Win32 与文件系统，**不涉及 app.asar 内部** | 升级兼容性与可回滚性 |
| D7 | 常驻守护为 **独立进程**，不是 DSH 插件的一部分 | 插件与 DSH 生命周期绑定，无法在 DSH 瘫痪时提供恢复能力 |
| D8 | 回滚方式为**快照还原**，而非版本降级 | 桌面端原地自动更新，旧构建通常不存在 |

---

## 3. 核心约束：版本无关性

> 设计原则：无论 DSH 版本如何变化，修复能力均须保持可用。

这是本项目最重要的设计约束。实现方式是**仅依赖稳定的观测面**，并将易变内容下沉为数据。

### 3.1 三层稳定面（按稳定性排序）

| 层 | 观测面 | 稳定性 | 用途 |
| --- | --- | --- | --- |
| S1 | **Win32 系统状态**：ACL / SDDL、完整性标签、注册表、进程、端口、文件时间 | 十年不变 | 判断"系统是否被修改" |
| S2 | **DSH 数据布局**：`~/.dsh/` 下的 profiles / sessions / storages / 日志文件 | 相对稳定（目录约定极少变更） | 判断"DSH 自身是否异常" |
| S3 | **文本签名**：日志与终端中的报错原文 | 每次升级可能变化 | 判断"属于哪一类故障" |

**规则**：S1 / S2 驱动检测；S3 仅用于"归因到具体条目"，不得作为唯一判据。

### 3.2 依赖降级链

```
官方 API（如 workspaceRegistry.list）
   ↓ 不可用/签名变了
数据文件（workspace.json 等，只读解析）
   ↓ 格式变了
日志文本签名（catalog 里的正则）
   ↓ 都对不上
报告"未知状态"，不猜、不动手
```

该降级链保证：某一层在 DSH 升级后失效时，工具降级到下一层继续工作，而非整体失效。

### 3.3 修复动作的版本无关性

修复操作仅限于以下系统动作（全部属于 S1 层）：

- 读 / 写安全描述符（`GetNamedSecurityInfoW` / `SetNamedSecurityInfoW`）
- 修改强制完整性标签（Low → Medium）
- 删除指定的拒绝 ACE
- 重命名 / 移动 profile 中的旧宿主包（文件系统）
- 快照与还原（文件复制 + JSON）
- 启停进程、探测端口、发送通知

**所有动作均不依赖 DSH 内部 API**，因此 DSH 版本升级不影响修复能力。

### 3.4 catalog 的版本谓词

```json
{
  "id": "profile-host-version-skew",
  "applies": { "runtime": ">=0.2.0-rc.1 <0.3.0", "os": ">=10.0" },
  "detect": { "predicate": "profile-host-version-mismatch" },
  "fix": { "primitive": "quarantine-dir", "args": { "target": "{profile}/node_modules/@deepseek-ai/*" } },
  "verify": { "probe": "launch-runtime", "expect": "stderr-clean" }
}
```

版本不匹配时，自动停用该条目并在面板标注「已过期」，**不使用过期条目执行修复**。

---

## 4. 架构分层

```
┌──────────────────────────────────────────────────────────────┐
│  脸（Faces）                                                  │
│  CLI(.cmd)  ·  MCP(stdio)  ·  DSH 插件(侧边栏面板)  ·  守护进程 │
└──────────────────────────────┬───────────────────────────────┘
                               │ 只调用 core 的公开函数
┌──────────────────────────────▼───────────────────────────────┐
│  core（TS，零依赖，可被 CLI/MCP/插件同时内联）                  │
│  检测器 · 修复器 · 快照 · 归因 · 探针 · catalog 解释器          │
└──────────────────────────────┬───────────────────────────────┘
                               │ JSON over stdio（每个请求一个进程）
┌──────────────────────────────▼───────────────────────────────┐
│  doctor-sys.exe（Rust，静态单文件，2~3 MB，无运行时依赖）       │
│  安全描述符 / 完整性标签 / 注册表 / 进程 Job / 端口              │
│  SHChangeNotify / Shell_NotifyIcon（原生通知） / ETW（可选）     │
└──────────────────────────────────────────────────────────────┘
```

### doctor-sys.exe 的必要性

- **瘫痪场景**：Node / Electron 均不可信，仅 2 MB 的静态 exe 可作为可信执行体。
- **无窗口**：Rust 直接调用 Win32，不依赖 PowerShell，因而无需考虑执行策略、控制台窗口与启动开销。
- **单一实现**：ACL 等高危动作只实现一次，由三端共用。

### 性能预算

| 动作 | 目标 |
| --- | --- |
| exe 冷启动 | < 100 ms |
| 全量体检（scan） | < 1 s |
| 单条快照（增量） | < 200 ms |
| 急救（启动网页版并打开浏览器） | < 3 s |

---

## 5. 常驻守护与瘫痪通知

### 5.1 独立进程的必要性

DSH 瘫痪时，插件、host、renderer 一同失效，**任何运行在 DSH 内部的逻辑都无法触发通知**。因此需要一个运行在 DSH 之外的进程：

```
doctor-watch.exe（托盘常驻，开机自启，可选）
   ├─ 心跳：每次 DSH 会话结束由插件写 ~/.dsh/doctor/beacon.json
   ├─ 探针：每 5 s 探测 DSH 的 HTTP 端口 + 主进程存活
   └─ 判定：连续 3 次失败 或 心跳超时 30 s  →  判"瘫痪"
```

### 5.2 判定与通知

```
瘫痪判定
  ├─ 进程消失 / HTTP 连续 3 次超时
  ├─ 心跳文件超过 30 s 未更新（插件在 host dispose 时写最后一次）
  └─ 主窗口无响应（可选：SendMessageTimeout WM_NULL 超时）

通知（从轻到重）
  1. 托盘图标变红 + 气泡（Shell_NotifyIconW + NIF_INFO）
     "很遗憾，DSH 桌面版已瘫痪。点这里打开急救箱。"
  2. 单击托盘 → 打开本地急救页（doctor-sys.exe 内嵌 HTTP，随机高位端口）
  3. 急救页三个按钮：体检 / 修复 / 回滚 / 起网页版
```

> Win10/11 上 `NIF_INFO` 气泡零依赖且可稳定显示（无需注册 AUMID、无需打包）。
> 后续可升级为 WinRT toast（更接近系统通知样式），但存在打包 / AUMID 门槛，排在 P4。

### 5.3 通知文案（原生弹窗）

```
标题：DSH 桌面版已瘫痪
正文：已为你保存现场。可以打开急救箱修复，或先切换到网页版继续工作。
按钮：打开急救箱 │ 起网页版 │ 稍后再说
```

### 5.4 守护进程的行为约束

- 不接管进程、不自动重启 DSH（未获用户请求时不执行操作）。
- 冷却：同一问题 10 分钟内仅通知一次。
- 托盘提供 `退出守护` 入口。

---

## 6. 通知矩阵

| 级 | 场景 | 载体 | 默认 |
| --- | --- | --- | --- |
| A | 状态变差但仍可用（桌面被写入 Low 标签、工作区注册到桌面） | 侧边栏图标状态点（黄 / 红）+ tooltip | **开** |
| B | 已发生且影响使用（图标全部变白、整个桌面闪烁、下一轮对话失败） | 自渲染 toast（`shell.overlay`），同 id 24h 去重，带 [修][知道了] | **开（去重）** |
| C | 查看原因 | 面板时间线 + 快照 diff；或对话中询问 agent | 被动 |
| D | DSH 瘫痪（界面完全不可用） | **Windows 原生气泡 / 托盘**（§5） | **开（安装守护后开启）** |
| E | 升级导致环境损坏（升级后验证失败） | 原生通知 + 面板红条 + 一键回滚 | **开** |

---

## 7. 版本兼容性与升级拦截器

### 7.1 六种不兼容形态

| # | 形态 | 典型表现 |
| --- | --- | --- |
| 1 | 运行时升级 + profile 中旧宿主包 | `is incompatible with dsh` → 无法启动 |
| 2 | 会话格式版本（v3→v4→…） | 旧会话无法打开、每轮对话失败 |
| 3 | credentials 版本 | host 启动失败 |
| 4 | `cordis.patch.yml` 方言 / 行 id | 插件行失效、patch 层被清空 |
| 5 | 插件 API 签名 | 插件激活失败、工具注册失败 |
| 6 | 存储结构（`workspace.json` / sessions） | 工作区丢失、会话列表错乱 |

### 7.2 升级拦截器（本项目的核心能力）

```
检测到 runtime 版本变化
  ├─ 升级前：拍 pre-upgrade 快照（版本号 + profile 清单 + patch yml + workspace.json + ACL）
  ├─ 升级后：用 runtime + profile 副本真起一遍，扫 stderr
  │     incompatible / disabling profile plugin row / startup failed
  ├─ 失败 → 原生通知 + 面板红条 + [回滚]（快照整组还原）
  └─ 成功 → 把新状态记为 known-good
```

### 7.3 兼容性预检（升级前预警）

- 扫描每个插件 `package.json` 中声明的 `@deepseek-ai/*` 版本；
- 与目标运行时版本比对；
- 输出示例：本次升级将导致启动失败：`dsh-ponytail@0.15.0` 依赖 `dsh-tools@0.2.0-rc.2`，与新运行时 0.2.1-rc.1 不兼容；建议先禁用或升级。

### 7.4 版本矩阵

catalog 每条带 `applies.runtime` 范围；DSH 版本变化后，过期条目自动停用。同时保留"每个运行时的 known-good 记录"，回滚时优先回退到最近的 known-good。

---

## 8. 修复目录（catalog）格式

```json
{
  "schemaVersion": 1,
  "entries": [
    {
      "id": "desktop-low-integrity-label",
      "title": "桌面被打上低完整性标签（图标变白）",
      "severity": "high",
      "applies": { "runtime": "*", "os": ">=10.0" },
      "detect": {
        "kind": "acl",
        "path": "{desktop}",
        "test": "sddl-match",
        "pattern": "S:\\(ML;;[^;]*;;;LW"
      },
      "why": "沙箱授写权限的副产物；工作区=桌面时每次供给都会重新盖上",
      "fix": {
        "primitive": "set-integrity-label",
        "args": { "path": "{desktop}", "label": "Medium", "recursive": true },
        "backup": "acl-save",
        "verify": { "kind": "acl", "test": "no-low-label" }
      },
      "rollback": "acl-restore",
      "refs": ["docs/traps.md#1"]
    }
  ]
}
```

> `primitive` 为受限动词表（见 §9）；**catalog 不能表达任意 shell 命令**，这是安全边界。

---

## 9. 原语表（doctor-sys.exe 暴露的动词）

> **v0.11.0 起 P0 已落地**：`doctor-sys/` 目录（Rust、零第三方依赖、静态单文件约 300 KB）。
> 协议：JSON over stdio，每个请求一个进程。原语明细与实测问题见 [doctor-sys/README.md](../doctor-sys/README.md)。

| 原语 | 作用 | 状态 |
| --- | --- | --- |
| `acl-read` / `acl-save` / `acl-restore` | 读 / 备份 / 还原安全描述符 | v1 已实现 |
| `set-integrity-label` | 修改强制完整性标签（Low / Medium / High，可递归） | v1 已实现 |
| `remove-deny-ace` | 删除指定 SID 的拒绝项 | v1 已实现 |
| `reg-read` / `reg-write` | 注册表（仅白名单键） | **v1 未实现**（现有引擎不需要，宁缺毋滥） |
| `proc-list` / `proc-kill-tree` | 进程枚举、终止进程树（快照期父子近似；拒绝终止 0/4/自身） | v1 已实现 |
| `port-probe` / `port-pid` | 端口连通探测、端口归属 pid | v1 已实现 |
| `notify` | 原生气泡 / 托盘通知（沙箱内被 UIPI 拒绝，正常桌面上下文可用） | v1 已实现 |
| `shell-refresh` | `SHChangeNotify` 刷新外壳（避免重启 explorer） | v1 已实现 |
| `quarantine-dir` | 重命名隔离目录 | v1 已实现 |
| `snapshot-write` / `snapshot-restore` | 快照读写（恢复前先备份现状） | v1 已实现 |

> **不提供 `exec` 与 `shell`**：catalog 数据不能转化为任意命令执行。

---

## 10. MCP 契约（可选组件）

```
doctor_scan()                        只读，返回 findings[]
doctor_diff(snapshotA, snapshotB)    只读
doctor_report(outDir?)               只读，打包报告
doctor_fix(entryId, dryRun=true)     默认只出计划
doctor_fix(entryId, confirm=token)   真动手（需显式 token）
doctor_rollback(snapshotId)
doctor_rescue_web()                  起网页版（隔离 profile + 隐藏窗口）
```

设计要点：

- 默认只读；写操作必须先通过 `dryRun` 获取计划，再携带 `confirm` 执行；
- 返回结构化 JSON（便于任意 agent 判断，而非解析自然语言）；
- **无 shell 通道**：这是允许 AI 自主调用与限制其操作范围之间的平衡点。

---

## 11. 急救（rescue）

```
触发：面板按钮 / 托盘菜单 / `dsh-doctor rescue` / MCP 工具
流程：
  1. 共享状态体检（workspace.json 里有没有桌面当工作区、~/.dsh 是否可写）
  2. 找可用运行时（桌面端自带 node → 固定版本 CLI → npx）
  3. 用隔离 profile 起 web（隐藏窗口），随机高位端口（47000–48999，占用则 +1）
  4. 只绑 127.0.0.1 + token，自动打开默认浏览器
  5. 在面板留一条"这次是从桌面端逃过来的"记录
```

> 隔离是**相对的**：网页版与桌面端共享 `~/.dsh`（sessions / storages / credentials），
> 因此切换运行实例可行，但不构成独立隔离环境；启动前必须先执行共享状态体检。

---

## 12. 外部 agent：最后一级

DSH 本身可调用 Claude Code / Codex 代理，因此外部 agent 仅作为 DSH 与代理均不可用时的最后手段。

```
L0 面板 / CLI        ← 首选
L1 网页版逃生         ← 桌面端瘫痪时的主路径
L2 DSH 自己的子代理   ← DSH 半死、agent 还能跑时
L3 外部 agent + 我们的 MCP 工具  ← "云端都被自己报废了"时
```

L3 的实现：

- 外部 agent 只能调用本工具的 MCP 工具（§10），没有 shell，也不能自由写盘；
- 同时提供 `rescue.md`（单页自然语言指令：现状、操作步骤、验证与回滚），可供任意 agent 读取；
- 由本工具的验证器验收其结果。

---

## 13. 安全与回滚纪律

1. **默认只读**：`scan` / `report` / `diff` 不写盘。
2. **每个修复三步**：备份 → 最小改动 → 立刻验证；验证失败即报错，不返回"成功"。
3. **输出回滚命令**并写入磁盘，而非仅在界面显示。
4. **危险动作白名单**：catalog 只能表达 §9 的原语。
5. **不涉及 app.asar、不修改安装目录、不注册驱动 / 服务**。
6. **首次运行要求用户确认「允许修复」开关**，未确认时仅执行只读检查。

---

## 14. 里程碑

| 阶段 | 内容 | 验收 | 状态 |
| --- | --- | --- | --- |
| P0 | doctor-sys.exe：ACL 读写 + 标签 + 通知 + 端口探测 | 单元测试 + 在 VM 中手工验证 | **v0.11.0 已落地**（`doctor-sys/`，零依赖 Rust，15 原语含 selftest，随 Release 分发） |
| P1 | core：检测器 + 修复器 + 快照（TS） | 现有 PowerShell 原型的检测逻辑迁移 | 进行中（插件 `plugin/lib/index.js` 承担；**v0.12.0 起 ACL / 外壳动作经 `DSH_DOCTOR_SYS` 优先走 doctor-sys，PS 兜底**） |
| P2 | 守护进程 + 原生通知（§5） | 终止 DSH 进程 → 10 s 内收到气泡 | `tools/watch.mjs` 原型；**v0.12.0 起气泡优先走 doctor-sys notify**；安装向导 / 自启未实现 |
| P3 | DSH 插件面板（sidebar.panellist + main） | 面板能扫描、能修复、能回滚 | **已落地**（`plugin/lib/client.js`） |
| P4 | MCP + rescue + 升级拦截器 | 外部 agent 能调通 4 个只读工具 | MCP / rescue 已落地；**v0.13.0 起 MCP 新增 `doctor_sys` 代理引擎原语表（读直通 / 写两段式 token）**；升级拦截器未实现 |

> v0.1 状态说明（已过时）：为 PowerShell 单文件原型，用于验证检测逻辑的可行性。

---

## 15. 未决问题

1. 快照存放于 `~/.dsh/doctor/` 还是插件目录？（当前倾向 `~/.dsh/doctor/`，可跨安装共存）
2. catalog 是否支持远程更新（签名 + 校验），还是仅随版本发布？
3. 守护进程默认开机自启，还是在安装时询问一次？
4. 托盘图标的"红点"与右下角系统托盘的冲突（Win11 会将新图标收入溢出区）。
5. 是否在 P2 即采用 WinRT toast（更原生），还是先使用 `NIF_INFO`（更稳定）。
