# DSH Doctor · 交接文档

> 面向接手的 Agent / 维护者：本文档提供继续维护所需的背景信息，无需查阅历史对话记录。
> 最后更新：2026-12-20 · 当前版本 **v0.16.0** · 仓库：`github.com/jincheng3870682453-hash/dsh-doctor`

---

## 0. 这是什么

DSH 桌面端在 Windows 上可能引发若干系统状态级问题（典型问题是将桌面目录标记为低完整性标签，导致图标显示为空白）。本项目为 **DSH 私人医生**：

- 定位：**DSH 桌面端的底层运行时修复工具**：直接修复底层状态，而非仅处理表面症状；
- 原则：默认只读 → 修复前备份 → 最小修改 → 修改后复检 → 失败可回滚；
- 许可证：**MIT**（非官方项目，与深度求索无关）。

---

## 1. 当前状态快照

| 项 | 值 |
|---|---|
| 最新 Release | `v0.16.0`（2026-12-20 发布，4 个资产：exe / unix tar / 环境包 / SHA256SUMS；正文为正式公告；已下载复核：哈希与清单一致、`version` 输出 0.16.0） |
| 插件版本 | `plugin/package.json` → 0.16.0（npm **待发布**：账号安全密钥型 2FA，需本人在交互终端完成 `npm publish --access public --auth-type=web`） |
| npm | **`dsh-doctor-plugin@0.15.0`**（latest；v0.16.0 待补发。`npm pack --dry-run` 预演：12 个文件，含 `lib/profile-audit.mjs`，tarball SHA-1 `76c094a33d87cf6fdb961c4095e704f2803d5023`，包内引擎与发行 EXE 逐字节一致） |
| 本地预览 | desktop profile 已装 0.16.0（12 个文件，引擎与新模块哈希一致）；0.15.0 回滚备份在 `.dsh-test-tmp/dsh-doctor-plugin-0.15.0-backup` |
| 分支 | `main`（本地与远端内容一致；远端历史由 API 推送重写为单提交，本地提交前需 `git reset --soft origin/main` 对齐） |
| CI | `.github/workflows/ci.yml`（三系统冒烟 + 集成 + 压力）、`build.yml`（构建 + 产物冒烟 + tag 自动发版） |
| 桌面端运行时 | 本机 `D:\dsh`，DSH **0.3.0-rc.1**（`@deepseek-ai/dsh-desktop`），Electron 44.11.5（以运行时上下文为准） |
| 本机 GUI | 端口每次重启会变（如 `http://127.0.0.1:55886`），以运行时上下文为准 |
| 仓库话题 | dsh / deepseek-harness / windows / macos / linux / sandbox / permissions / diagnostics / repair / plugin 等 18 个 |

---

## 1.1 DSH 0.3.0 兼容保护

- DSH 0.3.0 自带 `plugin-compatibility` + `compatibility-preflight`：按 `engines.dsh`（优先）或 DSH peer 范围判定；不兼容插件在挂载前被禁用，profile 仍能启动。
- 用户强制放行使用官方 `compatibility.json`：顶层是 `{ "包名@精确版本": ["精确 DSH 版本"] }`。本插件提供「允许运行 / 撤销放行」，写入前备份并加锁；不要另造平行沙箱。
- 官方不会把旧内核塞进当前进程；UI 插件无法安全地跑在旧内核里。跨版本强制放行仍可能崩溃或损坏数据。
- 本机已确认更新器路径漂移：`D:\dsh\resources\runtime` 为空，pnpm 实际在 `C:\Users\<user>\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs`；doctor 只报告，不修改安装目录。

---

## 1.2 启动与运行期新坑（v0.16.0）

