# 修复范围 · 修复清单

> 本工具可处理由 DSH 引起的环境故障，具体范围见下表。
>
> 本表按"用户可见现象"排列。[可修] = 本工具支持一键修复；[只查] = 仅检测并给出后续操作建议（自动修改风险过高）。

---

<a id="auto-guard"></a>
## 图标变白修复后被 DSH 重新覆盖

- **现象**：手动修复后，经过一段时间或切换会话，图标再次显示为空白。
- **根因**：DSH 每次供给桌面工作区都会重新写入低完整性标签与拒绝项。
- **本工具**：[可修] **后台自动巡检**：每 30 秒检查一次标签，一旦被降级立即重置，并通知外壳重新获取图标（不重启资源管理器、不闪烁）；每次动作均记入修复记录（`auto-desktop-label`）。如需关闭：`DSH_DOCTOR_AUTOFIX=0`。

<a id="zombie"></a>
## 屏幕持续闪烁、后台存在僵尸 DSH 进程

- **现象**：屏幕反复闪烁，任务管理器中存在多个 dsh/node 进程，但对应端口已无监听。
- **根因**：逃生实例被终止，或启动过程被沙箱中断后，进程仍然存在但端口已失效；部分客户端会反复重连，表现为持续重新加载。
- **本工具**：[可修] **回收僵尸进程**：仅清理"命令行包含 dsh + web + --port，且该端口已无监听"的进程，正在使用的实例不受影响。

<a id="shell-refresh"></a>
## 标签已修复，图标仍显示空白

- **根因**：Explorer 仍持有旧的图标句柄。
- **本工具**：[可修] 修复标签后自动通过 `SHChangeNotify` 通知外壳重新获取图标；也可单独执行 `refresh-shell`。

---

<a id="icon-white"></a>
## 桌面图标全部显示为空白

