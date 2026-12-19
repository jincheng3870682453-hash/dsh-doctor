# 更新记录

> 记录各版本对用户可见的能力变化。详细技术变更见 [CHANGELOG.md](CHANGELOG.md)，安装包见 [Releases](https://github.com/jincheng3870682453-hash/dsh-doctor/releases)。

## 入口选择

| 使用场景 | 推荐入口 |
|---|---|
| DSH 正常运行，需要常规检查或一键修复 | **插件面板**（推荐，npm 包 `dsh-doctor-plugin`） |
| 无 Node、无命令行环境 | **`dsh-doctor.exe`**（自包含，双击运行） |
| DSH 桌面端完全无法启动 | **`dsh-doctor.exe`**：不依赖 DSH、Node 与网络，可执行检查、修复图标与生成差异报告 |
| 提交 issue 或请求协助 | 面板页脚「环境差异报告」或 `dsh-doctor.exe diff`，生成的 MD 文件已脱敏 |
| Node 未安装（Linux/macOS 需先安装 Node） | Windows 使用 `dsh-doctor-env-win-x64.zip`（自带 node.exe） |

## 安装插件（四种方式）

1. **npm 包名**：在应用内「添加插件」对话框填写 `dsh-doctor-plugin`，或使用 `dsh plugin --profile web add dsh-doctor-plugin`。不要填写 `dsh-doctor`（该名称为第三方同名包）。
2. **本地目录**：下载 `dsh-doctor-plugin.zip` 并解压到固定目录，在「添加插件」对话框填写**绝对目录**。
3. **命令行（非桌面 profile）**：`dsh plugin --profile web add "D:\dsh-doctor-plugin"`，内部使用 pnpm，支持包名、目录、git 与 tarball。
4. **会话内**：`plugin_manager` 的 `install_bundle`，`target` 填写绝对目录或包名。

> 注意事项：① 桌面端的 `desktop` profile 由 Electron 应用独占，命令行会拒绝（`profile "desktop" is managed exclusively by the Electron application`）；② **不要填写本仓库 GitHub 地址**：bundle 位于 `plugin/` 子目录，仓库根目录不是 package，会被判定为 `not-a-bundle`；如需远程安装，先 `git clone`，再填写 `...\dsh-doctor\plugin`。

---

## v0.16.0 — 2026-12-20

- **桌面版起不来时能直接看出原因**：patch 层里指向本机不存在的包（常见于别的平台专属条目）会让启动审计失败、宿主直接退出。面板现在能主动认出这种条目并给出证据，可一键禁用，修复前自动备份。
- **配置被批量清空能被认出来**：相对最近一份快照，预设、provider、MCP 一起消失时会被判定为配置塌陷，可一键从快照恢复（恢复前另存安全快照）。
- **本地模型相关问题有据可查**：本地服务没在跑时指出具体端口与涉及的模型（避免只看到 503）；本地 provider 把推理档位映射到不支持的值时能一键改成 xhigh，云端 provider 不受影响。
- **界面突然卡住能自查**：宿主进程占满一个 CPU 核时直接报出，并附上已命中的已知缺陷插件。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.16.0) · [npm](https://www.npmjs.com/package/dsh-doctor-plugin)

---

## v0.15.0 — 2026-12-12

- **插件兼容保护**：DSH 0.3.0 升级后，声明依赖旧内核的插件会被标记为「兼容保护」。可在面板中逐个「允许运行」写入官方精确版本豁免，或「撤销放行」；插件更新到兼容版本后会自动放行。
- **升级前快照**：面板「工具」可手动创建快照，也会在 DSH 版本变化时自动创建；可一键恢复最近快照，恢复前会先保存当前状态。
- **安全模式启动**：桌面端无法正常启动时，可从「工具」启动官方 rescue profile，不加载桌面 profile 的插件。
- **检查更新失败诊断**：新增 DSH 0.3.0 运行时路径漂移检查，识别旧安装目录路径与实际用户运行时不一致的问题。
- **边界加固**：社区检查包、profile JSON、HTTP 请求与外部链接均增加大小、路径、符号链接和协议校验。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.15.0) · [npm](https://www.npmjs.com/package/dsh-doctor-plugin)

---

## v0.14.14 — 2026-11-29

- **面板按 DSH 原生页面重制**：页头、分组、按钮、标签均对齐宿主样式；内容列不再贴边，页头与内容同宽，滚动后页头自动收窄。
- **修复录默认折叠**：按天分组并限高滚动；每条显示成功/失败、时间与备份位置（可复制）。工具与环境信息同样折叠显示。
- **修复结果持久保留**：新增「最近一次修复」卡片，显示成功/失败、完整原因与备份路径；修复失败时自动展开修复录。
- **体检结果展示优化**：概览卡优先显示「高危 / 提醒 / 可一键修复 / 上次体检时间」，问题行悬停高亮，长说明可展开。
- **新增「一键修复全部」**：页头可执行全部可修复项，实时显示进度并支持取消，完成后汇总成功与失败数量。
- **逃生入口增加二次确认**：选择「起网页版」后原地变为「确认 / 取消」，避免因顶部提示未注意而重复操作。
- **检查结果按严重度分组**：「需要处理」中每条均提供修复按钮；「提示」中每条可复制信息或生成求助报告；无法自动修复的项给出后续操作建议。
- **说明文案改为官方口径**：检查项按「现象 → 影响 → 建议操作」重写，不再使用口语化比喻。
- **稳定性与资源占用优化**：面板增加错误边界，请求带超时，侧边栏红点只读取落盘结果，不再每 30 秒触发一次检查。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.14) · [npm](https://www.npmjs.com/package/dsh-doctor-plugin)

## v0.14.13 — 2026-11-22

- **修复流程增加读回验证**：ACL 备份失败即停止；修改后无法读回 SDDL 时回滚并标记 `ROLLBACK UNVERIFIED`。工作区注册表、凭据压缩、会话权限、patch 层恢复均改为原子写入并读回验证，失败时逐项回滚；patch 恢复将「当前项」纳入回滚，宿主包隔离按 profile 分目录保存，多 profile 不再互相覆盖。
- **发行包统一验收**：新增 `tools/verify-release.mjs`，对每个下载包解包、核对版本、核对内置 Rust 引擎与构建产物逐字节一致、实际执行一次 `version`，最后生成 SHA-256 清单。发行包异常会在发版前被拦截，避免用户安装后才发现问题。
- **修复发行包遗漏文件**：环境包与 Unix tar 此前遗漏检查包正则 worker，导致社区检查包的 `file-regex` 在发行版中静默失效（不报错且始终不匹配）。现在 worker 全部随包发布，验收流程会实际执行一次匹配。
- **Rust 引擎行为规范**：退出码分档（0 成功 / 1 原语失败 / 2 参数解析失败），数字参数严格校验范围；`snapshot-restore` 先全量预检再逐条回滚，失败时如实报告「逐条处理、非全事务」。
- **社区检查包限制**：`file-regex` 在专用 worker 中最多执行 1 秒，超时即终止；加载时校验协议版本、字段长度、修复白名单与绝对路径，拒绝反向引用、后行断言与嵌套量词。
- **EXE / PowerShell 侧**：补充凭据版本、patch 层、PATH 死路径检查；报告与 JSON 输出全部脱敏；未知命令返回非零；`workspace-create` 保留为兼容别名。体检不会再因内部探测命令失败而被误判（例如 PATH 中没有 `dsh`），退出码只反映体检本身的结果。
- **npm 说明**：`0.14.12` 因发布账号被 npm 安全自动化冻结而未发布到 npm（GitHub Release 已先行），本版已补上；npm 用户实际获得 v0.14.12 与 v0.14.13 两版内容。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.13) · [npm](https://www.npmjs.com/package/dsh-doctor-plugin)

- **识别项目目录被标记为 Low 完整性**：DSH 给工作区授予沙箱权限时，会将「向下写」的隔离策略应用于**用户的项目目录**。表现为：会话中编译的 exe 运行后无法写入文件、安装器报告拒绝访问、拖放文件时出现安全警告，而目录权限表面正常。早期版本无法检测，原因是写权限探针无法识别完整性标签（Medium 写 Low 是放行的）；当前版本直接读取 SDDL 判断。
- **新增 `workspace-label` 一键修复**：将工作区标签改回 Medium 并移除拒绝项，能力 ACE 保留（沙箱写入不受影响）。官方确认这是有意设计且缓存跨会话复用；如反复出现，可将工作区移出注册表（`workspace-entry`）以消除来源。
- 桌面图标修复（`desktop-label`）与工作区标签修复现在共用同一条「备份 → 修改 → 复检」流程，行为一致。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.12)