- **新增判断依据**：宿主 `resources/app.asar` 的头部索引里列有本版真实带有的包名（`hostPackageNames()`）。这是「patch 层里的条目能不能加载」的唯一可靠判据——patch 层的 `name` 是 bundle 标识，不等于磁盘上的物理包名（`@deepseek-ai/dsh-cua` 也不在 `app.asar` 的 `node_modules` 里，却能正常加载）。宿主包集合读不出来时相关检查直接不报。
- **新检查项**（只在 JS 实现生效，EXE 未覆盖）：`profile-entry-unresolvable`、`profile-bundle-missing`、`profile-config-wiped`、`local-provider-offline`、`reasoning-effort-unsupported`、`host-cpu-saturated`、`known-plugin-loop`。
- **新修复项**：`disable-profile-entry`、`restore-profile-snapshot`、`remap-reasoning-effort`。三者都遵循「备份 → 只改一处 → 逐字复检 → 失败按原字节回滚」；不带参数调用时按「同类全修」处理（面板「一键修复全部」走这条路），带参数时只处理指定对象。
- **新模块**：`plugin/lib/profile-audit.mjs` 是纯解析模块（不碰文件系统），负责 patch 层的条目 / provider / 档位映射解析与行级改写，单测直接引它。
- **已知缺陷插件表**：`KNOWN_PLUGIN_DEFECTS` 留源码指纹，目前收录 `dsh-our-free-model` 的未初始化缓存变量（刷新循环 → 宿主吃满一个核 → 界面卡死）。第三方代码只报告不改，修复要落到上游仓库。

---

## 2. 目录地图

| 路径 | 作用 |
|---|---|
| `plugin/` | **核心插件**：`lib/index.js`（host，含 v0.16.0 新增检查与修复）、`lib/profile-audit.mjs`（纯解析模块，无 fs 依赖）、`lib/client.js`（面板）、`lib/scan-worker.mjs`（后台扫描线程）、`locale/*.json`、`cordis.patch.yml`、`icon.svg`、`package.json`（声明 `dsh.bundle.patch`） |
| `doctor-sys/` | **Rust 底层原语引擎**（设计文档 D1/§9 的 P0 落地）：零第三方依赖、静态单文件、JSON over stdio、15 个原语 + selftest。协议与实测记录见 `doctor-sys/README.md` |
| `docs/install.md` | 安装方式详解（npm / 本地 zip / 命令行 / AI + 桌面端限制） |
| `docs/fixable.md` / `docs/traps.md` / `docs/catalog.md` / `docs/baseline.md` / `docs/protocol.md` / `docs/design.md` | 修复清单 / 问题记录 / 修复目录 / 差异基线 / 检查包协议 / 架构设计 |
| `bugs/` | Bug 图鉴：`01`–`21` 已确认；`unverified.md` 为**疑似未验证清单**（排查线索，不作为结论） |
| `tools/cli.mjs` | 跨平台菜单式 CLI（scan/fix/history/rescue/report/diff） |
| `tools/mcp.mjs` | stdio MCP server（doctor_scan / doctor_history / doctor_fix / doctor_rescue / doctor_sys_list / doctor_sys） |
| `tools/watch.mjs` | 外部守护脚本（Windows 气泡通知，引擎优先） |
| `tools/build.ps1` | 构建 Windows EXE（C# 启动器内嵌 PowerShell）+ Unix 包 + 插件 zip |
| `tools/package-unix.sh` | 打 Linux/macOS 包（核心发布为 `index.mjs`，避免 CJS 误判） |
| `tools/push.mjs` | 用 GitHub REST Git Data API 推提交（本机 `github.com:443` 不可达，`api.github.com` 可用） |
| `tools/strip-icons.ps1` | 去 emoji（历史遗留工具） |
| `tools/worker-check.mjs` | worker 线程自检 |
| `src/` | PowerShell 版实现（EXE 用）：`dsh-doctor.ps1` + `src/lib/{common,checks,fixes,report}.ps1` |
| `baseline/expected.json` | **标准 DSH 基线**（差异报告用） |
| `bugs/` | Bug 图鉴（15 个 MD，记录已确认的问题、根因与修复方式） |
| `docs/` | fixable（修复清单）、baseline（差异报告）、catalog、traps（23 类问题）、protocol（检查包协议）、design（架构） |
| `protocol/` | 检查包 JSON Schema |
| `examples/checks/` | 示例检查包 |
| `tests/` | 冒烟/集成测试 |
| `dist/release/` | 构建产物（不入库） |

---

## 3. 架构

### 3.1 插件（宿主 + 面板）

