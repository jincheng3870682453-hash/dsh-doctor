# 贡献者架构概览

> 本文面向**修改代码 / 新增检查 / 修复缺陷**的贡献者，用于在较短时间内了解项目的运行方式。
> 仅需了解使用方法，参见 [README](../README.md)；查询具体症状，参见 [fixable.md](fixable.md)。
> 更详细的设计取舍（ADR、版本策略）见 [design.md](design.md)。

## 1. 整体结构

针对同一故障，项目提供**三套运行时**：

| 运行时 | 入口 | 适用场景 | 依赖 |
|---|---|---|---|
| **插件（JS）** | `plugin/lib/index.js`（宿主）+ `plugin/lib/client.js`（面板） | DSH 可启动时的日常体检与修复 | DSH 宿主 |
| **EXE（内嵌 PowerShell）** | `src/dsh-doctor.ps1` + `src/lib/*.ps1`，由 C# 启动器打包进 `dsh-doctor.exe` | DSH 无法启动时的急救箱 | Windows 自带 PowerShell |
| **Rust 引擎** | `doctor-sys/src/*.rs` → `doctor-sys.exe` / `dsh-doctor-native.exe` | 底层原语（ACL / 标签 / 进程 / 端口）与原生 CLI | 零第三方依赖 |

三套运行时共用同一套**检查 id / 修复 id / 备份格式**，因此面板、EXE 与社区检查包使用一致的标识体系。

```mermaid
flowchart LR
  subgraph DSH[DSH 桌面端]
    UI[client.js 面板]
    HOST[index.js 宿主插件]
    W[scan-worker.mjs]
  end
  UI -- HTTP /dsh-doctor/* --> HOST
  HOST -- postMessage --> W
  W -- scan() --> HOST
  HOST -- 原语调用 --> SYS[doctor-sys.exe]
  HOST -- 兜底 --> PS2[PowerShell / DSH 服务]
  EXE[dsh-doctor.exe<br/>C# + 内嵌 PS] -- 同一套 PS 检查/修复 --> WIN[Windows API]
  NATIVE[dsh-doctor-native.exe<br/>Rust] -- 原生 scan/fix --> WIN
  HOST -- 文件/日志 --> HOME[(~/.dsh)]
  EXE -- 文件/日志 --> HOME
```

## 2. 代码地图

```
plugin/                 ← 主发布物（npm: dsh-doctor-plugin）
  lib/index.js          ← 宿主：检查、修复、HTTP 路由、自动守护（~2700 行，先看 scan()）
  lib/client.js         ← 浏览器面板：按需体检、卡片、一键修复
  lib/scan-worker.mjs   ← 把 scan() 丢到 worker，避免卡界面
  package.json          ← 必须声明 dsh.bundle.patch；name 决定客户端模块 id
  cordis.patch.yml      ← bundle 安装行（id/name 必须等于包名）

src/                    ← EXE 用的 PowerShell 实现
  dsh-doctor.ps1        ← 参数分发（scan/fix/report/diff/version）
  lib/checks.ps1        ← 检查表（JS 检查的 PS 对应物）
  lib/fixes.ps1         ← 修复表（备份 → 改 → 复检 → 复原）
  lib/common.ps1        ← ACL/JSON/进程等原语
  lib/report.ps1        ← 报告与差异
tools/
  build.ps1             ← 一键打包（PS 拼接 → C# 启动器 → EXE、unix tar、env pack、插件 zip）
  rescue-main.ps1       ← EXE 的交互菜单与「起网页版（逃生）」
  cli.mjs               ← 跨平台 CLI，直接复用 plugin/lib/index.js
doctor-sys/             ← Rust：零依赖原语引擎（JSON over stdio）+ 原生 CLI
  src/win.rs            ← Windows API（ACL、完整性标签、进程、端口、通知）
  src/doctor.rs         ← 原生 scan/fix（P1，内部使用）
  src/json.rs           ← 手写 JSON（不引 crate）
tests/                  ← bridge / sanitize / mcp / label-pattern / smoke
docs/                   ← 就是你正在看的这些；catalog/traps/protocol 是契约
.github/workflows/      ← ci.yml（多平台 smoke） + build.yml（打包 + Release）
```

