# 更新记录

> 每个版本一句话说清"给你带来了什么"。详细技术变更见 [CHANGELOG.md](CHANGELOG.md)，安装包见 [Releases](https://github.com/jincheng3870682453-hash/dsh-doctor/releases)。

## 怎么选入口

| 你的情况 | 用哪个 |
|---|---|
| DSH 正常，想平时体检 / 一键修 | **插件面板**（推荐，npm 包 `dsh-doctor-plugin`） |
| 没有 Node、没有命令行 | **`dsh-doctor.exe`**（自包含，双击即用） |
| DSH 桌面端已经彻底报废 | **`dsh-doctor.exe`**——不依赖 DSH、不依赖 Node、不联网，仍可体检 / 修图标 / 生成差异报告 |
| 想提交 issue / 找人帮忙 | 面板页脚「环境差异报告」或 `dsh-doctor.exe diff`，生成的 MD **已脱敏** |
| 连 Node 都没有（Linux/macOS 先装 Node） | Windows 用 `dsh-doctor-env-win-x64.zip`（自带 node.exe） |

## 装插件（四种方式）

1. **npm 包名（最快）**：应用内「添加插件」对话框直接填 `dsh-doctor-plugin`，或用 `dsh plugin --profile web add dsh-doctor-plugin`。别填 `dsh-doctor`（第三方同名包）。
2. **本地目录**：下载 `dsh-doctor-plugin.zip` 解压到固定目录，在「添加插件」对话框粘**绝对目录**。
3. **命令行（非桌面 profile）**：`dsh plugin --profile web add "D:\dsh-doctor-plugin"`，内部是 pnpm，包名 / 目录 / git / tarball 都行。
4. **会话里让 AI 装**：`plugin_manager` 的 `install_bundle`，`target` 填绝对目录或包名。

> 两个坑：① 桌面端的 `desktop` profile 由 Electron 应用独占，命令行会拒绝（`profile "desktop" is managed exclusively by the Electron application`）；② **别填本仓库 GitHub 地址**——bundle 在 `plugin/` 子目录，仓库根不是 package，会被判 `not-a-bundle`；要远程装先 `git clone`，再填 `...\dsh-doctor\plugin`。

---

## v0.14.14 — 2026-11-29

- **面板按 DSH 原生页面重做**：页头、分组、按钮、标签都对齐宿主样式；内容列不再贴边、页头与内容同宽，滚动后页头自动收窄。
- **修复录不再拉长页面**：默认折叠，点开才看，按天分组并限高滚动；每条显示成功/失败、时间和备份位置（可复制）。工具和环境同理。
- **修复结果留得住**：修完有一张「最近一次修复」卡片，成功/失败、完整原因、备份路径都在，失败还会自动展开修复录。
- **体检结果更好读**：概览卡先给「高危 / 提醒 / 可一键修复 / 上次体检时间」，问题行 hover 高亮、长说明可展开。
- **多了「一键修复全部」**：页头一键跑完所有可修项，实时显示进度、随时能取消，最后汇总成功几个、失败几个。
- **逃生不再误触**：点「起网页版」会原地变成「确认 / 取消」，不会因为顶部提示没看到又点一次。
- **检查结果按严重度分组**：「需要处理」里每条都有修复按钮，「提示」里每条可复制信息、生成求助报告；无法自动修复的项也会给出下一步动作。
- **说明文案改为官方口径**：检查项按「现象 → 影响 → 建议操作」重写，不再有口语化比喻。
- **更稳更省电**：面板挂了错误边界、请求带超时，侧边栏红点只读落盘结果，不再每 30 秒触发一次检查。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.14) · [npm](https://www.npmjs.com/package/dsh-doctor-plugin)

## v0.14.13 — 2026-11-22

- **修复不再「说成功但没验证」**：ACL 备份失败就停；改完读不回 SDDL 就回滚并写明 `ROLLBACK UNVERIFIED`。工作区注册表、凭据压缩、会话权限、patch 层恢复都改成原子写入 + 读回验证，失败逐项回滚；patch 恢复把「当前项」也纳入回滚，宿主包隔离按 profile 分目录保存，多 profile 不再互相覆盖。
- **发行的包统一验收**：新增 `tools/verify-release.mjs`——每个下载包解包、核对版本、核对内置 Rust 引擎与你构建的那份逐字节一致、真跑一次 `version`，最后生成 SHA-256 清单。以后下载包坏了会在发版前就被拦下，而不是等用户装完才炸。
- **修一个发行包漏文件**：环境包与 Unix tar 之前漏装检查包正则 worker，导致社区检查包的 `file-regex` 在发行版里静默失效（不报错、就是永远不匹配）。现在 worker 全部随包，验收会真跑一次。
- **Rust 引擎更守规矩**：退出码分档（0 成功 / 1 原语失败 / 2 参数解析失败），数字参数严格校验范围；`snapshot-restore` 先全量预检再逐条回滚，失败如实报告「逐条处理、非全事务」。
- **社区检查包的边界**：`file-regex` 在专用 worker 里最多跑 1 秒、超时即杀；加载时校验协议版本、字段长度、修复白名单与绝对路径，拒绝反向引用、后行断言与嵌套量词。
- **EXE / PowerShell 侧**：补上凭据版本、patch 层、PATH 死路径检查；报告与 JSON 输出全部脱敏；未知命令返回非零；`workspace-create` 保留为兼容别名。体检不会再被「内部探路失败」误判成失败（比如 PATH 里没有 `dsh`），退出码只反映体检本身的结果。
- **npm 说明**：`0.14.12` 因发布账号被 npm 安全自动化冻结未发 npm（GitHub Release 已先行），本版已补上——npm 用户拿到的其实是 v0.14.12 + v0.14.13 两版内容。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.13) · [npm](https://www.npmjs.com/package/dsh-doctor-plugin)

- **认出「项目目录被盖 Low 标签」**：这是桌面之外的 1 号坑——DSH 给工作区授沙箱权限时，把"向下写"的隔离手段盖在**你自己的项目目录**上。表现：会话里编译的 exe 一运行就写不了文件、安装器报拒绝访问、拖文件弹安全警告，而目录权限看起来完全正常。以前探不到，因为写权限探针探不出完整性标签（Medium 写 Low 是放行的）；现在直接读 SDDL 判。
- **一键修 `workspace-label`**：把工作区标签改回 Medium、摘掉拒绝项，能力 ACE 保留（沙箱写入不受影响）。注意官方确认这是有意设计且缓存跨会话复用——反复复发就把工作区移出注册表（`workspace-entry`）断根。
- 桌面图标修复（`desktop-label`）与工作区标签修复现在共用同一条「备份 → 改 → 复检」链路，行为完全一致。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.12)