**Host（`plugin/lib/index.js`）**
- Cordis 插件：`apply(ctx)` 里 `ctx.inject(['webServer'])` 注册 `/dsh-doctor/*` 路由，并启动自动巡检。
- 路由：`GET /status`、`GET /history`、`POST /fix`、`POST /rescue`、`GET/POST /report[/save]`、`GET /update`、`POST /update/open`、`GET/POST /diff[/save]`、`POST /notify`。
- 扫描流水线：内置检查数组 → 每条 `try/catch` 独立降级为 finding → 社区检查包合并 → 去重。
- **扫描在 worker 线程中执行**（`scan-worker.mjs`），结果缓存 8 秒；worker 启动失败时自动退回同步扫描。
- **自动巡检**：每 30 秒检查桌面 SDDL；发现 `S:(ML;;…;;;LW)` 或 `Everyone:(D;…;;;WD)` 就重置 + `SHChangeNotify`；一小时内最多自动修 5 次（避免与 DSH 反复触发）。
- **ACL 修改互斥**：`~/.dsh/dsh-doctor/acl.lock`（2 分钟过期），避免自动巡检与手动修复互相覆盖。
- 修复动作：`desktop-label`、`workspace-entry`、`profile-host-dup`、`restore-patch-layer`、`workspace-acl`、`reap-zombies`、`refresh-shell`。
- 所有写操作：先备份 → 最小修改 → 复检 → 记入 `~/.dsh/dsh-doctor/history.jsonl`。

**Client（`plugin/lib/client.js`）**
- 侧边栏图标（只有 High 才亮红点，修复后广播 `dsh-doctor:refresh` 立即重算）。
- 主面板：hero + 状态统计 + 按严重度排序的问题卡片 + 修复录 + 页脚。
- 页脚按钮：**环境差异报告**、测试通知；主操作行：**检查更新 / 生成报告 / 起网页版 / 重新体检**。
- 所有提示均采用**内容流横幅**（禁止 `position: fixed`，不得覆盖窗口按钮）。

### 3.2 四个入口

| 入口 | 适用 |
|---|---|
| 插件面板 | DSH 正常时（推荐） |
| `dsh-doctor.exe` | 无 Node 与命令行环境；**桌面端无法启动时唯一可用**（不依赖 DSH/Node/联网） |
| `dsh-doctor-env-win-x64.zip` | Node 未安装（自带 node.exe + start.cmd） |
| CLI / MCP | 有 Node 的自动化场景 |

### 3.3 网页版逃生（最后手段）

- 复用已运行实例（`~/.dsh/dsh-doctor/rescue.json`）；从启动日志提取 `?token=` 地址打开；地址写入桌面 `dsh-doctor-网页版地址.txt`。
- 桌面端完全无法启动时不可用（这是 EXE 存在的原因）。
- 启动前生成**交接报告** = 求助报告 + 逃生说明，问题按严重度排序，可直接提供给网页版 DSH。

### 3.4 报告体系（全部自动脱敏）

| 报告 | 生成方式 | 内容 |
|---|---|---|
| 给 AI 的求助报告 | 面板「生成报告」/ `node dsh-doctor.mjs report` | 提示词约束 + 体检结果 + 修复录 + 环境 |
| 环境差异报告 | 面板页脚 / `node dsh-doctor.mjs diff` / `dsh-doctor.exe diff` | 快照 + 与基线差异 + 后端报错 + 提交方式 |
| 逃生交接报告 | 起网页版时自动生成到桌面 | 逃生说明 + 求助报告 |

**脱敏规则**（JS `sanitizeText` / PS `Get-SanitizedText`）：
`C:\Users\<名字>`→`C:\Users\user`、`/home|/Users/<名字>`→`user`、散落用户名→`user`、主机名→`<machine>`、邮箱→`user@example.com`。非用户目录路径（`D:\项目名`）保留。

### 3.5 基线（标准 DSH）

`baseline/expected.json` 定义：必需 bundle（`dsh-base`；GUI profile 另需 `dsh-web-app`）、禁止依赖的宿主包、禁止的 node_modules 顶层、禁止的工作区路径、桌面完整性/ patch 层/会话格式的状态要求。代码里有一份等价的内置默认（`DEFAULT_BASELINE`），发行包缺文件时用内置的。

---

## 4. 专项清单（44 项，全部已落地）

