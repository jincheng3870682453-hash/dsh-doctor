# DSH 桌面端故障清单

本文件收录已在本机确认的故障模式。每条给出：症状 → 根因 → 修复方法。
新增条目需附证据（命令及原始输出）。

---

## 一、沙箱权限类

### 1. 桌面图标全部显示为空白

**症状**：桌面上的快捷方式与文件夹图标全部变为空白，但"此电脑 / 回收站 / Edge"等系统项正常。删除图标缓存、执行 `ie4uinit -show`、重启计算机均无效。

**根因**：DSH 将桌面本身注册为工作区。每次供给沙箱写权限时，在 `C:\Users\<你>\Desktop` 上写入三项 ACL：

```
S-1-4-xxx:(OI)(CI)(W,D,DC)            ← 能力 ACE（放行写入）
Everyone:(CI)(DENY)(DC)               ← 拒绝删除
Mandatory Label\Low:(OI)(CI)(NW)      ←  元凶
```

Explorer 在 Low 完整性目录中无法读取图标，导致全部显示为空白。

**修复方法**：

```powershell
icacls "$env:USERPROFILE\Desktop" /setintegritylevel '(OI)(CI)Medium'
icacls "$env:USERPROFILE\Desktop" /remove:d '*S-1-1-0'
```

**注意**：修改标签**不影响**沙箱写入（写入由能力 ACE 控制）。

**该状态会复发**：下一次供给工作区时三项 ACL 会重新写入。彻底处理见第 2 条。

### 2. 图标变白反复复发

**根因**：`~/.dsh/storages/workspace.json` 中存在 `"C:\\Users\\<你>\\Desktop"` 这一条记录。

**修复方法**：将工作区改为桌面的**子目录**（如 `Desktop\项目名`）或其他磁盘；或直接删除该注册项（先备份 `workspace.json`）。

### 3. `SetNamedSecurityInfoW failed (Win32 5): grantWrite(...)`

**症状**：DSH 一打开终端即报此行，任何命令均无法执行。

**根因**：工作区目录的 DACL 不允许写入能力 ACE（目录权限被破坏，或继承了不合适的权限）。

**修复方法**：为当前用户在该目录补 `完全控制`（含 `WRITE_DAC` / `WRITE_OWNER`），然后重试原操作。

### 4. 子目录无法写入

**根因**：子目录继承了父目录写入的 `Low` 标签或 `Everyone` 拒绝项。

**修复方法**：对具体子目录单独执行 `icacls /setintegritylevel ... Medium`，并检查是否仍存在继承的拒绝项。

---

## 二、插件与 profile 类

### 5. `Cannot read properties of undefined (reading 'prepare')`

**症状**：每轮对话均失败，报出该错误。

**根因**：同一进程中混入第二份 `@deepseek-ai/dsh-tools`。两份包的 `Symbol("@deepseek-ai/dsh-tools.scheduler")` 不是同一符号，取值为 `undefined`。

**常见触发**：某个插件将宿主包（`@deepseek-ai/dsh-tools`、`dsh-skill`、`schemastery`、`dsh-settings` 等）写入自身 `dependencies`，pnpm 会在 profile 中安装一份**真实副本**。

**修复方法**：

```powershell
Get-ChildItem "$env:USERPROFILE\.dsh\profiles" -Recurse -Directory -Filter '@deepseek-ai' -Depth 4 |
  Where-Object { $_.FullName -notmatch 'stale' }
```

若存在输出，将该 `@deepseek-ai` 目录改名隔离（追加 `.stale-<时间戳>` 后缀），然后重启桌面端。

### 6. profile 中的 `@deepseek-ai` 是指向另一套运行时的链接

**根因**：profile 的 junction 链指向了另一个版本的 DSH。

**修复方法**：删除该链接，由运行时自行提供宿主包。

### 7. 插件清单将宿主包写入 `dependencies`

**根因**：与第 5 条同源。**根治需联系插件作者**，将三个包改为 `peerDependencies`。

**自查**：逐个检查插件 `package.json` 的 `dependencies` 是否包含 `@deepseek-ai/*`。

---

### 17. 权限范围过大导致 DSH 删除文件