## v0.14.11 — 2026-11-18

- **版本检测结果更准确**：EXE / CLI 现在通过解析安装包内的 `app.asar` 获取桌面端版本，不再依赖可能未及时更新的 `runtime.json`。
- **兼容性判定与官方守卫对齐**：版本落后但官方兼容性守卫不会拦截的，仅报告「落后」；确实会被跳过、功能整体消失的才报告「会被守卫跳过」，并列出未满足的依赖与豁免方式。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.11)

## v0.14.10 — 2026-11-04

- **一键修复进入菜单**：EXE、环境包、CLI 菜单的第 1 项均为「一键修复」：先执行检查，再自动修复可安全修复的项（桌面图标、宿主包副本、patch 层、缺失的工作区目录、凭据压缩）。
- **危险操作仍需单独确认**：移除工作区与清理 cookie 不会纳入一键修复。
- 命令行新增：`node tools/cli.mjs fix-all`。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.10)

## v0.14.9 — 2026-11-04

- **识别插件 pending 导致的启动失败**：日志中出现 `xxx: pending (waiting for service: yyy)` 时报告高危，并说明缺少哪个提供者插件、应恢复还是禁用依赖方。
- 此前只能通过启动对话框中的「禁用第三方插件」绕过。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.9)

## v0.14.8 — 2026-11-04