| # | 专项 | 状态 | 入口/文件 |
|---|---|---|---|
| 1 | 桌面 Low 完整性标签（图标变白） | 一键修 | `desktop-label` / docs/traps #1 |
| 2 | 整桌闪烁（会话写桌面） | 检测 | `checkDesktopSessions` / traps #13 |
| 3 | 工作区注册在桌面（断根） | 一键修 | `workspace-entry`（优先 `workspaceRegistry.delete`） |
| 4 | 工作区不可写 | 一键修 | `workspace-not-writable` → `workspace-acl` |
| 5 | 工作区无法授权（grantWrite Win32 5） | 一键修 | `workspace-not-grantable`（owner/WRITE_DAC 判据） |
| 6 | 宿主包副本（`reading 'prepare'`） | 一键修 | `profile-host-dup`（只挪关键副本，**绝不整目录改名**） |
| 7 | 版本错配（`is incompatible with dsh`） | 一键修 | 同上机制，隔离旧副本 |
| 8 | 会话 v4 拒收 `kind:"plugin"` | 只检测 | `session-legacy-kind`（zstd 解帧，不改写） |
| 9 | patch 层被清空 | 一键修 | `restore-patch-layer` |
| 10 | credentials 版本矛盾 | 只检测 | `checkCredentials` |
| 11 | PATH 里有死掉的 dsh | 只检测 | `path-dead-dsh` |
| 12 | 崩溃日志 | 只检测 | `desktop-crash-logs` |
| 13 | 僵尸 DSH 进程（端口已失效但进程仍存在） | 一键修 | `zombie-dsh-process` → `reap-zombies`（终止前复核命令行） |
| 14 | 自动巡检（后台挂） | 已实现 | `startAutoGuard`（开关 `DSH_DOCTOR_AUTOFIX=0`） |
| 15 | 外壳刷新（无需重启 explorer） | 已实现 | `refresh-shell`（`SHChangeNotify`） |
| 16 | ACL 修改互斥 | 已实现 | `acl.lock` |
| 17 | 扫描异步化（不卡宿主） | 已实现 | `scan-worker.mjs` + 8 秒缓存 |
| 18 | 网页版逃生（复用/token/地址落盘） | 已实现 | `rescueWeb` |
| 19 | 交接报告 | 已实现 | `writeHandoffReport` |
| 20 | 求助报告（提示词约束） | 已实现 | `buildAiReport` |
| 21 | 环境差异报告（EXE 也有） | 已实现 | `buildDiffReport` / PS `Get-RescueDiffReport` |
| 22 | 报告自动脱敏 | 已实现 | `sanitizeText` / `Get-SanitizedText` |
| 23 | 自动更新（检查+打开下载页） | 已实现 | `checkUpdate` + `POST /update/open`（只允许本仓库 URL） |
| 24 | 系统通知归因为 DSH（而非 PowerShell） | 已实现 | 渲染层 `new Notification`；host 通知默认关闭 |
| 25 | 打包（EXE / doctor-sys / Unix / 环境包 / 插件 zip） | 已实现 | `tools/build.ps1`、`tools/package-unix.sh`、CI `build.yml` |
| 26 | 文档体系（README/UPDATES/CONTRIBUTING/bugs/baseline/fixable/catalog/traps/protocol/design） | 已实现 | 根目录 + docs/ |
| 27 | Rust 原语引擎 doctor-sys（设计 §9，P0） | 已实现 | `doctor-sys/`：15 原语 + selftest + 单元测试，随 Release 分发；build/ci 均有专门 job |
| 28 | history.jsonl 轮转（256 KB → history.1.jsonl） | 已实现 | `appendHistory`，读侧自动从上一代补齐 |
| 29 | 逃生多实例互斥（rescue.lock，3 分钟过期） | 已实现 | `rescueWeb` 包 acquire/release；锁创建失败不阻塞逃生（fail-open） |
| 30 | 插件 ACL/外壳动作桥接 doctor-sys（P1） | 已实现 | `DSH_DOCTOR_SYS` 指向 exe 时 `aclSddl` / `fixDesktopLabelUnlocked` / `refreshShellIcons` 优先走引擎，PowerShell 兜底；`tests/bridge.test.mjs` 进 CI ubuntu |
| 31 | watch.mjs 气泡走引擎 notify | 已实现 | `enginePath()`：`DSH_DOCTOR_SYS` 或仓库 cargo 产物优先，WinForms 兜底 |
| 32 | MCP 代理引擎原语表 | 已实现 | `doctor_sys_list` + `doctor_sys`：读原语直通，写原语 dryRun+一次性 token 两段式（5 分钟过期、参数须一致）；`tests/mcp.test.mjs` 进 CI（ubuntu 无引擎路径 + windows 有引擎路径）；serverInfo 版本改为跟 package.json |
| 33 | npm 上架 | **已发布** | 包名 **`dsh-doctor-plugin`**，latest `0.14.10`，发布账号 `jinchengszj123`（安全密钥型 2FA）。`dsh-doctor` 已被第三方同名包占用（astra3294/dsh-doctor 0.4.3），注意区分。旧账号 `jinchengszj` 因"新号+新设备登录+首次发布+误用恢复码当 OTP"被 npm 安全自动化临时冻结，与代码无关，可忽略。npm 处理期会短暂显示 `0.0.0-stage` 占位，扫描完成后出现正式版本 |
| 34 | bundle 标识漂移（包名/依赖名/client id 不一致） | 已实现 | `bundle-identity-drift`：宿主正常但图标/面板消失的隐蔽问题。DSH client-modules 用**包名**标识浏览器模块；改包名后必须同步 `cordis.patch.yml` 的 `id/name` 和 `client.js` 的 `__ModuleLoader__.load({ id })`。案例见 `bugs/11-bundle-identity-drift.md` |
| 35 | 插件版本与运行时不一致 | 已实现 | `bundle-version-skew`：profile 里 `@deepseek-ai/*` 固定在旧版本 → 兼容性守卫禁用（列表里有、功能没有）。本机实测 subagent-codex/claude-code 仍 rc.1 |
| 36 | runtime.json 版本过期 | 已实现 | `runtime-metadata-stale`：桌面端更新后 `~/.dsh/dsh-runtimes/.../runtime.json` 不刷新（本机仍写 rc.2）；Electron 宿主里用 app.asar 比对 |
| 44 | 面板体检 UX（按需扫描 + 缓存 + 超时） | 已实现 | 打开面板只读 ~/.dsh/dsh-doctor/last-scan.json，选择「体检」后扫描；worker 超时会终止并提示，不再退回同步扫描导致宿主卡死 |
| 45 | 工作区 Low 完整性标签（桌面目录之外的高频问题） | 已实现 | `workspace-low-label` / `workspace-everyone-deny` 检查 + `workspace-label` 修复（JS + PS 双侧，共用 `fixIntegrityLabelOnPath` 链路）；写探针无法检测该问题，只能读取 SDDL。案例 `bugs/16`；官方确认为有意设计（跨会话缓存，dispose 不撤销） |
| 43 | 重命名家目录后的应急处理 / 存储损坏检查 | 已实现 | `stale-home-backup`：发现被改名的旧 ~/.dsh（会话/插件/设置仍在其中）；`storage-corrupt`：storages 下 JSON 解析失败。均 JS + PS 双端 |
| 42 | MCP 入口静态体检 | 已实现 | `mcp-entry-broken`（JS + PS）：解析 profile `cordis.patch.yml` 里的 `dsh-mcp-client` 行，检查入口文件存在性 + `node --check`；任一 MCP server 加载失败都会导致 host 直接退出 |
| 41 | 插件启动崩溃检查 | 已实现 | `plugin-boot-failure`（JS + PS 两套）：扫 crash 日志里的 `ReferenceError/TypeError` + `file:///` 插件路径，直接报告导致 DSH 启动崩溃的插件 |
| 40 | 原生 Rust CLI（P1） | 已实现 | `doctor-sys/src/doctor.rs`：`scan`（8 项检查）+ `fix`（desktop-label / profile-host-dup / restore-patch-layer），编出 `dsh-doctor-native.exe`（纯 Rust，无 PS/Node 依赖）。P2：workspace-entry、会话 zstd 扫描迁入后替换默认 EXE |
| 39 | EXE 与 JS 检查表同步 | 已实现 | EXE 走 PowerShell 检查表、插件走 JS；新增检查要**两边都加**（本版补了 PS 版 `permission-too-broad`） |
| 38 | 权限过宽检查 | 已实现 | `permission-too-broad`：读 `~/.dsh/storages/session_projcache.json`，列出 `danger-full-access`（+ `approval: never`）的会话；本机实测 27 个。误删恢复流程见 `docs/recovery.md` |
| 37 | 全量升级比对工具 | 已实现 | `tools/snapshot-asar.mjs` + `tools/diff-asar-snapshots.mjs`：解包 rc.N 安装包 → 快照依赖/包版本 → 与新版本 diff |