**症状**：DSH 执行任务后删除了项目或家目录中的部分文件，且回收站中不存在。

**根因**：会话权限为 `danger-full-access` + 审批 `never`，模型可对整台机器执行任意命令；删除操作经由 `Remove-Item` / `unlink`，**不进入回收站**。

**检查方法**：本工具的 `permission-too-broad`（v0.13.5）；或查看 `~/.dsh/storages/session_projcache.json` 中每个会话的 `permissions`。

**恢复方法**：Git 仓库先执行 `git restore`；其次使用卷影副本 / 文件历史 / 网盘版本历史；最后才使用数据恢复软件。完整顺序见 [recovery.md](recovery.md)。

**预防措施**：通过 `/permission` 切换为 `workspace-write` + `ask`；工作区单独建目录，不要选择家目录 / 桌面 / 盘根。

### 18. 第三方插件在启动时崩溃：`ReferenceError: server is not defined`

**症状**：DSH 提示「应用无法启动或已意外停止」，错误中包含 `file:///.../<插件>/xxx.js` 与 `ReferenceError`；退出后重新启动仍复现。

**根因**：某个第三方或本地插件在模块加载阶段（top-level）抛出未捕获异常。典型情况为引用未声明的变量，例如调用 `server.listen(...)` 但缺少 `const server = ...` 声明；ESM 为严格模式，直接抛出 `ReferenceError`，DSH 宿主随之无法启动。

**检查方式**：v0.13.8 起 `plugin-boot-failure` 检查会从 crash 日志中提取插件路径与错误原文，直接定位到文件。

**恢复方法**：
1. 在启动失败对话框中选择 **「禁用第三方插件、备份 profile patch 并重启」**（DSH 自带的安全模式）；
2. 按日志中的路径找到该插件（例如 `...\default-workspace\qq-bridge\index.js`），补上变量声明 / 更新插件 / 移除插件；
3. 再次重启桌面端。

**注意**：该问题不属于 DSH 本体缺陷，重装 DSH 无效。

### 19. 单个 MCP server 加载失败导致整个 DSH host 退出

**症状**：桌面端反复提示「应用无法启动或已意外停止」，日志中同一文件的行号不断变化（1113 → 1123 → 1131），表现为反复崩溃；重装 DSH 无效。

**根因**：`~\.dsh\profiles\<profile>\cordis.patch.yml` 中注册了 stdio MCP server（`@deepseek-ai/dsh-mcp-client`）。**任一 MCP server 加载失败都会导致 host 直接退出**。典型原因为入口 JS 的作用域缺陷：
```js
if (something) { const server = createServer() }  // 声明在 if 里
server.connect()                                    // 在 if 外调用 → ReferenceError: server is not defined
```
行号变化的原因是 shell 重启后重写了 patch 与文件，每次位置不同。

**检查方式**：
- `plugin-boot-failure`：从 crash 日志提取 `ReferenceError` 与插件文件路径；
- `mcp-entry-broken`（v0.13.9）：启动前静态体检 profile 中注册的每个 MCP 入口，文件不存在或 `node --check` 失败时直接报告。

**恢复方法**：
1. 在启动失败对话框中选择「禁用第三方插件、备份 profile patch 并重启」；
2. 修复入口 JS（将声明移到 `if` 外，或先以 `let server` 声明），或从 `cordis.patch.yml` 中删除该 MCP 行；
3. 重启桌面端。

### 20. DSH 无法启动，重命名 `~/.dsh` 后可启动

**症状**：桌面端启动即失败或崩溃；将 DSH 家目录（`~/.dsh`，名称以点开头）重命名为 `~/.dsh.bak` 一类名称后再次启动，DSH 新建一份干净配置后即可使用。

**结论**：故障状态位于**家目录中**（profile patch、插件 / MCP 注册、storages 缓存、credentials、会话），并非安装文件损坏。重命名相当于绕过损坏状态并使用新配置；旧会话、插件与设置仍保存在被重命名的目录中，只是暂时脱离当前环境。

**风险**：表面上问题已解决，实际是将数据隔离在旧目录；继续使用新目录会生成新会话，旧数据逐渐脱离当前环境。