## v0.14.11 — 2026-11-18

- **体检看版本不再瞎报**：EXE / CLI 现在自己解安装包里的 `app.asar` 拿准确桌面端版本（不再依赖经常不刷新的 `runtime.json`）。
- **兼容性判定与官方守卫对齐**：版本落后但官方兼容性守卫不会拦的，只报「落后」；真正会被跳过、功能整体消失的才报「会被守卫跳过」，并列出是哪个依赖不满足、怎么豁免。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.11)

## v0.14.10 — 2026-11-04

- **一键修复进菜单**：EXE、环境包、CLI 菜单的第 1 项都是「一键修复」——先体检，再自动修可安全修复的项（白图标、宿主包副本、patch 层、缺失的工作区目录、凭据压缩）。
- **危险操作仍然单独确认**：移除工作区、清理 cookie 不会混进一键修复。
- 命令行新增：`node tools/cli.mjs fix-all`。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.10)

## v0.14.9 — 2026-11-04

- **认出「插件 pending」导致的启动失败**：日志里出现 `xxx: pending (waiting for service: yyy)` 时直接报高危，告诉你缺哪个提供者插件、该装回还是该禁用依赖方。
- 不再只能靠启动对话框里的「禁用第三方插件」绕过。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.9)

## v0.14.8 — 2026-11-04

