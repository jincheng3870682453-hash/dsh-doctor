# 文件被 DSH 删除后的恢复流程

> 本文讨论的是数据恢复，不涉及一键修复。会话权限过宽时，DSH 的删除操作**不经过回收站**，本工具无法还原已删除内容。
> 恢复成功率在很大程度上取决于操作顺序是否正确。

## 0. 立即停止写入

1. **暂停 DSH 会话**，阻止其继续执行任何命令；
2. 不要向同一磁盘写入新文件（包括重装、下载、运行清理软件），以免覆盖待恢复数据；
3. 记录删除的大致时间、所在会话与被删路径。会话 ID 可在侧边栏查看，也可从 `~/.dsh/sessions/` 的目录名获取。

## 1. 判断文件所在位置

| 情况 | 恢复路径 |
|---|---|
| 文件位于 **Git 仓库**中（已提交或已暂存） | 通过 Git 恢复：`git status` → `git restore <路径>` / `git checkout -- <路径>` |
| 文件曾在 Git 中但未提交（untracked） | 无法通过 Git 恢复，转至第 3 / 4 步 |
| 被 **Explorer / 资源管理器**删除（已进入回收站） | 回收站还原 |
| DSH 通过命令删除（`Remove-Item` / `fs.unlink` 等） | **不进入回收站**，转至第 3 / 4 步 |
| 存在 **卷影副本 / 文件历史 / OneDrive 版本历史** | 优先从此处恢复，成功率最高 |

## 2. Git 恢复（最快）

```powershell
cd <项目目录>
git status                 # 看被删的文件在不在 deleted 列表
git restore -- <路径>       # 恢复工作区
# 如果已暂存删除：
git restore --staged --worktree -- <路径>
git checkout HEAD -- <路径>
```

未提交的 untracked 文件不在 Git 中，直接转至第 3 步。

## 3. 卷影副本 / 文件历史 / 网盘

按成功率排序：

1. **卷影副本（VSS）**：通过 `vssadmin list shadows` 查看是否存在快照；若有，可用 `shadowexplorer` 等工具挂载后浏览并复制。
2. **文件历史**（控制面板 → 文件历史记录）或 **Windows 备份**。
3. **OneDrive / 坚果云 / Dropbox**：网页版「版本历史」或「回收站」。
4. **Windows 回收站**：仅对 Shell 删除有效；在回收站中查找原路径。

## 4. 数据恢复软件（最后手段）

停止写入后，使用恢复工具扫描原分区：

- Recuva（免费，满足基本需求）
- PhotoRec / TestDisk（开源，适用于深层恢复）
- 商业工具（DiskGenius 等）

**不要**将恢复软件安装到待恢复磁盘；扫描结果应先恢复到**另一块磁盘**。

## 5. 从 DSH 侧获取线索

DSH 可能保留相关痕迹，但**不保证包含文件全文**：

| 位置 | 可能包含的内容 |
|---|---|
| `~/.dsh/sessions/<workspace>/<session>/session*.jsonl.zstd` | 会话事件与工具调用记录（可查看删除的路径） |
| `~/.dsh/storages/session_projcache.json` | 每个会话的权限与工作区快照 |
| `~/.dsh/storages/workspace.json` | 工作区列表（含历史路径） |
| 会话中的 `workspace changes` | 文件变更摘要，部分场景可还原 diff |

本工具的差异报告可一次性导出上述环境信息（`dsh-doctor.exe diff`），但**不包含被删文件内容**。

## 6. 预防措施（优先于恢复）

1. **将权限设为 `workspace-write` + `ask`**：会话中通过 `/permission` 切换；新会话在设置中修改默认值。
2. **工作区不要选择家目录 / 桌面 / 盘根**：应单独建立 `D:\projects\xxx` 一类目录；本工具会报告危险工作区。
3. **项目纳入 Git 管理**：删除后可通过 `git restore` 恢复，这是成本最低的快照方式。
4. **为重要目录启用文件历史 / 网盘同步**。
5. **定期执行体检**：`permission-too-broad` 检查会列出启用 `danger-full-access` 的会话。