**正确处理方式**：
1. 不要删除重命名后的旧目录；
2. 使用本工具体检：`stale-home-backup`（发现被重命名的旧家目录）、`storage-corrupt`（storages 下 JSON 损坏）、`patch-layer-missing`、`mcp-entry-broken`、`profile-host-duplicate`，逐项定位；
3. 需要旧会话或插件时从旧目录拷回（先备份新目录再拷）；
4. 确认不再需要后再清理旧目录。

### 21. 每次启动新增一条登录 cookie，约 70 次后 DSH 永久无法启动

**症状**：使用约一个月、启动约 70 次后，DSH 报 `Web authentication failed` / 应用无法启动；重装无效。

**根因**：桌面端每次启动更换 Web 端口，Electron cookie 库中随之新增一条 host 登录 cookie（`%APPDATA%\@deepseek-ai\dsh-desktop\Network\Cookies`），旧条目未被清理；约 70 条时请求头超限（HTTP 431），导致鉴权失败。

**检查方式**：`electron-cookie-bloat`（v0.14.4）：cookie 库 > 64 KB 为高危、> 32 KB 为提醒。

**恢复方法**：
1. 完全退出 DSH；
2. 备份并删除 `Network\Cookies` 与 `Network\Cookies-journal`（会重建，需要重新登录）；
3. 或使用 EXE：菜单 `10` / `dsh-doctor.exe clear-cookies`（自动备份）；
4. 预防：每 1~2 个月清理一次。

### 22. 插件安装报 EPERM：profile 目录被 Codex 沙箱锁定

**症状**：安装插件时报 `EPERM: operation not permitted, open ...node_modules\<插件>\package.json`；目录在资源管理器中可见但无法打开，管理员 / SYSTEM 也报 Access denied。

**根因**：Codex（ChatGPT 桌面版 MSIX）的 AppContainer + `bindflt` 沙箱将 `~/.dsh/profiles/...` 映射进沙箱，进程退出后 bind 映射残留，目录被内核锁定；pnpm 读取 `package.json` 时报 EPERM。

**检查方式**：`profile-entry-locked`（v0.14.6）：扫描 profile 的 `node_modules` 顶层，`EACCES` / `EPERM` 直接判定为高危。

**恢复方法**：
1. 卸载 Codex：`Get-AppxPackage OpenAI.Codex | Remove-AppxPackage`；
2. 以管理员身份停用 `CodexSandboxService.OpenAI.Codex`；
3. **重启计算机**（bindflt 仅在重启后释放）；
4. 以管理员身份执行 `takeown /f <目录> /r /d y` → `icacls <目录> /reset /t /c` → `rmdir /s /q <目录>`；
5. 重新启动 DSH 并重装插件。

### 23. 工作区目录被删除 / 重命名，会话报 working-directory 不存在

**症状**：会话本轮运行失败：`working-directory: directory does not exist: "D:\APP\dsh\project"`；切换模型、重新打开均无效。

**根因**：`~/.dsh/storages/workspace.json` 仍登记该工作区路径，但磁盘目录已被删除 / 重命名 / 移动。

**检查方式**：`workspace-missing`（v0.14.8）：扫描 `tables.workspaces.*.path`，路径不存在时直接判定为高危。

**恢复方法**：
1. 面板一键修复 `create-workspace-dir`：按原路径重建空目录；
2. 若项目已被移动：将内容移回原路径，或将工作区重新指向新目录；
3. 确认废弃：删除 workspace.json 中的对应记录。

### 24. 插件 pending 等待缺失服务导致启动失败

**症状**：启动失败：`web boot: 1 entry did not activate`，`<插件>: pending (waiting for service: <服务>)`。

**根因**：提供该服务的插件未安装、被禁用或目录被误删，依赖方持续处于 pending 状态，宿主无法启动。

**检查方式**：`plugin-service-pending`（v0.14.9）：扫描 crash 日志中的 pending 行，直接判定为高危。

**恢复方法**：
1. 安装或启用提供该服务的插件；
2. 或在启动对话框中选择「禁用第三方插件、备份 profile patch 并重启」，再禁用依赖方；
3. 若插件目录被误删，可从插件市场重装（会话数据独立，不受影响）。