- **认出「工作区目录不存在」**：项目文件夹被改名/移动/删除后，会话报 `working-directory: directory does not exist`，现在体检能查出来。
- **一键补建空目录**：按 `workspace.json` 里登记的路径把目录建回来（项目内容需要自己放回）。
- **EXE 支持直接指定修复项**：`dsh-doctor.exe fix -Id <id>`，不用进菜单。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.8)

## v0.14.7 — 2026-11-01

- **修「已经修好了还亮红点」**：后台自动修复后立即作废上次体检缓存，面板马上反映真实状态。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.7)

## v0.14.6 — 2026-11-01

- **认出 Codex 沙箱锁死 profile 目录**：装插件报 `EPERM`、连管理员都删不掉时，体检会报 `profile-entry-locked`，并给出「卸载 Codex 沙箱 → 重启 → 管理员清理」的步骤。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.6)

## v0.14.5 — 2026-11-01

- **宿主包副本检测范围扩大**：新增 `dsh-settings`、`dsh-llm`、`dsh-credentials`、`dsh-session`，能查出并修复「Web RPC failed」这类由 `dsh-settings` 副本引起的启动问题。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.5)

## v0.14.4 — 2026-11-01

- **找到「用约 70 次后 DSH 永久打不开」的真正根因**：Electron cookie 每次启动多存一条，攒到约 70 条时请求头超限（HTTP 431），报 `Web authentication failed`。
- **新增 cookie 体积检查**：`> 64 KB` 高危、`> 32 KB` 提醒。
- **EXE 新增清理入口**：`dsh-doctor.exe clear-cookies`（v0.14.10 起菜单 `10`）；会先确认 DSH 已完全退出，再备份并删除 `Cookies` / `Cookies-journal`。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.4)

## v0.14.3 — 2026-10-31

- **新增登录凭据累积检查**：`~/.dsh/.credentials.yaml` 的 records 太多或出现重复 key 时，DSH 可能启动即失败。
- **一键压缩凭据**：先备份，只保留每个 key 的最新一条（`compact-credentials`）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.3)

## v0.14.2 — 2026-10-30

- **白图标不再漏报**：插件包里带上 Rust 引擎，Low 完整性标签能被正确读到并一键修复。
- **手动测试不再被守护抢修**：`~/.dsh/dsh-doctor/autofix.pause` 存在时后台巡检暂停；删掉即恢复。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.2)

## v0.14.1 — 2026-10-25

- **修「网页版打开了但医生提示逃生失败」**：`dsh.cmd` shim 吞掉了带 token 的输出，医生抓不到 token 就以为没起来。现在直接用 `node` 启动 `bin.js`，抓 token 再打开浏览器，页面不会再报 `Failed to fetch`。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.1)

## v0.14.0 — 2026-10-25

- **下载只认 3 个文件**：Windows 用 `dsh-doctor.exe`，没 Node 用 `dsh-doctor-env-win-x64.zip`，Linux/macOS 用 `dsh-doctor-unix.tar.gz`。`doctor-sys.exe` / `native.exe` / 插件 zip 不再作为下载项发布。
- npm 包首页重写：第一屏告诉你「DSH 还能用就装插件」，第二屏告诉你「起不来就下载这 3 个文件」。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.14.0)

## v0.13.14 — 2026-10-25

- **权限过宽的旧会话可一键修**：`danger-full-access` 会话现在有「一键修复」，会把它们改回 `workspace-write + ask`（先备份、跳过当前会话；当前会话用 `/permission` 自己切）。
- **修复按钮不再残留**：修复完成后卡片立即消失并强制重新体检，不会出现"提示修复完成但按钮还在"。
- **后台自动兜底**：每 30 秒顺带隔离 profile 里的宿主包副本，插件安装/升级后再也不会把 DSH 下次启动搞崩。
- **贡献者徽章**：README 顶部新增 Contributors 徽章，[CONTRIBUTORS.md](CONTRIBUTORS.md) 提供可复制的徽章 Markdown。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.14)