---

## 5. 关键 DSH 内部知识（已确认的问题与机制，建议阅读）

### 5.1 插件安装

- 桌面端：「添加插件」对话框接受 **包名 / GitHub 仓库地址 / 本地目录路径**（截图确认）。
- 本地目录安装 = pnpm `link:` 语义：**目录不能移动/删除**，否则插件失效。
- `desktop` profile **由 Electron 应用独占**：`dsh plugin --profile desktop ...` 会报
  `profile "desktop" is managed exclusively by the Electron application`。
- 非桌面 profile 用 `dsh plugin --profile <name> add <spec>`（内部 pnpm，支持包名/目录/git/tarball）。
- 包根 `package.json` 必须声明 `dsh.bundle.patch`，否则判 `not-a-bundle`。
- 本项目的 bundle 位于 `plugin/` 子目录，**不能直接使用仓库根 GitHub 地址安装**（先 clone，再填写 `...\dsh-doctor\plugin`）。
- 安装后默认启用；无 HMR 需重启。依赖有构建脚本时 UI 会提示「允许这些脚本并重试」。

### 5.2 图标显示为空白的原因

DSH 将桌面注册为工作区，并在授予沙箱写权限时向桌面写入以下 ACL 条目：

```
S-1-4-xxx:(OI)(CI)(W,D,DC)        能力 ACE
Everyone:(CI)(DENY)(DC)           拒绝删除，永不回收
Mandatory Label\Low:(OI)(CI)(NW)  低完整性 ← 图标变白的直接原因
```