### 25. 工作区被写入 Low 完整性标签：编译产物 / 安装器 / 拖放均受影响

**症状**：项目目录权限正常且 DSH 可写入，但存在以下现象：会话中编译出的 exe 运行后无法写入文件；安装器（NSIS 等）向项目目录展开时报拒绝访问；从资源管理器将文件拖出目录时触发安全警告。

**根因**：与第 1 条同源，但受影响对象是用户的项目目录而非桌面。DSH 的隔离机制为"降低目标完整性级别 + 通过能力 SID 控制写入"，并直接施加于工作区目录。工作区本应是沙箱边界，实际却是用户的生产目录。该隔离以"目录属于沙箱内部"为前提，但其效果超出了该前提：

```
S-1-4-xxx:(OI)(CI)(W,D,DC)        能力 ACE（DSH 的写入靠它）
Mandatory Label\Low:(OI)(CI)(NW)  目录被标成不可信位置
```

目录中的程序继承 Low 标签，其所有写入均为"向上写"，因此全部被拒绝。

**写探针无法检测的原因**：`workspace-not-writable` 使用 Medium 完整性的进程真实写入一个临时文件，而 Medium 写 Low 会被**放行**（完整性模型只拦截向上写）。因此该问题只能通过读取 SDDL 判定（`workspace-low-label`，v0.14.12）。

**修复方法**：

```powershell
icacls "<工作区目录>" /setintegritylevel '(OI)(CI)Medium'
icacls "<工作区目录>" /remove:d '*S-1-1-0'
```

不要修改能力 ACE，沙箱写入依赖它。本工具 `fix -Id workspace-label`（v0.14.12）会先备份再修改，并在修改后复检。

**彻底处理**：官方已确认该行为是有意设计（权限修改作为跨会话复用的缓存，dispose 时不撤销，以节省一次全树递归）。因此 DSH 运行期间，每次向该工作区供给权限都可能重新写入。若反复复发，可将工作区迁移到沙箱外的普通目录，或在每次供给后执行一次体检。

### 26. 配置被批量清空：预设、provider、MCP 一起消失

**症状**：开会话报 `RemoteError: Unknown agent preset: omni`；本地模型 provider 消失；MCP 全部失效。

**根因**：排障过程中点过「强制关闭所有插件」，该动作整体重写 `cordis.patch.yml` 与 `package.json`（668 行 / 32035 字节 → 22 行 / 661 字节，bundles 21 → 3），留下一份「看起来合法」的精简配置。会话里存的预设 id 还在，注册表里已经没有了。

**修复方法**：从 doctor 快照恢复（面板「工具 → 恢复最近快照」，或 v0.16.0 的 `profile-config-wiped` 检查一键恢复）；恢复后若插件实体缺失，执行 `pnpm install --no-frozen-lockfile` 重装。

### 27. 第三方插件的刷新循环：宿主吃满一个核，界面整体卡死

**症状**：窗口还在，但整个界面无响应；宿主进程稳定占满一个 CPU 核（采样 `+4.06s / 4s`）。

**根因**：插件把缓存变量声明成没有初始值的 `let`，比较永远不成立，于是每次都判定「需要刷新」；`refresh` 触发 `emitTopology` 又绕回来重新比对，形成死循环。已确认案例：`dsh-our-free-model` 的 `nativeModelTraeMaxContext`（本机没有 TRAE 账号，缓存永远是 `undefined`）。

**定位**：宿主开着 CDP 调试口（启动日志会打印 devtools URL），可直接对宿主 V8 做 CPU 采样定位调用栈。

**修复方法**：改插件源码并提交上游（补丁打在 `node_modules` 里，重装即被覆盖）。doctor v0.16.0 的 `known-plugin-loop` 按源码指纹直接认出来，`host-cpu-saturated` 负责指出占满一个核的进程。

## 三、会话格式类

### 16. 插件仍在列表中但功能不可用（插件版本与运行时不一致）

**症状**：升级 DSH 桌面端后，某个官方插件仍显示"已启用"，但其提供的功能不再可用；插件列表中可能带有 `incompatible-version`。

