# 修复目录 · Catalog

> 本表汇总本工具可检查、可修复的内容，以及修改前的备份位置与修改后的验证方式。
> 每一条对应面板中的一个问题卡，或命令行中的一个 `-Id`。
> 本表主要描述 JS 插件 / Node CLI；EXE 与原生 Rust 的覆盖差异见 [compatibility.md](compatibility.md)。

## 一、检查项（只读）

| # | 检查 id | 检测原语 | 现象 | v |
| --- | --- | --- | --- | --- |
| 1 | `desktop-low-label` | `desktop-low-label` | 桌面所有快捷方式显示为空白 | 0.1 |
| 2 | `desktop-everyone-deny` | `desktop-low-label`（同一 SDDL 判据） | 桌面残留「Everyone 拒绝删除」，影响正常清理 | 0.1 |
| 3 | `workspace-risky-path` | `workspace-risky-path` | 工作区注册在桌面 / 用户目录 / 盘根 → 图标变白反复复发 | 0.1 |
| 4 | `desktop-workspace-session` | `desktop-session-activity` | 有会话以桌面为工作区 → 整个桌面图标同时闪烁 | 0.1 |
| 5 | `profile-host-duplicate` | `profile-host-duplicate` | profile 中出现宿主包副本 → `reading 'prepare'` / `is incompatible with dsh` | 0.1 |
| 6 | `desktop-crash-logs` | `crash-logs` | 桌面端崩溃历史（renderer 崩溃通常不包含调用栈） | 0.1 |
| 7 | `session-legacy-kind` | `session-legacy-kind` | 旧会话包含 v4 拒收的 `kind:"plugin"` → 打开即报错 | 0.2 |
| 8 | `credentials-version` / `credentials-no-version` | `credentials-version` | credentials 版本缺失或不为 1 → host 无法启动 | 0.2 |
| 9 | `patch-layer-missing` | `patch-layer-missing` | `cordis.patch.yml` 被崩溃自修复清空（存在备份才算命中） | 0.2 |
| 10 | `path-dead-dsh` | `path-dead-dsh` | PATH 中的 `dsh` 指向不存在的文件 | 0.2 |
| 11 | `workspace-not-writable` | `workspace-not-writable` | 工作区确实无法写入（无法启动 / grantWrite Win32 5） | 0.5.3 |
| 21 | `credential-record-bloat` | `compact-credentials` | 登录 grant 在 credentials records 中累积 / 重复 key → 启动即失败 | 0.14.3 |
| 26 | `plugin-service-pending` | 只报告 | 插件 pending 等待缺失服务（入口未激活，启动失败） | 0.14.9 |
| 25 | `workspace-missing` | `create-workspace-dir` | workspace.json 登记的工作区目录不存在 → 会话报 working-directory 失败 | 0.14.8 |
| 24 | `profile-entry-locked` | 只报告 | profile 的 node_modules 目录被 Codex / bindflt 锁定（安装插件报 EPERM） | 0.14.6 |
| 23 | `clear-cookies` | `clear-cookies` | 备份并删除 Electron cookie 库（需先退出 DSH）→ 解决 431 无法打开 | 0.14.4 |
| 22 | `electron-cookie-bloat` | 只报告 | Electron cookie 库过大（关闭 DSH 后备份删除） | 0.14.3 |
| 19 | `stale-home-backup` | `stale-home-backup` | 发现重命名后遗留的旧 ~/.dsh（会话 / 插件 / 设置仍存于其中） | 0.13.10 |
| 20 | `storage-corrupt` | `storage-corrupt` | storages 下 JSON 损坏，可能导致启动或加载失败 | 0.13.10 |
| 18 | `mcp-entry-broken` | `mcp-entry-broken` | profile 中注册的 stdio MCP server 入口缺失 / 语法错误 → host 启动即退出 | 0.13.9 |
| 17 | `plugin-boot-failure` | `plugin-boot-failure` | 第三方插件在模块加载时抛出 ReferenceError 等异常 → DSH 无法启动；从崩溃日志定位插件 | 0.13.8 |
| 16 | `permission-too-broad` | `permission-too-broad` | 有会话启用 danger-full-access（+ approval never）→ 可删除任意文件且不可撤销 | 0.13.5 |
| 14 | `bundle-version-skew` | `bundle-version-skew` | profile 中 @deepseek-ai/* 插件版本与运行时不一致；按官方守卫逻辑判定（落后但兼容 → low，被 skippedBundles 跳过 → medium） | 0.13.4，0.14.11 重写判定 |
| 15 | `runtime-metadata-stale` | `runtime-metadata-stale` | runtime.json 的 desktopVersion 与桌面端实际版本不一致（更新后未刷新）；0.14.11 起 CLI / EXE 也能获取准确版本（自解 app.asar） | 0.13.4，0.14.11 增强 |
| 13 | `bundle-identity-drift` | `bundle-identity-drift` | 依赖名 / 包名 / 客户端模块 id 三者不一致（修改包名未同步 → 图标与面板静默消失） | 0.13.3 |
| 12 | `workspace-not-grantable` | `workspace-not-grantable` | Windows：owner 非当前用户且无 WRITE_DAC，DSH 无法授予沙箱权限 | 0.5.3 |
| 27 | `workspace-low-label` | `workspace-low-label` | 注册的工作区被写入 Low 完整性标签 → 编译产物继承 Low、安装器报错、拖放文件时发出警告 | 0.14.12 |
| 28 | `workspace-everyone-deny` | `workspace-low-label`（同一 SDDL 判据） | 工作区保留 Everyone 删除拒绝项，影响项目内正常清理 | 0.14.12 |
| 29 | `profile-entry-unresolvable` | `profile-entry-unresolvable` | patch 层启用的条目指向本机不存在的包 → 启动审计失败、桌面版崩溃 | 0.16.0 |
| 30 | `profile-bundle-missing` | `profile-bundle-missing` | profile 登记的 bundle 解析不出来 → 启动时跳过、功能缺失 | 0.16.0 |
| 31 | `profile-config-wiped` | `profile-config-wiped` | 当前配置相对最近快照大幅塌陷 → 预设、provider、MCP 一起消失 | 0.16.0 |
| 32 | `local-provider-offline` | `local-provider-offline` | 本机自建端点没有进程监听 → 走该 provider 的请求全部 503 | 0.16.0 |
| 33 | `reasoning-effort-unsupported` | `reasoning-effort-unsupported` | 本地 provider 把 max 档映射到 max → 每轮 400 | 0.16.0 |
| 34 | `host-cpu-saturated` | `host-cpu-saturated` | 宿主进程占满一个 CPU 核 → 界面整体无响应 | 0.16.0 |
| 35 | `known-plugin-loop` | `known-plugin-loop` | 已装插件命中已知缺陷指纹（刷新循环） | 0.16.0 |

## 二、修复项（可回滚）

| # | 修复 id | 修改内容 | 备份位置 | 验证方式 | 生效方式 |
| --- | --- | --- | --- | --- | --- |
| 1 | `desktop-label` | 桌面完整性标签 `Low → Medium`；移除 `Everyone` 删除拒绝项 | `~/.dsh/dsh-doctor-backups/integrity-acl-<ts>.json`；无引擎时 `.txt` | 重读 SDDL，确认 Low 与 Everyone 删除拒绝项均不存在；失败时尝试恢复并报告结果 | 立即（图标自动恢复） |
| 2 | `workspace-entry` | 从工作区注册表移除桌面类危险路径 | 优先走 DSH `workspaceRegistry.delete()`；文件兜底时备份 `workspace.json.bak-<ts>` | 重新列出工作区，确认危险路径已消失 | 重启桌面端 |
| 3 | `profile-host-dup` | 将 profile 中的 `@deepseek-ai` 宿主包副本改名隔离 | `~/.dsh/dsh-doctor-backups/hostpkgs-<ts>/<来源编码>/<包名>`；多 profile 不冲突 | 重新扫描，确认不再命中；失败时按相反顺序移回 | 重启桌面端 |
| 4 | `restore-patch-layer` | 从最近的 `cordis.patch.yml.bak-*` 恢复 patch 层 | 当前内容保存到 `dsh-doctor-backups/patch-*` | 与所选备份逐字比对；失败时恢复原状 | 重启桌面端 |
| 5 | `workspace-acl` | 为当前账号补工作区完全控制 | `workspace-acl-<ts>.json`；无引擎时 `.txt` | 重新写入测试文件成功；失败时执行恢复并提示复检 | 立即 |
| 6 | `workspace-label` | 将注册工作区的完整性标签 `Low → Medium`；移除 `Everyone` 删除拒绝项 | 与桌面修复相同，每个工作区有独立备份 | 重读 SDDL，确认 Low 与拒绝项均不存在（读取失败视为失败） | 立即（保留能力 ACE） |
| 7 | `create-workspace-dir` | 按注册表补建缺失的空工作区目录 | 无原目录可备份 | 检查目录确实存在；不会找回项目内容 | 立即可重新指向 / 放回项目 |
| 8 | `compact-credentials` | 每个登录记录 key 仅保留最新块 | `credentials-<ts>.yaml` | 回读条数与 key 唯一性；失败时恢复 | 自动重载或重启 |
| 9 | `permission-too-broad` | 为旧会话追加安全权限事件并更新投影缓存 | `session-perm-<ts>/` 下保存日志与缓存 | 解压回读日志、回读缓存；缓存失败时恢复日志 | 重开会话；当前会话跳过 |
| 10 | `reap-zombies` | 复核命令行后回收失效的 DSH web 进程 | **不可回滚** | 仅返回实际终止的 PID；不属于文件事务 | 立即 |
| 11 | `refresh-shell` | 通知 Explorer 重新获取图标 | **不可回滚** | 仅证明系统通知已发出，不证明所有图标已重绘 | 立即 |
| 12 | `disable-profile-entry` | 把 patch 层里指定条目标记为 `disabled` | `~/.dsh/dsh-doctor-backups/patch-<ts>-<profile>/original.yml`；同目录另存 `cordis.patch.yml.bak-<ts>` | 逐字复检：条目确为 disabled 且其余字节未变；失败按原字节回滚 | 重启桌面端 |
| 13 | `restore-profile-snapshot` | 从最近一份快照恢复 profile 配置 | 恢复前自动另存一份安全快照（`~/.dsh/dsh-doctor/snapshots/<id>`） | 恢复后与快照逐字比对；不一致即判失败 | 重启桌面端 |
| 14 | `remap-reasoning-effort` | 把本地 provider 的 `max: max` 改成 `max: xhigh` | `~/.dsh/dsh-doctor-backups/effort-<ts>-<profile>/original.yml`；同目录另存 `cordis.patch.yml.bak-<ts>` | 写回后逐字复检映射结果；失败按原字节回滚 | 重开会话 |

## 三、仅报告、不自动修复（及原因）

| 问题 | 原因 |
| --- | --- |
| 旧会话中的 `kind:"plugin"` | 改写会话文件出错会导致历史丢失；v1 仅提供证据（文件路径），改写留待人工或协议 v2 |
| credentials 版本 | 版本语义与构建绑定，判断错误会破坏可用配置 |
| PATH 失效路径 | 属于用户环境，自动修改 PATH 存在风险，仅指出具体条目 |
| 崩溃日志 | 仅诊断，不上报、不删除 |

## 四、修复流程

```
点「一键修复」
  → 备份（失败则中止，不动原始状态）
  → 最小改动
  → 立刻复检（失败则还原并如实报错）
  → 追加一条「修复录」：时间 / 动作 / 结果 / 备份路径
  → 面板刷新，重新体检
```

修复记录写入 `~/.dsh/dsh-doctor/history.jsonl`，面板底部可查看最近 8 条，接口为 `GET /dsh-doctor/history`。

## 五、社区扩展

上表声明的检测原语以及协议白名单中的 6 个修复 id 可被社区检查包引用；并非所有内置修复都开放给检查包。编写方式见 [protocol.md](protocol.md)。
新增检查无需修改引擎；新增**修复动作**需经过代码评审（安全边界）。


## DSH 0.3.0 兼容与运行时（v0.15.0）

| 检查 id | 检测内容 | 处理方式 |
| --- | --- | --- |
| `plugin-compat-protected` | 已装插件的 DSH peer / `engines.dsh` 不满足当前内核，且没有精确版本豁免 | 可「允许运行」写入官方 `compatibility.json` 豁免，或升级/卸载插件 |
| `plugin-compat-exempt` | 插件不满足当前内核，但已有精确版本豁免 | 可「撤销放行」；升级插件后自动重新判定 |
| `runtime-path-drift` | 安装目录 `resources\runtime` 为空，实际 pnpm 已迁到用户 `dsh-runtimes` | 只报告，不修改安装目录；等待 DSH 更新器修复 |

> 兼容豁免是官方机制，不是旧内核沙箱。跨版本强制放行仍可能导致崩溃或数据丢失。

## 启动与运行期新坑（v0.16.0）

| 检查 id | 检测内容 | 处理方式 |
| --- | --- | --- |
| `profile-entry-unresolvable` | patch 层启用的条目，其包在宿主 `app.asar` 与 profile `node_modules` 中都不存在 | 可「禁用该条目」：备份后只改这一处并逐字复检 |
| `profile-bundle-missing` | profile `package.json` 登记的 bundle 解析不出来 | 只报告；装包或从 bundles 里删掉由用户决定 |
| `profile-config-wiped` | 当前 patch 层与 bundles 相对最近快照大幅塌陷 | 可「从快照恢复」：先存安全快照，再恢复并逐字复检 |
| `local-provider-offline` | 回环 provider 的端口没有进程监听 | 只报告端点与涉及模型；doctor 不代拉模型服务 |
| `reasoning-effort-unsupported` | 本地 provider 把 `max` 档映射到 `max` | 可「改写档位」：`max: xhigh`，UI 显示不变 |
| `host-cpu-saturated` | 1.5 秒采样里宿主吃掉超过 1.2 秒 CPU 时间 | 只报告；可配合宿主 CDP 采样定位调用栈 |
| `known-plugin-loop` | 已装插件命中已知缺陷指纹 | 只报告；修复要落到插件上游仓库 |

> 这七条目前只在 JS 实现（插件面板与 Node CLI）里生效，Windows 急救 EXE 尚未覆盖，覆盖差异见 [compatibility.md](compatibility.md)。