修复方式：`icacls /setintegritylevel '(OI)(CI)Medium'` + `/remove:d '*S-1-1-0'` + `SHChangeNotify`，
彻底处理 = 将桌面从 `workspace.json` 移除。

### 5.3 无法授予权限的判据

DSH 要 `SetNamedSecurityInfoW` 需要 **owner 为当前用户** 或 **ACL 中为当前用户授予 WRITE_DAC**。
用户能写文件不等于 DSH 能授权，因此有 `workspace-not-writable` 和 `workspace-not-grantable` 两个检查。

### 5.4 会话格式

v4 拒收 `{"kind":"plugin"}`；迁移表只收录了 5 个插件 id，实际出现过 12 个。
本工具仅检测、不改写（改写会话出错会丢失历史）。

### 5.5 通知

Host 进程里的 `import('electron')` 是空壳（`{}`），**系统通知必须由渲染层发** `new Notification(...)`，
否则来源显示成 "Windows PowerShell"。

### 5.6 本机开发环境的限制

- 本机 shell 有沙箱：`spawn` 出来的 **EXE 写 Desktop / %TEMP% / `~/.dsh` 会被拒绝**（DSH 沙箱只放行工作区），
  但读、扫描正常；EXE 已做降级处理（打印报告并提示手动复制；启动横幅提示不要在 DSH 终端中执行写操作）。
- PowerShell 5.1：**禁止**使用 `Get-Content/Set-Content` 处理含中文的源码（ANSI 读 + BOM 写会破坏文件），
  一律使用 `[IO.File]::ReadAllText/WriteAllText(...UTF8Encoding($false))`。
- `$HOME` 是只读自动变量，脚本中不要将 `$home` 用作变量名（EXE 曾因此崩溃）。
- `spawn` `.cmd/.bat` 在 Windows 上抛 EINVAL → 必须使用 `cmd.exe /c`。
- 打包的 `.js` 脱离 `plugin/package.json` 的 `"type":"module"` 会被当 CJS → 发行包里核心一律 `.mjs`。

---

## 6. 操作手册

### 开发

