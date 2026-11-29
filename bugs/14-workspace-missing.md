# 14 · 工作区目录被删除或改名后，会话报 working-directory 不存在

## 现象

会话打开后本轮运行失败，错误信息为：

```
working-directory: directory does not exist: "D:\APP\dsh\project"
```

- 与模型或插件无关，更换模型无效；
- 重新打开会话、重启 DSH 后仍然出现；
- 常见原因：项目文件夹被改名、移动或删除，或从其他机器同步了 `workspace.json`。

## 原因

DSH 的 `~/.dsh/storages/workspace.json` 中仍登记该工作区：

```json
tables.workspaces.<id>.path = "D:\\APP\\dsh\\project"
```

但磁盘上该目录已不存在。会话启动时需要切换到该工作目录，因此直接失败。

## 检测方式

**`workspace-missing`**（v0.14.8，插件 + EXE）：

- 读取 `workspace.json` 的 `tables.workspaces.*.path`；
- 路径不存在 → **高危**；
- 说明中直接提供报错原文与恢复方式。

## 修复方式

1. 在面板中选择「一键修复」（`create-workspace-dir`）：按注册表中的原路径补建空目录；
2. 如果项目被移动或改名：将内容移回原路径，或在设置中重新指向新目录；
3. 如果该工作区已废弃：删除 `workspace.json` 中的对应记录（或使用 `workspace-entry` 修复处理危险路径）。

> 注意：第一步仅创建空目录，项目内容需用户自行放回；本工具不会恢复文件内容。

## 对应

- 检查：`workspace-missing`
- 修复：`create-workspace-dir`
- 版本：v0.14.8