## v0.13.13 — 2026-10-25

- **修「逃生进程提前退出」**：之前误用 npm 的 `dsh.ps1` shim；现在优先用同目录 `dsh.cmd`，并打印子进程输出。实测 `dsh.cmd web` 十几秒返回带 token 的 URL 并自动打开浏览器。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.13)

## v0.13.12 — 2026-10-25

- **修「起网页版（逃生）卡飞」**：之前 EXE 用不带 token 的地址轮询，`dsh web` 回 401，EXE 白等 30 秒然后报失败——网页其实早起来了。现在从输出里取带 token 的 URL 再打开，加 `--no-open` 防双开浏览器，轮询有进度、失败会显示报错。
- **修 v0.13.11 的 EXE 解析问题**（PS 续行符/空日志），两个 EXE 重新编译并验证通过。如果下到了 0.13.11 的 EXE，请换 0.13.12。
- 逃生兼容 npm 的 .ps1 shim（之前报 %1 不是有效的 Win32 应用程序）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.12)

## v0.13.11 — 2026-10-25

- **打开面板不再自动体检**：直接显示上次结果和"上次体检时间"，点「体检」才扫描；没有记录会提示点体检。扫描超过 30 秒会明确报错，不再无限"正在体检"。
- 启动弹窗里的 `<插件>: import failed` 现在也能被医生点名（比如 `dsh-our-free-model` 自更新竞态）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.11)

## v0.13.10 — 2026-10-24

- **"把 DSH 家目录改名后能启动"不再等于修好**：新检查 `stale-home-backup` 会找到被改名的旧 `~/.dsh`（会话/插件/设置都在里面，先别删）；`storage-corrupt` 会报出 `storages` 下损坏的 JSON。
- 插件和 EXE 两侧都生效；配合 #20 踩雷条目，按"先定位 → 再拷回 → 最后清理"的顺序处理。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.10)

## v0.13.9 — 2026-10-24

- **启动前就能发现"拖垮 host 的 MCP"**：新检查 `mcp-entry-broken` 会读 profile 里注册的 stdio MCP server，入口文件不存在或 `node --check` 失败直接报高危——一个 MCP server 加载失败就会让 DSH 启动即退出。
- 补了 #19 踩雷条目（含 `const server` 声明在 `if` 里、外面调用的作用域 bug 示例）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.9)

## v0.13.8 — 2026-10-24

- **DSH 启动崩溃能定位到插件了**：新检查 `plugin-boot-failure` 会读崩溃日志，直接告诉你"是 `qq-bridge/index.js` 抛了 `ReferenceError: server is not defined`"，并给出恢复按钮和修法。插件和 EXE 两侧都生效。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.8)

## v0.13.7 — 2026-10-24

- **原生 CLI 来了（P1）**：`dsh-doctor-native.exe` 是纯 Rust 单文件二进制（无 PowerShell、无 Node、无第三方 crate），`scan` 覆盖 8 项检查、`fix` 支持桌面标签 / 宿主包副本 / patch 层恢复。Release 新增该资产。
- 为什么之前不是纯二进制：检查逻辑在 PS（EXE）和 JS（插件）两边，Rust 只管底层原语；P2 会把剩余修复和会话扫描迁进 Rust，然后替换默认 EXE。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.7)

## v0.13.6 — 2026-10-24

- **EXE 同步**：上一版的新检查只加在插件(JS)侧，`dsh-doctor.exe`（PowerShell）没有；本版补上并重打 EXE，`dsh-doctor.exe scan` 现在也会直接报 `[High] Sessions run with danger-full-access … 27`。
- 记下结构性注意点：EXE 与插件的检查表是两套（PS / JS），以后加检查两边都要加。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.6)

## v0.13.5 — 2026-10-24