```powershell
node tools/cli.mjs scan            # 只读体检
node tools/cli.mjs fix workspace-entry
node tools/cli.mjs report          # 求助报告
node tools/cli.mjs diff            # 环境差异报告（写桌面）
node --check plugin/lib/index.js
node --check plugin/lib/client.js
node tools/worker-check.mjs        # 验证 worker 线程
cargo build --release --manifest-path doctor-sys/Cargo.toml   # Rust 原语引擎
doctor-sys/target/release/doctor-sys.exe selftest             # 15 原语自检
```

插件调试：在桌面端安装本地目录（`plugin/` 绝对路径），修改后重启；或通过 `plugin_manager set_bundle` 关闭后再启用以触发热重载。

### 构建

```powershell
powershell -File tools/build.ps1    # dist/release/{exe, unix.tar.gz, plugin.zip}
bash tools/package-unix.sh          # Unix 包
```

### 测试 / CI

- `ci.yml`：ubuntu/macos/windows 冒烟 + PowerShell 冒烟 + 假 `DSH_HOME` 集成修复 + 30 次压力扫描；
- `build.yml`：云端构建四个产物，并**实际执行** `scan`、`diff`（Windows）、`sh dsh-doctor.sh scan`（Unix）；
- 创建 `v*` tag → 自动创建 Release，资产来自 CI。

### 发布（本机特殊流程）

网络不稳定时 `github.com:443` 直连时好时坏（2026-11-21 实测：push main 成功、几分钟后 push tag 超时；2026-11-22 直连恢复正常）。因此：

1. **先尝试直连**：`git push origin main` / `git push origin v0.16.0`；
2. **直连超时则使用 REST API**（`api.github.com` 一直可达）：
   - 推送 main：`node tools/push.mjs`（需 `GH_TOKEN`）；
   - 创建 tag（必须基于【远端】main 的 sha，避免 API 推送造成分叉）：

```powershell
# token 来源：gh CLI 的 Windows 凭据（凭据管理器里 gh:github.com:<账号>），或 gh auth token
$sha = (Invoke-RestMethod -Uri 'https://api.github.com/repos/jincheng3870682453-hash/dsh-doctor/git/ref/heads/main' -Headers $headers).object.sha
# POST /git/refs {ref:"refs/tags/vX.Y.Z", sha:$sha}
```

3. 创建 tag 后 build.yml 自动创建 Release（3 个资产）；确认 `gh release view vX.Y.Z` 完整后再发布 npm。
4. npm 冻结期处理（2026-11-21 实测）：发布账号 `jinchengszj123` 被安全自动化冻结 72 小时，期间 GitHub Release 先行，解冻后补发 npm（0.14.12 即因此跳过，0.14.13 补上）。
5. npm 发布（2026-11-29 已完成 0.14.14；命令保留备用）：非 TTY 环境下 `npm publish` 会因安全密钥 2FA 报 `EOTP` 并将认证 URL 隐藏，必须在**有控制台的窗口**中执行：`cd plugin` → `npm login --auth-type=web`（在浏览器中完成安全密钥验证）→ `npm publish --access public --auth-type=web`，看到 `+ dsh-doctor-plugin@x.y.z` 后等待 1–2 分钟（npm 异步扫描期 `latest` 可能仍显示旧版），再执行 `npm view dsh-doctor-plugin version` 核对。

---

## 7. 已知风险 / 未完成（接手时优先查看）

