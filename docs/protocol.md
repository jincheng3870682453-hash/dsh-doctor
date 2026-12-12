# dsh-doctor 检查包协议 v1

> 贡献者只需编写 **JSON 数据**，无需编写代码；读取、执行与展示由本工具负责。
> 目的：任何人在 DSH 上发现的问题，都可以编写检查包提交给社区，无需修改引擎。

---

## 1. 检查包的存放位置

```
%USERPROFILE%\.dsh\dsh-doctor\checks\*.json
```

放入后，下一次「重新体检」会自动加载，无需重启 DSH。

---

## 2. 检查包结构

```json
{
  "protocolVersion": 1,
  "id": "example-pack",
  "title": "示例：我自己踩过的坑",
  "checks": [
    {
      "id": "workspace-on-desktop",
      "title": "工作区注册到了桌面",
      "severity": "high",
      "detail": "每次授沙箱权限都会把桌面降成低完整性，图标会变白。",
      "detect": { "type": "workspace-risky-path" },
      "fix": { "type": "workspace-entry" }
    }
  ]
}
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `protocolVersion` |  | 固定为 `1` |
| `id` |  | 包标识（小写、连字符） |
| `title` |  | 面向用户的标题，面板中显示 |
| `checks[]` |  | 检查项数组 |
| `checks[].id` |  | 检查项标识（全局唯一，建议带包前缀） |
| `checks[].title` |  | 该检查项的标题 |
| `checks[].severity` |  | `high` / `medium` / `low` |
| `checks[].detail` | 建议 | 问题原因与理解方式 |
| `checks[].detect` |  | 检测方式，见 §3 |
| `checks[].fix` | 可选 | 修复方式，见 §4 |

---

## 3. 检测原语（`detect.type`）

所有路径均支持变量：`{{dshHome}}`、`{{desktop}}`、`{{profiles}}`、`{{sessions}}`、`{{appData}}`。

> 边界：绝对路径必须位于上述变量根之内；符号链接、非普通文件与目录外真实路径一律拒绝。检查包目录最多 64 个 JSON 文件，单个不超过 1 MiB。

| `type` | 额外参数 | 作用 |
| --- | --- | --- |
| `workspace-risky-path` | — | 注册表中是否存在桌面 / 用户目录 / 盘根等危险工作区 |
| `desktop-low-label` | — | 桌面是否被写入 Low 完整性标签 |
| `profile-host-duplicate` | — | profile 中是否存在宿主包副本 |
| `desktop-session-activity` | — | 是否有会话以桌面为工作区（桌面闪烁的根因） |
| `crash-logs` | — | 崩溃日志数量与最近时间 |
| `session-legacy-kind` | — | 会话文件中是否存在 v4 拒收的 `kind:"plugin"` 旧写法（只读） |
| `credentials-version` | — | credentials 文件版本是否缺失或不符合 |
| `patch-layer-missing` | — | `cordis.patch.yml` 是否被崩溃自修复清空（存在备份才算命中） |
| `path-dead-dsh` | — | PATH 中是否存在指向不存在文件的 `dsh` 命令 |
| `workspace-not-writable` | — | 工作区确实不可写（会真实写入并删除一个临时文件） |
| `workspace-not-grantable` | — | Windows：owner 非当前用户且无 WRITE_DAC，DSH 无法授予沙箱权限 |
| `workspace-low-label` | — | 注册的工作区目录被写入 Low 完整性标签（合法项目目录被当作沙箱内部） |
| `workspace-everyone-deny` | — | 注册的工作区目录保留沙箱写入的 Everyone 删除拒绝项 |

> 平台说明：`desktop-low-label` 仅在 Windows 上可用；macOS / Linux 的桌面检查使用 `desktop-world-writable`（POSIX 权限位）。

### 通用检测原语（三平台）

| 原语 | 参数 | 作用 |
| --- | --- | --- |
| `acl` | `path`、`test`（`low-label` / `everyone-deny`） | 任意目录的 ACL 判定 |
| `file-regex` | `path`、`pattern`、`maxFiles`（必填，1–2000） | 在目录中递归查找匹配文件，深度最多 6 层；单文件最多读取 1 MiB |
| `dir-contains` | `path`、`names[]` | 目录中是否包含指定子目录名 |

**约束**：通用文件检测原语本身不写盘、不执行命令；内置原语按其名称读取工作区、日志或 ACL，其中可写性探针会创建后立即删除一个临时文件，MCP 入口检查会运行 `node --check`。`path` 只能是绝对路径或以协议变量开头的路径。每个包最大 1 MiB；反向引用、后行断言与嵌套量词会被拒绝，文件数量、大小与递归深度均有上限。每个 `file-regex` 在独立 worker 中最多执行 1 秒，超时即终止；该限制同时适用于面板、CLI 和 MCP，不依赖扫描 worker 是否存在。静态黑名单不能作为正则安全性的证明，实际防线是隔离与执行上限。

---

## 4. 修复原语（`fix.type`）

仅支持以下**内置**动作，检查包不能新增动作类型：

| `fix.type` | 作用 |
| --- | --- |
| `desktop-label` | 桌面完整性标签改回 Medium + 移除 Everyone 拒绝项（有备份） |
| `workspace-label` | 将注册工作区的完整性标签改回 Medium + 移除 Everyone 拒绝项（有备份；保留能力 ACE，沙箱写入不受影响） |
| `workspace-entry` | 将危险工作区从注册表移除（优先通过 DSH 服务，会话文件保留） |
| `profile-host-dup` | 将 profile 中的宿主包副本改名隔离（可还原） |
| `restore-patch-layer` | 从最近备份恢复被清空的 `cordis.patch.yml`（先备份当前状态） |
| `workspace-acl` | 为当前账号补工作区完全控制（先备份 ACL，修改后复测可写性） |
| （省略 `fix`） | 仅报告，不提供修复按钮 |

**不提供 shell、任意命令或任意注册表写入**；这是安全边界，不接受例外 PR。

---

## 5. 提交检查包的流程

1. 在 `$DSH_HOME\dsh-doctor\checks\` 中放入一个 `.json` 文件；
2. 在面板中选择「重新体检」，确认该检查能被识别，且仅在预期的机器状态下触发；
3. 向仓库提交 PR：将检查包放入 `examples/checks/`，并在 `docs/traps.md` 中新增现象与根因说明；
4. PR 中需附：触发证据（命令及原始输出）、`protocolVersion` 与「误报风险」说明。

---

## 6. 版本与兼容

- 协议版本不兼容时，旧检查包会被跳过并在面板中标记为 `pack-error`，不会导致整个面板失效；
- 不兼容的协议变更会提升 `protocolVersion`；向后兼容地新增可选原语时仍可使用 v1，旧检查包保持有效；
- 检查包不能引用未声明字段；未知字段会被忽略，不产生报错。

---

## 7. 设计取舍

- **数据而非代码**：贡献者无需了解 Node / PowerShell，也无需被信任执行任意代码；
- **可审计**：单个 JSON 文件即可完整审阅，社区审核成本低；
- **可回滚**：每个修复均走内置实现，天然具备备份与复检；
- **版本无关**：检查包描述的是系统状态，而非 DSH 内部实现。