- **识别工作区目录不存在**：项目文件夹被改名、移动或删除后，会话报 `working-directory: directory does not exist`，现在可通过检查发现。
- **一键补建空目录**：按 `workspace.json` 中登记的路径补建目录（项目内容需用户自行放回）。
- **EXE 支持直接指定修复项**：`dsh-doctor.exe fix -Id <id>`，无需进入菜单。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.8)

## v0.14.7 — 2026-11-01

- **修复完成后红点未消失的问题**：后台自动修复后立即失效上次检查缓存，面板显示实际状态。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.7)

## v0.14.6 — 2026-11-01

- **识别 Codex 沙箱锁定 profile 目录**：安装插件报 `EPERM`、管理员也无法删除时，检查会报告 `profile-entry-locked`，并给出「卸载 Codex 沙箱 → 重启 → 管理员清理」的处理步骤。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.6)

## v0.14.5 — 2026-11-01

- **宿主包副本检测范围扩大**：新增 `dsh-settings`、`dsh-llm`、`dsh-credentials`、`dsh-session`，可检测并修复由 `dsh-settings` 副本引起的 `Web RPC failed` 等启动问题。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.5)

## v0.14.4 — 2026-11-01

- **定位「使用约 70 次后 DSH 无法启动」的根因**：Electron cookie 每次启动新增一条，累计约 70 条后请求头超限（HTTP 431），报 `Web authentication failed`。
- **新增 cookie 体积检查**：`> 64 KB` 报告高危，`> 32 KB` 报告提醒。
- **EXE 新增清理入口**：`dsh-doctor.exe clear-cookies`（v0.14.10 起菜单 `10`）；会先确认 DSH 已完全退出，再备份并删除 `Cookies` 与 `Cookies-journal`。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.4)

## v0.14.3 — 2026-10-31

- **新增登录凭据累积检查**：`~/.dsh/.credentials.yaml` 的 records 过多或出现重复 key 时，DSH 可能启动失败。
- **一键压缩凭据**：先备份，只保留每个 key 的最新一条（`compact-credentials`）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.3)

## v0.14.2 — 2026-10-30

- **桌面图标异常不再漏报**：插件包内置 Rust 引擎，Low 完整性标签可被正确读取并一键修复。
- **手动测试期间自动修复暂停**：`~/.dsh/dsh-doctor/autofix.pause` 存在时后台巡检暂停，删除后恢复。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.2)

## v0.14.1 — 2026-10-25

- **修复网页版已打开但工具提示逃生失败的问题**：`dsh.cmd` shim 截断了带 token 的输出，工具无法获取 token，因而判定启动失败。现在直接通过 `node` 启动 `bin.js`，获取 token 后再打开浏览器，页面不再报 `Failed to fetch`。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.1)

## v0.14.0 — 2026-10-25