| 风险 | 说明 | 建议 |
|---|---|---|
| macOS / Linux 未实机验证 | 仅 Windows 真机运行过 | 寻找真机运行 Unix 包，补充 CI 覆盖不到的部分 |
| 升级官方插件会带回宿主包副本 | 本次将 subagent 插件从 rc.1 升级到 rc.3 后，profile 中出现 `schemastery` 副本（本工具即时报告 `profile-host-duplicate`） | 安装或升级插件后立即执行一次检查；使用 `profile-host-dup` 修复 |
| 疑似问题清单 | `bugs/unverified.md` 12 条待复现（第三方 id 漂移、npm 安装后未启用、macOS 包、锁竞态等） | 获得现场证据后按图鉴格式转为正式条目 |
| npm 发布流程（可复用） | 账号使用**安全密钥型 2FA**：非 TTY 下 npm 隐藏认证 URL，必须使用持久终端执行 `npm publish --access public --auth-type=web`，按 ENTER 打开浏览器完成安全密钥验证 | 记录：旧账号 `jinchengszj` 被冻结（未解冻不影响发布）；发布账号 `jinchengszj123`；`npm pack --dry-run` 必须包含 `lib/scan-worker.mjs`、`lib/pack-regex-worker.mjs` 与 `lib/profile-audit.mjs`（12 文件，含 `bin/doctor-sys.exe`） |
| 自动更新只打开下载页 | 不自动替换（link 安装也无法替换） | 可考虑 zip 下载覆盖与重启提示 |
| 外部守护未集成 | `tools/watch.mjs` 需手动运行（v0.12.0 起气泡优先通过引擎 notify） | 实现安装向导（自启/托盘/卸载） |
| AUMID 原生通知 | host 仅能由渲染层发送；DSH 完全退出时没有通知 | `doctor-sys.exe notify` 原语 + watch.mjs 已接入（v0.12.0）；沙箱内被 UIPI 拒绝，如实返回 shown:false |
| 基线未随版本演进 | 内置默认基线为静态内容；本次核对的是本机 Desktop runtime 0.2.2-rc.5 | 定期依据新 DSH 版本更新；不将单个版本硬编码为诊断阈值 |
| 桥接默认不开启 | 源码开发目录没有引擎时需设置 `DSH_DOCTOR_SYS`；正规构建会将同一引擎放入插件 zip / 环境包 / EXE | CI 与本地统一验收引擎哈希，link 安装需先构建 |
| doctor-sys 未实机覆盖全部原语 | notify/quarantine/kill-tree 仅在开发机 + CI runner 验证过；reg 原语未实现 | 通过真机矩阵补验；按需补充 reg-read |
| EXE 在沙箱内写文件受限 | 已降级为打印报告 | 文档已提示「在桌面双击运行」 |

---

## 8. 约定与风格（必须遵守）

- **中文、直接、简洁**；不使用客套语，不使用"综上所述"。
- **表述可实现**：对外说明必须能够兑现；无法兑现时调整文案或补全实现。对外表述与实际行为逐条对齐（v0.7.0 起）。
- **无 emoji**：README / docs / CLI 输出 / 报告一律不使用（历史已清理，`tools/strip-icons.ps1`）。
- **修复原则**：默认只读、先备份、最小修改、复检、可回滚；杀进程/刷新外壳等不可回滚操作必须明示。
- **不改 DSH 安装目录**、不注册服务/驱动、检查包无 shell 通道。
- 面板禁止 `position: fixed` 覆盖层（会覆盖窗口按钮），使用内容流横幅。
- 提交信息：`fix: / feat: / docs: / chore:` + 中文简述。
- 单元/集成测试优先覆盖"假 DSH_HOME"上的行为，避免修改真实机器状态。

---

## 9. 接手后首先执行的 5 条命令

```powershell
node tools/cli.mjs scan            # 应正常输出体检结果
node tools/cli.mjs diff            # 应写出桌面 MD（已脱敏）
powershell -File tools/build.ps1 -NodeExe 'C:\path\to\node20.exe'   # 构建全部产物；环境包必须 Node 20，验收引擎哈希与包结构
./dist/release/dsh-doctor.exe scan # EXE 应能跑
./dist/release/doctor-sys.exe selftest   # Rust 引擎自检应 ok:true
$env:GH_TOKEN=(gh auth token); node tools/push.mjs   # 应输出 PUSH_OK
```

如果 EXE 的 `diff` 在当前机器写入桌面失败，属于 DSH 沙箱限制，并非缺陷（见 5.6）。

---

## 10. 上游与资料

- DSH 上游包：`@deepseek-ai/dsh-plugin-manager`（安装/启停语义）、`dsh-web-app`（Web 组合）、`dsh-client-ui-plugin-manager`（插件页 UI）。
- 本仓库文档：`README.md`、`UPDATES.md`、`CONTRIBUTING.md`、`docs/fixable.md`、`docs/baseline.md`、`bugs/`。
- 官方安装机制参考：`dsh-plugin-manager` 的 `README.md`（`installBundle` / `inspect` / registry 回退 / 版本豁免）。