## 3. 体检流程

```mermaid
sequenceDiagram
  participant U as 用户
  participant C as client.js
  participant H as index.js
  participant K as scan-worker
  U->>C: 点「体检」
  C->>H: GET /dsh-doctor/status?force=1
  H->>K: scan()
  K-->>H: findings[]
  H->>H: 去重、排序、落盘 last-scan.json
  H-->>C: { findings, summary, environment }
  C-->>U: 卡片 + 上次体检时间
```

要点：

- `scan()` 按**内置检查表**顺序执行；每个检查必须自行处理异常，失败时降级为一条 `check-failed`，不得导致整轮扫描失败。
- 结果在内存中缓存 8 秒；修复后通过 `?force=1` 强制重扫。
- 打开面板**不触发扫描**，仅读取 `~/.dsh/dsh-doctor/last-scan.json`；这是有意设计（早期版本打开面板即执行全量扫描，耗时长且容易被误认为面板无响应）。
- 社区检查包（`~/.dsh/dsh-doctor/checks/*.json`）在 `scan()` 末尾合并，只能声明**原语 + 内置修复 id**，没有 shell 通道。

## 4. 修复流程

```mermaid
flowchart TD
  F[fixId] --> R{内置 FIXES 里?}
  R -- 否 --> X[拒绝：未知修复项]
  R -- 是 --> B[备份到 ~/.dsh/dsh-doctor-backups/]
  B --> M[最小改动]
  M --> V[立刻复检]
  V -- 失败 --> RB[还原备份 + 如实报错]
  V -- 成功 --> H[写 history.jsonl]
```

约束（代码评审关注项）：

1. **先备份、可回滚**；失败必须还原，不得留下部分修改。终止进程、刷新外壳等动作不具备同等回滚语义，必须明确说明。
2. **优先使用 DSH 自身服务，不直接修改文件**；必须修改文件时仅执行最小动作。
3. 修复 id 必须同时出现在 `docs/catalog.md`；自动修复还需设置防抖上限。
4. 破坏性动作（删除会话、修改权限、重启服务）默认拒绝，必须向用户提供明确提示。

## 5. 三条特殊链路

### 5.1 逃生（启动网页版）

```
rescueWeb() → findRuntime()（dsh → npx @next）
           → 若 dsh.cmd 存在：解析 node_modules/@deepseek-ai/dsh/lib/bin.js，用 node 直接起
             （dsh.cmd shim 会吞掉 stdout，拿不到 token）
           → dsh web --port <random> --no-open
           → 从日志抓 http://127.0.0.1:<port>/?token=...
           → 打开带 token 的地址 + 写桌面交接报告
```

### 5.2 自动守护

`startAutoGuard(ctx)` 每 30 秒执行：
- 桌面完整性标签被降级 / 被写入拒绝 ACE → 恢复标签并刷新外壳；
- profile 出现宿主包副本（schemastery 等）→ 自动隔离（每小时上限 3 次）。

两项均带防抖：**避免与 DSH 反复互相覆盖**；超过上限后停止操作，并提示用户调整工作区。

### 5.3 会话权限批量修复

`permission-too-broad` 修复：向旧会话日志**末尾追加**合法事件
（`permission/preset` → `sandbox/mode` → `approval/policy`），回放时最后一条生效；
投影缓存同步更新；原文件先备份；跳过当前会话。

## 6. 数据与备份