- **发行下载精简为 3 个文件**：Windows 使用 `dsh-doctor.exe`，无 Node 时使用 `dsh-doctor-env-win-x64.zip`，Linux/macOS 使用 `dsh-doctor-unix.tar.gz`。`doctor-sys.exe`、`native.exe` 与插件 zip 不再作为下载项发布。
- npm 包首页重写：首屏说明「DSH 可用时安装插件」，次屏说明「DSH 无法启动时下载这 3 个文件」。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.0)

## v0.13.14 — 2026-10-25

- **权限过宽的旧会话可一键修复**：`danger-full-access` 会话现在提供一键修复，会将其改回 `workspace-write + ask`（先备份，跳过当前会话；当前会话需通过 `/permission` 自行切换）。
- **修复完成后按钮正常移除**：修复完成后卡片立即消失并强制重新检查，不会再出现提示修复完成但按钮仍存在的情况。
- **后台自动处理**：每 30 秒隔离 profile 中的宿主包副本，避免插件安装或升级导致 DSH 下次启动失败。
- **贡献者徽章**：README 顶部新增 Contributors 徽章，[CONTRIBUTORS.md](CONTRIBUTORS.md) 提供可复制的徽章 Markdown。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.14)

## v0.13.13 — 2026-10-25

- **修复逃生进程提前退出的问题**：此前误用 npm 的 `dsh.ps1` shim；现在优先使用同目录 `dsh.cmd`，并打印子进程输出。实测 `dsh.cmd web` 十几秒返回带 token 的 URL 并自动打开浏览器。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.13)

## v0.13.12 — 2026-10-25

- **修复启动网页版（逃生）超时的问题**：此前 EXE 使用不带 token 的地址轮询，`dsh web` 返回 401，EXE 等待 30 秒后报告失败，而网页实际已启动。现在从输出中提取带 token 的 URL 再打开，并加 `--no-open` 避免重复打开浏览器，轮询显示进度，失败时显示原因。
- **修复 v0.13.11 的 EXE 解析问题**（PS 续行符/空日志），两个 EXE 已重新编译并验证通过。已下载 0.13.11 EXE 的用户应更换为 0.13.12。
- 逃生流程兼容 npm 的 `.ps1` shim（此前报 `%1 不是有效的 Win32 应用程序`）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.12)

## v0.13.11 — 2026-10-25

- **打开面板不再自动执行检查**：直接显示上次结果与「上次体检时间」，选择「体检」后才执行扫描；无记录时提示执行体检。扫描超过 30 秒会明确报错，不再无限显示「正在体检」。
- 启动弹窗中的 `<插件>: import failed` 现在也可被识别（例如 `dsh-our-free-model` 自更新竞态）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.11)

## v0.13.10 — 2026-10-24

- **「重命名 DSH 家目录后可以启动」不再视为已修复**：新增检查 `stale-home-backup` 会找到被改名的旧 `~/.dsh`（包含会话、插件与设置，不应删除）；`storage-corrupt` 会报告 `storages` 下损坏的 JSON。
- 插件与 EXE 两侧均生效；配合 #20 条目，按「先定位 → 再拷回 → 最后清理」的顺序处理。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.10)

## v0.13.9 — 2026-10-24

- **启动前即可发现导致 host 无法启动的 MCP**：新增检查 `mcp-entry-broken` 会读取 profile 中注册的 stdio MCP server，入口文件不存在或 `node --check` 失败即报告高危；任一 MCP server 加载失败都会导致 DSH 启动后立即退出。
- 补充 #19 条目（含 `const server` 声明在 `if` 内、外部调用的作用域缺陷示例）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.9)

## v0.13.8 — 2026-10-24

- **DSH 启动崩溃可定位到具体插件**：新增检查 `plugin-boot-failure` 会读取崩溃日志，识别 `qq-bridge/index.js` 抛出的 `ReferenceError: server is not defined`，并提供恢复操作与修复方法。插件与 EXE 两侧均生效。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.8)

## v0.13.7 — 2026-10-24

- **新增原生 CLI（P1）**：`dsh-doctor-native.exe` 是纯 Rust 单文件二进制（无 PowerShell、无 Node、无第三方 crate），`scan` 覆盖 8 项检查，`fix` 支持桌面标签、宿主包副本与 patch 层恢复。Release 新增该资产。
- 此前未采用纯二进制的原因：检查逻辑分布在 PS（EXE）与 JS（插件）两侧，Rust 仅负责底层原语；P2 计划将剩余修复与会话扫描迁移至 Rust，并替换默认 EXE。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.7)