- **新增体检项 `permission-too-broad`**：列出所有开着 `danger-full-access`（再叠加 `approval: never` 更糟）的会话——这种权限下 DSH 能删任意文件，而且**不进回收站**。本机实测 50 个会话里 27 个是这配置。
- **新增 [docs/recovery.md](docs/recovery.md)**：文件被删后的正确恢复顺序（先停手 → Git → 卷影/文件历史/网盘 → 回收站 → 恢复软件 → DSH 日志线索）+ 防复发清单。
- 修 `bundle-version-skew` 在 CLI 下的误报（只有 asar 读到的准确版本才作为基准）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.5)

## v0.13.4 — 2026-10-24

- **响应 DSH rc.3 更新**：把 rc.2 和 rc.3 的安装包都拆开逐包比对（新增只有「界面自定义」一个包 + 3 个新插槽，无删除，296 个包统一升版）。
- **新增体检项**：
  - `bundle-version-skew`：官方插件固定在旧版本（本机 `subagent-codex` / `subagent-claude-code` 还是 rc.1）→ 报"插件还在列表里但功能不工作"；
  - `runtime-metadata-stale`：`runtime.json` 版本没跟着桌面端更新（本机仍写 rc.2）→ 报出来，避免版本判断错位。
- 审计工具：`tools/snapshot-asar.mjs` + `tools/diff-asar-snapshots.mjs`，下次更新一条命令复现比对。
- **文档重整**：README 首屏改成「DSH 坏了 → 直接下急救包」，从 167 行压到 70 行；安装细节移到 `docs/install.md`；`bugs/` 新增「疑似未验证清单」（12 条排雷线索）。
- 顺手把 `subagent-codex` / `subagent-claude-code` 从 rc.1 升到 rc.3（升级会带回 `schemastery` 副本，医生已当场修掉）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.4)

## v0.13.3 — 2026-10-24

- **修「DSH 更新后插件图标没了」**：不是 DSH 挤掉的——我们上 npm 时把包名改成 `dsh-doctor-plugin`，但 patch 行和客户端模块 id 还是旧名，浏览器半边静默不注册。已全部对齐并重装，图标/面板恢复。
- **新增体检项 `bundle-identity-drift`**：依赖名、包名、客户端模块 id 三者不一致直接报高危，以后这类问题当场就能查出来。
- 已发布 npm：`dsh-doctor-plugin@0.13.3`（latest）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.3)

## v0.13.2 — 2026-10-24

- 已发布 npm：`dsh-doctor-plugin@0.13.2`（latest）。

- **修掉评审提的 14 条**：`set-integrity-label --recursive` 不再重复遍历整棵树（桌面几千文件不再卡）；ACL 还原对 `D:...O:...` 的 SDDL 不再漏判；selftest 临时文件一定清理；差异报告补上 `requiredFiles` 检查；脱敏支持带空格的用户名；`.cmd` 引擎也能被桥接调用；版本号不再硬编码；CI 去掉重复的 Rust 构建。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.2)

## v0.13.1 — 2026-10-24

- **已上架 npm**：`dsh-doctor-plugin@0.13.1`（latest）。DSH「添加插件」对话框直接填包名即可装；命令行 `dsh plugin --profile <name> add dsh-doctor-plugin`；`npm install dsh-doctor-plugin` 也行。别装 `dsh-doctor`——那是第三方的同名包。
- **修掉一个上架前必炸的打包 bug**：npm 包里漏了 `lib/scan-worker.mjs`，从 npm 装上后插件会退回同步扫描（卡界面）。现在 `npm pack` 9 个文件，worker 在包里。
- 旧 npm 账号（`jinchengszj`）被安全自动化临时冻结，与代码无关；发布用的新账号 `jinchengszj123`（安全密钥型 2FA）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.1)

## v0.13.0 — 2026-10-24

- **外部 AI 也能直接动底层了**：MCP 新增 `doctor_sys` 工具，安全地代理 Rust 引擎的 15 个原语——读操作直通，写操作两段式确认（先拿计划，再带一次性凭证执行），全程没有 shell 通道。
- **插件包准备上 npm**（包名 `dsh-doctor-plugin`；npm 上的 `dsh-doctor` 是别人的同名包，别装错）。上架后「添加插件」对话框直接填包名即装；上架前的安装方式不变。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.13.0)