**根因**：profile 将 `@deepseek-ai/*` 插件固定在旧版本（如 `0.2.1-rc.1`），而运行时已升级到 `0.2.1-rc.3`；兼容性守卫拒绝加载版本不符的插件。

**修复方法**：将该插件升级到与运行时一致的版本（通过 `plugin_manager` 安装新版本），或先禁用 / 移除该插件。

**自查**：`bundle-version-skew` 检查（v0.13.4 起，v0.14.11 重写判定）会直接列出不一致的插件。注意守卫**并非**比较版本号是否相等：它读取插件清单的 `engines.dsh`（没有则读取 `@deepseek-ai/dsh-*` 的 peerDependencies 范围）。范围仍满足的仅属于「落后但兼容」，不会被拦截；实际不满足时整个 bundle 层会被 `skippedBundles` 跳过，相关功能全部不可用。版本判断不要以 `~/.dsh/dsh-runtimes` 的 `runtime.json` 为基准，桌面端更新后该文件经常不刷新；本工具自 v0.14.11 起自行解析安装包中的 `app.asar`。

### 15. 修改 npm 包名后，侧边栏图标与面板消失

**症状**：宿主功能正常（`/dsh-doctor/status` 正常、体检可执行），但侧边栏图标与面板不显示；插件列表中 bundle 仍显示已启用且无报错。

**根因**：DSH 使用**包名**标识浏览器模块（`client-modules`：manifest package name identifies the browser module）。如果仅修改 `package.json` 的 `name`（例如为发布 npm 从 `dsh-doctor` 改为 `dsh-doctor-plugin`），而 `cordis.patch.yml` 的 `name` 与 `client.js` 中 `window.__ModuleLoader__.load({ id })` 仍为旧名，则客户端部分会**静默不注册**：宿主部分不受影响，表现为插件仍存在但图标消失。

**修复方法**：

1. `cordis.patch.yml`：将 `id` 与 `name` 改为当前包名；
2. `lib/client.js`：`window.__ModuleLoader__.load({ id: '<当前包名>' })`；
3. 重装 bundle（先移除旧版本，再安装新目录 / 包名）；
4. 验证：客户端 Slots 中 `sidebar.panellist` 与 `main` 均应出现当前包名对应的 id。

**自查**：`npm pkg get name`、patch 行与 client id 三者必须一致。

### 8. `format v4 message requires a producer-owned source kind`

**症状**：每轮对话均失败，新建会话同样失败。

**根因**：某个插件向会话注入消息时使用了旧写法：

```js
source: { kind: "plugin", plugin: "xxx", form: "instructions" }
```

v4 明确拒收 `kind: "plugin"`，要求使用 producer-owned 的 kind（如 `skill-catalog`、`compact-checkpoint`）。插件在每个 step 注入一条，导致每轮对话失败。

**区分方式**：

- **新建会话同样失败**：插件在**实时注入**旧写法（需修改插件代码）；
- **仅打开旧会话时失败**：旧**数据**中包含旧写法（需修改会话文件）。

**修复方法**：将插件中的 `kind: "plugin"` 改为该插件自己的 producer-owned kind，然后重启桌面端。

### 9. 旧会话永久无法打开

**根因**：v3→v4 迁移表仅收录了 5 个插件 id（`compact`、`tools-ptc`、`dsh-compaction-basic`、`@deepseek-ai/dsh-system-prompt` 等），而旧会话中实际出现过 12 个，未收录的包括：`tool-jobs`、`dsh-session-title-llm`、`user-approval`、`tool-goal`、`repeat-tool-reminder`、`cordis-host-runner`、`model-selection`。迁移直接抛出错误。

**修复方法**：将旧会话文件中的 `{"kind":"plugin","plugin":"<id>"}` 改写为合法的 producer-owned kind，逐行进行 JSON 校验，修改前备份。

---

## 四、部署环境类

### 10. `DesktopHostFatalError: dsh: startup failed: 1 required plugin did not activate`

**根因**：profile 中某个插件激活失败，或 `credentials.yaml` 版本不匹配导致 host 无法启动。