## v0.13.6 — 2026-10-24

- **EXE 侧同步**：上一版的新检查只加在插件（JS）侧，`dsh-doctor.exe`（PowerShell）没有；本版补充并重新构建 EXE，`dsh-doctor.exe scan` 现在也会直接报告 `[High] Sessions run with danger-full-access … 27`。
- 结构性注意事项：EXE 与插件使用两套检查表（PS / JS），新增检查需同时补充两侧。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.6)

## v0.13.5 — 2026-10-24

- **新增检查项 `permission-too-broad`**：列出所有启用 `danger-full-access`（叠加 `approval: never` 时风险更高）的会话；该权限下 DSH 可删除任意文件，且不进入回收站。本机实测 50 个会话中有 27 个为此配置。
- **新增 [docs/recovery.md](docs/recovery.md)**：文件被删除后的恢复顺序（先停止写入 → Git → 卷影/文件历史/网盘 → 回收站 → 恢复软件 → DSH 日志线索）与防复发清单。
- 修复 `bundle-version-skew` 在 CLI 下的误报（仅以 asar 读取到的准确版本作为基准）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.5)

## v0.13.4 — 2026-10-24

- **响应 DSH rc.3 更新**：将 rc.2 与 rc.3 的安装包拆开逐包比对（新增仅「界面自定义」一个包与 3 个新插槽，无删除，296 个包统一升版）。
- **新增检查项**：
  - `bundle-version-skew`：官方插件固定在旧版本（本机 `subagent-codex` / `subagent-claude-code` 仍为 rc.1），报告「插件仍在列表中但功能不工作」；
  - `runtime-metadata-stale`：`runtime.json` 版本未随桌面端更新（本机仍为 rc.2），报告此问题以避免版本判断错位。
- 审计工具：`tools/snapshot-asar.mjs` + `tools/diff-asar-snapshots.mjs`，后续更新可通过一条命令复现比对。
- **文档重整**：README 首屏改为「DSH 无法启动 → 下载独立工具包」，从 167 行精简至 70 行；安装细节移至 `docs/install.md`；`bugs/` 新增疑似未验证清单（12 条排查线索）。
- 同时将 `subagent-codex` / `subagent-claude-code` 从 rc.1 升级到 rc.3（升级会带回 `schemastery` 副本，本工具已即时修复）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.4)

## v0.13.3 — 2026-10-24

- **修复 DSH 更新后插件图标消失的问题**：并非 DSH 移除，而是发布 npm 时将包名改为 `dsh-doctor-plugin`，patch 行与客户端模块 id 仍使用旧名，浏览器侧因此静默不注册。相关标识已全部对齐并重新安装，图标与面板恢复。
- **新增检查项 `bundle-identity-drift`**：依赖名、包名、客户端模块 id 三者不一致时报告高危，此后再出现此类问题可直接检出。
- 已发布 npm：`dsh-doctor-plugin@0.13.3`（latest）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.3)

## v0.13.2 — 2026-10-24

- 已发布 npm：`dsh-doctor-plugin@0.13.2`（latest）。

- **修复评审提出的 14 项问题**：`set-integrity-label --recursive` 不再重复遍历整棵树（桌面数千文件时不再卡顿）；ACL 还原对 `D:...O:...` 的 SDDL 不再漏判；selftest 临时文件始终清理；差异报告补充 `requiredFiles` 检查；脱敏支持带空格的用户名；`.cmd` 引擎也可被桥接调用；版本号不再硬编码；CI 去掉重复的 Rust 构建。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.2)

## v0.13.1 — 2026-10-24

- **已上架 npm**：`dsh-doctor-plugin@0.13.1`（latest）。DSH「添加插件」对话框直接填写包名即可安装；命令行 `dsh plugin --profile <name> add dsh-doctor-plugin`；`npm install dsh-doctor-plugin` 同样可用。不要安装 `dsh-doctor`，该名称为第三方同名包。
- **修复上架前的打包缺陷**：npm 包遗漏 `lib/scan-worker.mjs`，从 npm 安装后插件会退回同步扫描并导致界面卡顿。现在 `npm pack` 包含 9 个文件，worker 已包含在包内。
- 旧 npm 账号（`jinchengszj`）被安全自动化临时冻结，与代码无关；发布使用新账号 `jinchengszj123`（安全密钥型 2FA）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.1)