- **现象**：桌面上所有快捷方式与文件夹显示为白色空白图标，但"此电脑 / 回收站"正常。
- **根因**：DSH 将桌面注册为工作区，每次授予沙箱权限都会为桌面写入「低完整性标签 + 拒绝项」，导致 Explorer 无法读取图标。
- **本工具**：[可修] 一键将标签改回 Medium、移除拒绝项（保留写入能力）；并提示将工作区从注册表移出，否则会复发。
- **详情**：[traps #1](traps.md) · [catalog](../docs/catalog.md)

<a id="flicker"></a>
## 桌面所有图标同时闪烁

- **现象**：并非单个图标闪烁，而是整个桌面同时重绘，每隔数秒出现一次。
- **根因**：有程序反复向桌面目录写入文件（最常见的情况是某个 DSH 会话以桌面为工作区），Explorer 每次都需要重绘整个桌面。
- **本工具**：[只查] 检测哪个会话以桌面为工作区，并将其从工作区注册表移除。
- **详情**：[traps #13](traps.md)

<a id="workspace"></a>
## 图标变白修复后复发

- **现象**：修复后数小时或重启后再次显示为空白。
- **根因**：工作区仍注册在桌面上，下一次供给时会重新写入标签。
- **本工具**：[可修] 将危险工作区从注册表移除（通过 DSH 自身服务，避免被内存状态覆盖），消除复发来源。
- **详情**：[traps #2](traps.md)

<a id="grant"></a>
## 打开终端即报错 / DSH 无法启动

- **现象**：`SetNamedSecurityInfoW failed (Win32 5): grantWrite(...)`、`grantWrite` 被拒绝、终端无法打开、Node 无法启动。
- **根因**：工作区目录的 ACL 不允许 DSH 授予写权限（owner 非当前用户，或当前用户没有 WRITE_DAC）。
- **本工具**：[可修] 先通过 `icacls /save` 备份 ACL，再为当前账号补完全控制，修改后**真实写入一个文件复测**。
- **详情**：[traps #3](traps.md)

<a id="workspace-label"></a>
## 项目目录中编译的程序无法写入文件 / 安装器报拒绝访问

- **现象**：DSH 会话中编译出的 exe 运行后无法写入配置或日志；安装器（NSIS 等）向项目目录展开时报拒绝访问；从资源管理器拖出文件时触发安全警告。目录权限显示正常。
- **根因**：DSH 为工作区授予沙箱写权限时，将「向下写」隔离机制施加在**用户的项目目录**上，目录被标记为 Low 完整性，Windows 将其视为不可信位置。目录中的程序继承 Low 完整性后，执行任何"向上写"操作都会被拒绝。写权限探针无法检测该状态（Medium 完整性进程写 Low 对象会被放行），只能通过读取 SDDL 判断。
- **本工具**：[可修] **workspace-label**：将注册工作区的标签改回 Medium（先备份 ACL，保留能力 ACE，沙箱写入不受影响）。若 DSH 每次供给都重新写入，请将工作区移出注册表（`workspace-entry`）以消除复发来源。
- **详情**：[traps #25](traps.md) · [bugs/16](../bugs/16-workspace-low-label.md) · [catalog](catalog.md)

<a id="hostdup"></a>
## `Cannot read properties of undefined (reading 'prepare')`

- **现象**：每轮对话均失败，报出该错误。
- **根因**：同一进程中混入第二份 `@deepseek-ai/dsh-tools`（插件将宿主包写入 `dependencies`，pnpm 安装了一份真实副本）。
- **本工具**：[可修] 仅将 `dsh-tools / dsh-skill / schemastery / dsh-util-values / cordis` 的副本移入备份目录，**同目录下的合法插件不受影响**。
- **详情**：[traps #5](traps.md)

<a id="version-skew"></a>
## 双击图标无响应 / `Plugin ... is incompatible with dsh`

- **现象**：启动后立即退出，报 `DesktopHostFatalError: 1 required plugin did not activate`。
- **根因**：profile 中被平铺了**旧版本**宿主包，兼容性守卫禁用了 `tools`，依赖它的 required 插件始终无法激活。
- **本工具**：[可修] 隔离旧副本（机制与 #hostdup 相同），并提示移除该旧插件。
- **详情**：[traps #14](traps.md)

<a id="patch"></a>
## 主题 / 模型 / MCP 配置全部丢失

- **现象**：崩溃重启后，浅色主题、模型 provider、MCP 配置全部丢失。
- **根因**：崩溃自修复清空了 `cordis.patch.yml`。
- **本工具**：[可修] 从最近的 `cordis.patch.yml.bak-*` 恢复（先将当前空文件另存）。
- **详情**：[traps #10](traps.md)

<a id="session"></a>
## 某会话无法打开 / 每轮对话报错

- **现象**：报 `format v4 message requires a producer-owned source kind`；或仅在打开旧会话时报错。
- **根因**：会话中包含旧写法 `{"kind":"plugin"}`（v4 拒收），或 v3→v4 迁移表缺少插件 id。
- **本工具**：[只查] 只读扫描会话文件（逐帧 zstd 解压）并指出具体文件；**不改写**：改写会话文件出错会导致历史丢失。
- **详情**：[traps #8 / #9](traps.md)

<a id="credentials"></a>
## host 无法启动、credentials 报版本矛盾

- **现象**：`...declares version "1"; this build reads version 1` 这类自相矛盾的报错。
- **本工具**：[只查] 检查 `.credentials.yaml` 的 `version` 字段是否缺失或不符合；不自动修改（版本语义与构建绑定，判断错误会导致问题加重）。
- **详情**：[traps #10](traps.md)

<a id="path"></a>
## `dsh` 命令无法正常工作

- **现象**：`dsh` 报告未安装、版本不符，或存在多套安装冲突。
- **本工具**：[只查] 检查 PATH 中是否存在指向不存在文件的 `dsh`，并指出具体条目。
- **详情**：[traps #12](traps.md)

<a id="rescue"></a>
## 网页版页面报 `Failed to fetch`

- **现象**：在浏览器中打开逃生地址后，设置页与插件列表全部报错。
- **根因**：该标签页指向的 host 已退出（端口失效），或打开的是**不带 token** 的地址。
- **本工具**：[只查] 识别"上次逃生实例已失效"并给出提示；「起网页版」会复用可用实例、使用带 token 的地址打开，并将地址写入桌面。
- **详情**：[bugs/07-rescue-pitfalls](../bugs/07-rescue-pitfalls.md) · [design](design.md)

<a id="crash"></a>
## 查看历史崩溃次数

- **本工具**：[只查] 列出 `%APPDATA%\@deepseek-ai\dsh-desktop\logs\crash-*.log` 的数量与最近时间（renderer 崩溃通常不包含调用栈，需依据时间关联判断）。

<a id="not-covered"></a>
## 不在处理范围内

| 现象 | 不处理原因 |
|---|---|
| 花屏、MPO 抽帧、HDR 偏色、刷新率问题 | 显卡 / 显示层问题，非 DSH 修改所致；仅提供线索，不承诺修复 |
| 系统崩溃、蓝屏 | 超出范围 |
| DSH 内部逻辑错误（不体现在本机状态上） | 本工具的处理对象是本机系统状态，不涉及 DSH 源码 |

---

## 使用入口

| 入口 | 用法 |
|---|---|
| 插件面板 | 侧边栏「私人医生」→ 体检 → 对每条问题选择「一键修复」 |
| Windows EXE | `dsh-doctor.exe`（自包含） |
| 未安装 Node | `dsh-doctor-env-win-x64.zip`（自带 node.exe） |
| 命令行 | `node dsh-doctor.mjs scan / fix <id> / report` |
| 提供给 AI | 面板「生成报告」→ 提供给任意 AI（附带提示词约束） |