| 路径 | 内容 |
|---|---|
| `~/.dsh/dsh-doctor/last-scan.json` | 上次体检结果（面板可快速加载） |
| `~/.dsh/dsh-doctor/history.jsonl` | 修复记录（超过 256 KB 轮转为 `.1`） |
| `~/.dsh/dsh-doctor-backups/` | ACL / patch / 宿主包副本 / 会话权限修复的备份 |
| `~/.dsh/dsh-doctor/checks/` | 社区检查包 |
| `~/.dsh/dsh-doctor/rescue-*.log` | 逃生实例的输出（含 token，需注意脱敏） |
| `~/.dsh/sessions/**/session*.jsonl.zstd` | 会话日志（追加事件修改权限时需谨慎） |

报告统一先经 `sanitizeText()` 处理：将用户名 / 主机名 / 邮箱 / 用户主目录替换为 `user`、`<machine>`、`user@example.com`。

## 7. 新增检查 / 修复（两种运行时均需实现）

> 这是本项目最常见的实现遗漏：**EXE 使用 PowerShell 检查表，插件使用 JS 检查表**，原生 Rust 实现的检查较少。请先阅读 [compatibility.md](compatibility.md)；只实现单侧会出现「面板可报告、EXE 不报告」的情况。

1. `plugin/lib/index.js`：编写 `checkXxx()` → 加入 `scan()` 的 `builtin` 数组 → 如需修复则新增 `FIXES` 条目并为 finding 填写 `fixId`；
2. `src/lib/checks.ps1`：编写对应的 `Test-DoctorXxx()` → 加入 `Invoke-DoctorScan` 列表；`src/lib/fixes.ps1` 新增 `Repair-DoctorXxx()` 并在 `Invoke-DoctorFix` 的 switch 中注册；
3. `docs/catalog.md` 与 `docs/compatibility.md` 各增一行（版本、运行时、是否可修复）；必要时在 `docs/traps.md` / `bugs/` 补充案例；
4. `tests/` 增加最小可复现用例；运行 `tools/build.ps1` 全量构建，并分别执行 `dsh-doctor.exe scan` 与 `node tools/cli.mjs scan`；
5. CI 会执行多平台 smoke 与 Rust selftest；打 tag 后由 `build.yml` 产出 3 个 Release 资产。

## 8. 本地调试

```powershell
node tools/cli.mjs scan                 # 与面板同逻辑的只读体检
node tools/cli.mjs fix profile-host-dup # 需要时手动修复
.\dist\release\dsh-doctor.exe scan      # EXE 侧（注意：任意未知参数会进交互菜单）
.\dist\release\dsh-doctor-native.exe scan --json
```

模拟家目录测试（不影响真实状态）：

```powershell
$env:DSH_HOME = "$env:TEMP\fake-dsh"; New-Item -ItemType Directory "$env:DSH_HOME\storages" | Out-Null
node tools/cli.mjs scan
```

## 9. 工程约定（评审检查项）

- `.ps1` 必须带 **UTF-8 BOM**（PowerShell 5.1 的硬性要求，CI 有守卫）；
- 文档与代码不使用 emoji；
- 改动必须可回滚，修复前先备份；
- 新增检查 / 修复需同时覆盖 JS 与 PS 两侧（或明确标注仅单侧实现）；
- 不修改 DSH 安装目录，不注册服务 / 驱动；
- 对外报告需经过脱敏；脱敏仅覆盖用户名、主机名、用户目录与邮箱，非用户目录路径与 token 仍需人工检查；
- 客户端模块 id / patch 行 name / 包名三者保持一致（`bundle-identity-drift` 检查即针对此问题）。

## 10. 阅读指引

| 目标 | 建议阅读 |
|---|---|
| 修复一个具体症状 | [fixable.md](fixable.md)、[traps.md](traps.md) |
| 新增一个检查 | 本文 §3 / §7 + [catalog.md](catalog.md) |
| 修改架构 / 版本策略 | [design.md](design.md) |
| 理解检查包协议 | [protocol.md](protocol.md) |
| 协助恢复数据 | [recovery.md](recovery.md) |