**修复方法**：查看 `%APPDATA%\@deepseek-ai\dsh-desktop\logs\crash-*-host.log` 的第一条错误；先隔离最近安装的插件，然后重启。

### 11. renderer 崩溃且日志无调用栈

**症状**：`crash-*-renderer.log` 仅有一行 crashed。

**现状**：属于上游日志缺口，只能依据**时间关联**（崩溃时刻前后安装或修改的内容）定位。DSH Doctor 的 `scan` 会列出崩溃日志。

### 12. 多套 DSH 安装共存 / `dsh` 命令指向失效路径 / 桌面端 profile 被 Electron 独占

**症状**：`--dump-config` 报 `profile "desktop" is managed exclusively by the Electron application`；或 CLI 与桌面端版本不一致。

**修复方法**：确认正在使用的运行时，不要混用两套运行时；版本对齐后再排查。

---

### 28. 本地模型服务没在跑 / 推理档位不被本地模板支持

**症状 A**：请求一直 503，卡在 `Loading model`。

**症状 B**：每一轮都 400：`reasoning_effort ['max'] is not supported by the chat template, supported levels: low,high,xhigh`。

**根因 A**：provider 指向 `http://127.0.0.1:8080/v1`，但 llama-server 没启动，端口没人监听；DSH 只把上游连接失败翻译成 503，提示里不说是哪个端口。

**根因 B**：本地 llama.cpp 的 chat template 只认 `low` / `high` / `xhigh`，profile 里却把 UI 上的 Max 映射成 `max`。**云端接口支持 max**（NVIDIA NIM 实测 `max` / `xhigh` / `high` 全部 200），所以不能一刀切禁用 `max`。

**修复方法**：A：先把本地模型服务起起来。B：把映射改成 `max: xhigh`（UI 仍显示 Max，实际发 xhigh），默认模型的 `reasoningEffort: max` 一并改；doctor v0.16.0 的 `reasoning-effort-unsupported` 只查回环 provider，云端配置不受影响。

## 五、桌面图标闪烁 / 抖动

与图标变白具有相同根因：**桌面被注册为工作区**。区别仅在症状表现：变白源于权限（Low 标签），闪烁源于重绘。

**机制**：桌面目录中一旦发生创建、删除或重命名，explorer 会重绘**整个桌面图标列表**。因此表现为全部图标同时闪烁，而非单个图标异常。

**两条排查路径**（先确认属于哪一条，避免误修）：

| 判据 | 结论 | 处置 |
| --- | --- | --- |
| 监视桌面有文件事件（尤其是每隔数秒一次） | 有程序在反复写入桌面 | 定位该程序；若为 DSH 会话，关闭该会话或更换工作区 |
| 监视 2 分钟无文件事件 | 非文件写入 | 转向 explorer 重绘 / 显示层（见下文） |

**存在文件事件时**：常见原因为某个 DSH 会话的工作区为 `C:\Users\<你>\Desktop`，每写入一个临时脚本、日志或 `__pycache__`，桌面即闪烁一次，且产物会保留在桌面上（`_recover_*.mjs`、`_session_dump.jsonl` 等）。

**无文件事件时**，按成本由低到高排查：

1. 干净启动二分排查（禁用全部自启动项后重启）：OneDrive 角标、Adobe CC、网盘、输入法与反作弊托盘为常见来源；
2. 重置图标布局与缓存：`reg delete "HKCU\Software\Microsoft\Windows\Shell\Bags" /f`、`BagMRU`、`taskkill explorer`、删除 `iconcache*` / `thumbcache*`；
3. 显示层：MPO 抽帧（`HKLM\SOFTWARE\Microsoft\Windows\Dwm\OverlayTestMode = 5`）、HDR、刷新率、G-SYNC。

**彻底处理**：不要将桌面 / 下载 / 文档目录设为 AI 会话的工作区；这些目录由 explorer 实时渲染，任何写入都会引发闪烁。

## 六、启动崩溃类

### 14. 桌面端无法启动：`Plugin @deepseek-ai/dsh-tools@x is incompatible with dsh y`

**症状**：双击图标无响应或启动后立即退出；日志为 `DesktopHostFatalError: dsh: startup failed: 1 required plugin did not activate`；使用桌面端自带 CLI 复现可看到更明确的错误信息：