## v0.12.0 — 2026-10-24

- **Rust 引擎正式接入插件**：装了 `doctor-sys.exe` 并设置 `DSH_DOCTOR_SYS` 环境变量后，标签修复、ACL 读取、图标刷新都走引擎——更快，也不再起 PowerShell 进程。不设置就是原来的行为，随时可以退回。
- 守护脚本的通知也换引擎；Low 标签判据修复；修复后 fail-closed 复检。
- 想尝鲜：下载 Release 里的 `doctor-sys.exe` 放到固定目录，然后 `setx DSH_DOCTOR_SYS "C:\你的目录\doctor-sys.exe"`，重启 DSH 生效。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.12.0)

## v0.11.1 — 2026-10-24

- 审计 v0.11.0 后补的洞：CI 补上 Rust 写原语冒烟（之前写原语零覆盖）；`doctor-sys/README` 写清哪些原语在 DSH 沙箱里会被拒、`proc-kill-tree` 的误杀风险；救援锁不再把"锁建不起来"误报成"另一个窗口在启动"。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.11.1)

## v0.11.0 — 2026-10-24

- **底层引擎「发扬光大」**：设计文档里规划的 Rust 原语引擎 `doctor-sys.exe` 真做出来了——零第三方依赖、单文件、双击就能体检/修底层状态。插件和 EXE 后续都会逐步改走它。
- **修复录不再无限长**：超过 256 KB 自动轮转，面板里的历史不丢。
- **两个窗口同时点「起网页版」不会各起一个实例了**（互斥锁）。
- 开发者：构建脚本在 Git Bash 下打 Unix 包失败的问题已修。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.11.0)

## v0.10.4 — 2026-10-24

- **安装步骤可直接照抄**：对齐真实「添加插件」对话框——解压插件包到固定目录 → 粘**绝对目录**进去 → 保持默认安装源 → 点安装；并说明对话框里那句「插件在本机以你的权限运行」是所有插件的通用警告。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.10.4)

## v0.10.3 — 2026-10-24

- **安装文档按 DSH 真实机制重写**（来源：`@deepseek-ai/dsh-plugin-manager`）：桌面端在插件页添加、非桌面 profile 用 `dsh plugin --profile <name> add`、会话里让 AI 用 `install_bundle`；说明 `desktop` profile 由 Electron 独占、bundle 必须声明 `dsh.bundle.patch`。
- CONTRIBUTING 新增「把开发版装进 DSH 调试」（本地目录 = `link:` 语义，目录别移动）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.10.3)

## v0.10.2 — 2026-10-24

- **新增「桌面端报废时怎么办」说明**：DSH 完全起不来时，插件用不了，但 `dsh-doctor.exe` 照常可用——不依赖 DSH、不依赖 Node、不联网，双击就能体检 / 修图标 / 生成环境差异报告。
- **去掉写死的安装路径**：不再假设 DSH 装在某个盘；改为查常见安装目录 + 从正在运行的桌面端进程反查，装在哪个盘都能识别。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.10.2)

## v0.10.1 — 2026-10-24

- **报告自动脱敏**：所有对外报告（求助报告、环境差异报告、逃生交接）里的用户名、主机名、邮箱、用户主目录自动替换成 `user` / `<machine>` / `user@example.com`，目录结构保留。可以直接提 issue、贴给 AI，不用手动改。
- 连"写文件失败"的提示文字也脱敏，避免顺手把路径漏出去。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.10.1)

## v0.10.0 — 2026-10-24

- 新增**环境差异报告**：把本机 DSH 和标准基线逐项对比（工作区、profile 依赖、宿主包副本、桌面完整性、崩溃日志），差异 + 后端报错写成一个 MD 到桌面，可直接提 issue/PR。
- 三个入口都有：插件页脚「环境差异报告」、`node dsh-doctor.mjs diff`、`dsh-doctor.exe diff`（不需要 Node）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.10.0)