## v0.13.0 — 2026-10-24

- **外部 AI 可直接调用底层原语**：MCP 新增 `doctor_sys` 工具，安全地代理 Rust 引擎的 15 个原语：读操作直通，写操作采用两段式确认（先获取计划，再携带一次性凭证执行），全程不提供 shell 通道。
- **插件包准备发布至 npm**（包名 `dsh-doctor-plugin`；npm 上的 `dsh-doctor` 为第三方同名包，不应安装）。发布后可在「添加插件」对话框直接填写包名安装；发布前的安装方式不变。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.0)

## v0.12.0 — 2026-10-24

- **Rust 引擎正式接入插件**：安装 `doctor-sys.exe` 并设置 `DSH_DOCTOR_SYS` 环境变量后，标签修复、ACL 读取与图标刷新均通过引擎执行，速度更快且不再启动 PowerShell 进程。未设置时保持原有行为，可随时回退。
- 守护脚本的通知同样改用引擎；修复 Low 标签判据；修复后执行 fail-closed 复检。
- 如需试用：下载 Release 中的 `doctor-sys.exe` 并放到固定目录，然后执行 `setx DSH_DOCTOR_SYS "C:\你的目录\doctor-sys.exe"`，重启 DSH 生效。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.12.0)

## v0.11.1 — 2026-10-24

- 审计 v0.11.0 后补充的修复：CI 补充 Rust 写原语冒烟（此前写原语无覆盖）；`doctor-sys/README` 说明哪些原语在 DSH 沙箱中会被拒绝，以及 `proc-kill-tree` 的误杀风险；逃生互斥锁不再将「锁创建失败」误报为「另一个窗口正在启动」。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.11.1)

## v0.11.0 — 2026-10-24

- **底层引擎实现**：设计文档中规划的 Rust 原语引擎 `doctor-sys.exe` 已实现：零第三方依赖、单文件，可直接执行检查与底层状态修复。插件与 EXE 后续将逐步迁移至该引擎。
- **修复录增加轮转**：超过 256 KB 自动轮转，面板中的历史记录保留。
- **互斥锁**：两个窗口同时选择「起网页版」时不再各自启动实例。
- 开发者：构建脚本在 Git Bash 下打包 Unix 包失败的问题已修复。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.11.0)

## v0.10.4 — 2026-10-24

- **安装步骤与界面一致**：对齐「添加插件」对话框的操作流程：解压插件包到固定目录 → 填写**绝对目录** → 保持默认安装源 → 安装；并说明对话框中的「插件在本机以你的权限运行」为所有插件的通用警告。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.10.4)

## v0.10.3 — 2026-10-24

- **安装文档按 DSH 实际机制重写**（来源：`@deepseek-ai/dsh-plugin-manager`）：桌面端在插件页添加，非桌面 profile 使用 `dsh plugin --profile <name> add`，会话内使用 `install_bundle`；并说明 `desktop` profile 由 Electron 独占，bundle 必须声明 `dsh.bundle.patch`。
- CONTRIBUTING 新增「把开发版装进 DSH 调试」（本地目录为 `link:` 语义，目录不可移动）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.10.3)

## v0.10.2 — 2026-10-24

- **新增「桌面端无法启动时的处理方式」说明**：DSH 完全无法启动时，插件不可用，但 `dsh-doctor.exe` 仍可运行：不依赖 DSH、Node 与网络，双击后可执行检查、修复图标与生成环境差异报告。
- **移除硬编码安装路径**：不再假设 DSH 安装在特定盘符，改为查询常见安装目录并从运行中的桌面端进程反查，任意盘符均可识别。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.10.2)

## v0.10.1 — 2026-10-24

- **报告自动脱敏**：所有对外报告（求助报告、环境差异报告、逃生交接）中的用户名、主机名、邮箱、用户主目录自动替换为 `user` / `<machine>` / `user@example.com`，目录结构保留。可直接提交 issue 或提供给 AI，无需手动修改。
- 「写文件失败」等提示文字同样脱敏，避免路径泄漏。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.10.1)