```
dsh: disabling profile plugin row "tools":
Plugin @deepseek-ai/dsh-tools@0.2.0-rc.2 is incompatible with dsh 0.2.1-rc.1
→ agent-loop(required) 等 8 个插件永远等不到 tools 服务 → 启动致命失败
```

**根因**：profile 的 `node_modules` 中被 pnpm（`nodeLinker: hoisted`）平铺了**旧版本**宿主包（`dsh-tools` / `dsh-skill` / `dsh-util-values`）。来源是某个旧插件将 `@deepseek-ai/dsh-tools@<旧版本>` 写入 `dependencies`。运行时版本比它新，兼容性守卫禁用 `tools` 行，依赖它的 required 插件始终无法激活，最终导致整个 host 无法启动。

**与第 5 条的区别**（同一机制的两种表现，需区分）：

| 报错 | 副本情况 |
| --- | --- |
| `reading 'prepare'` | **同版本两份**副本，`Symbol()` 各生成一个 |
| `is incompatible with dsh` | **一旧一新**，旧副本被兼容性守卫禁用 |

**修复方法**：

1. 将过期包**移动**（不要删除）到 `profiles\<名>\.stale-backup-<时间戳>\`；
2. 从 profile 的 `package.json` 中移除该旧插件（否则下次安装插件时 pnpm 会再次引入旧包）；
3. 使用**桌面端自带的运行时** + profile 副本验证：stderr 无告警即成功。

**副作用提示**：桌面端崩溃自修复可能清空 `cordis.patch.yml` 的 patch 层（主题、provider、MCP 全部丢失），原文件通常保留 `.bak-<ms>`；恢复时需删除对应旧插件行。若新插件仅写入 `dependencies` 而未列入 `dsh.profile.bundles`，则处于已安装但未启用状态。

### 29. 条目指向本机不存在的包：启动审计失败，宿主 exit 1

**症状**：桌面版双击即退，进程不驻留。日志：

```text
Error: dsh desktop host exited with 1: dsh: warning: 1 entry did not activate
cua-macos (@deepseek-ai/dsh-cua-macos): failed to import:
  ModuleNotFoundError: Cannot find package '@deepseek-ai/dsh-cua-macos'
```

**根因**：`cordis.patch.yml` 里留着别的平台专属条目（这里是 macOS 专属的 cua），本机根本没有这个包，启动审计判定该条目未激活，宿主随即 `exit 1`，桌面版跟着崩溃。

**判据陷阱**：patch 层里的 `name` 是 bundle 标识，**不等于**磁盘上的物理包名——`@deepseek-ai/dsh-cua` 同样不在宿主 `app.asar` 的 `node_modules` 里，却能正常加载。因此「这个包名在不在 node_modules」不是判据，可靠判据是「宿主这一版到底带没带这个包」。

**修复方法**：v0.16.0 的 `profile-entry-unresolvable` 会主动核对宿主包集合并给出证据，可一键把该条目标记为 `disabled`（备份 → 只改这一处 → 逐字复检 → 失败按原字节回滚）。禁用优于删除：条目还在，随时能改回来。

## 七、方法论

### 特征报错与根因对照

| 报错原文 | 对应条目 |
| --- | --- |
| `reading 'prepare'` | 第 5 条（第二份宿主包） |
| `is incompatible with dsh` | 第 14 条（profile 中宿主包版本比运行时旧） |
| `producer-owned source kind` | 第 8 条（插件旧写法） |
| `SetNamedSecurityInfoW failed ... grantWrite` | 第 3 条（目录权限） |
| `DesktopHostFatalError` | 第 10 条（插件未激活 / credentials） |

### 固定流程

1. **先取证，再操作**：任何关于本机状态的结论均需附命令及原始输出。
2. **备份 → 最小改动 → 立刻验证 → 可回滚**。
3. **破坏性动作默认拒绝**：修改权限、删除会话、重启服务在缺少现场证据时不予执行。
4. **一次只修改一个变量**，修改后立即验证。
5. **优先判断是否为同一进程混入第二份宿主包或旧写法**，该判据可覆盖多数故障。