## v0.9.0 — 2026-10-24

- 体检移到后台线程，不再卡 DSH 界面（有缓存，面板秒开）。
- 自动巡检与手动修复加互斥锁，不会互相覆盖。
- 新增**插件包** `dsh-doctor-plugin.zip`：解压安装，仓库挪动也不会坏。
- 网页版逃生交接报告升级：问题清单已排好序，直接丢给 AI 就能接着修。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.9.0)

## v0.8.1 — 2026-10-24

- 自查修掉 5 个隐患：发行包版本文件缺失、环境包 `.cmd` 带 BOM、自动巡检与 DSH 反复拉扯、僵尸进程可能误杀、写探针残留垃圾。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.8.1)

## v0.8.0 — 2026-10-24

- 面板新增**检查更新**按钮，可一键打开下载页。
- 去掉全部 emoji 图标，文档与输出更干净。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.8.0)

## v0.7.0 — 2026-10-24

- **后台自动巡检**：桌面标签被 DSH 偷偷降级，30 秒内自动拉回并刷新图标。
- **僵尸进程回收**：清理"端口已死、进程还挂"的残余实例。
- 文案升级为「底层运行时急救箱」。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.7.0)

## v0.6.3 — 2026-10-24

- 新标语：「只要是 DSH 引起的毛病，无论什么奇葩症状，我都能治好。」
- 新增 [修复清单](docs/fixable.md)：按"你看到的现象"列出能修什么。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.6.3)

## v0.6.2 — 2026-10-24

- 修掉 CI 抓到的打包 bug：发行包核心文件统一为 `.mjs`，避免被当成 CommonJS 加载。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.6.2)

## v0.6.1 — 2026-10-24

- 新增 **Windows 环境包**（自带 node.exe），连 Node 都没装也能用。
- 逃生反馈更明确：等 3 分钟、失败说清原因、地址写到桌面。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.6.1)

## v0.6.0 — 2026-10-23

- 一键生成**给 AI 的求助报告**（带提示词约束），复制或保存都行。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.6.0)

## v0.5.3 — 2026-10-23

- 补上盲区：检查工作区是否可写、DSH 是否能给它授权（`grantWrite` 那类问题）。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.5.3)

## v0.5.2 — 2026-10-23

- 插件图标统一成品牌 Logo；介绍文件大幅精简。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.5.2)

## v0.5.1 — 2026-10-23

- 编译与测试全部上云：三系统冒烟、集成修复测试、30 次压力扫描。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.5.1)

## v0.5.0 — 2026-10-23

- 三平台发行包：Windows EXE、Linux sh、macOS command。

[下载](https://github.com/jincheng3870682453-hash/dsh-doctor/releases/tag/v0.5.0)

## v0.4.x — 2026-10-23

- v0.4.4 通知改由页面发出（来源显示为 DSH，不再是 PowerShell）。
- v0.4.3 逃生实例复用、带 token 打开、日志落盘。
- v0.4.2 结果提示改为页面内横幅，不遮挡窗口按钮。
- v0.4.1 网页版改为"最后一招"，启动前生成桌面交接报告。
- v0.4.0 核心跨平台（Windows / macOS / Linux）。

## v0.3.0 — 2026-10-23

- 修复录、网页版逃生、常驻守护脚本、MCP 面、修复目录。

## v0.2.0 — 2026-10-23

- 社区检查包协议 v1（写 JSON 就能加检查）；工作区修复改走 DSH 自己的服务。

## v0.1.0 — 2026-10-23

- 首版：检测器 + 一键修复 + 侧边栏面板。

---

## 怎么更新

| 你的安装方式 | 更新方法 |
|---|---|
| 插件（zip 安装） | 下载新 `dsh-doctor-plugin.zip`，解压覆盖，重启 DSH |
| 插件（本仓库 link） | `git pull` 后重启 DSH |
| Windows EXE / 环境包 / Unix 包 | 下载新版本替换即可（无需卸载） |

面板右上角「检查更新」可以直接看有没有新版并打开下载页。