## v0.10.0 — 2026-10-24

- 新增**环境差异报告**：将本机 DSH 与标准基线逐项对比（工作区、profile 依赖、宿主包副本、桌面完整性、崩溃日志），差异与后端错误写入桌面上的一个 MD 文件，可直接用于提交 issue/PR。
- 三个入口均提供：插件页脚「环境差异报告」、`node dsh-doctor.mjs diff`、`dsh-doctor.exe diff`（无需 Node）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.10.0)

## v0.9.0 — 2026-10-24

- 检查移至后台线程，不再阻塞 DSH 界面（带缓存，面板可快速打开）。
- 自动巡检与手动修复增加互斥锁，避免相互覆盖。
- 新增**插件包** `dsh-doctor-plugin.zip`：解压安装，仓库移动后不受影响。
- 网页版逃生交接报告升级：问题清单已排序，可直接提供给 AI 继续处理。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.9.0)

## v0.8.1 — 2026-10-24

- 自查并修复 5 项隐患：发行包版本文件缺失、环境包 `.cmd` 带 BOM、自动巡检与 DSH 反复触发、僵尸进程可能被误杀、写探针残留临时文件。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.8.1)

## v0.8.0 — 2026-10-24

- 面板新增**检查更新**按钮，可直接打开下载页。
- 移除全部 emoji 图标，文档与输出更简洁。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.8.0)

## v0.7.0 — 2026-10-24

- **后台自动巡检**：桌面标签被 DSH 降级后，30 秒内自动恢复并刷新图标。
- **僵尸进程回收**：清理端口已失效但进程仍存在的残留实例。
- 对外文案调整为「底层运行时修复工具」。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.7.0)

## v0.6.3 — 2026-10-24

- 更新对外说明文案。
- 新增 [修复清单](docs/fixable.md)：按用户观察到的现象列出可修复项。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.6.3)

## v0.6.2 — 2026-10-24

- 修复 CI 发现的打包缺陷：发行包核心文件统一为 `.mjs`，避免被当作 CommonJS 加载。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.6.2)

## v0.6.1 — 2026-10-24

- 新增 **Windows 环境包**（自带 `node.exe`），无需预先安装 Node。
- 逃生流程提示更明确：等待上限 3 分钟，失败时说明原因，地址写入桌面。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.6.1)

## v0.6.0 — 2026-10-23

- 可直接生成**给 AI 的求助报告**（含提示词约束），支持复制与保存。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.6.0)

## v0.5.3 — 2026-10-23

- 补充检测盲区：检查工作区是否可写、DSH 是否能为其授权（`grantWrite` 类问题）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.5.3)

## v0.5.2 — 2026-10-23

- 插件图标统一为品牌 Logo；介绍文件精简。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.5.2)

## v0.5.1 — 2026-10-23

- 编译与测试全部迁移至云端：三系统冒烟、集成修复测试、30 次压力扫描。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.5.1)

## v0.5.0 — 2026-10-23

- 三平台发行包：Windows EXE、Linux sh、macOS command。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.5.0)

## v0.4.x — 2026-10-23

- v0.4.4 通知改由页面发出（来源显示为 DSH，不再为 PowerShell）。
- v0.4.3 逃生实例复用、带 token 打开、日志落盘。
- v0.4.2 结果提示改为页面内横幅，不遮挡窗口按钮。
- v0.4.1 网页版调整为最后手段，启动前生成桌面交接报告。
- v0.4.0 核心跨平台（Windows / macOS / Linux）。

## v0.3.0 — 2026-10-23

- 修复录、网页版逃生、常驻守护脚本、MCP 面、修复目录。

## v0.2.0 — 2026-10-23

- 社区检查包协议 v1（通过 JSON 新增检查）；工作区修复改走 DSH 自身服务。

## v0.1.0 — 2026-10-23

- 首版：检测器 + 一键修复 + 侧边栏面板。

---

## 更新方式

| 安装方式 | 更新方法 |
|---|---|
| 插件（zip 安装） | 下载新 `dsh-doctor-plugin.zip`，解压覆盖，重启 DSH |
| 插件（本仓库 link） | `git pull` 后重启 DSH |
| Windows EXE / 环境包 / Unix 包 | 下载新版本替换即可（无需卸载） |

面板右上角「检查更新」可直接查看是否有新版本并打开下载页。
