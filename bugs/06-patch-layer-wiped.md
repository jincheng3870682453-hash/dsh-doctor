# 06 · 主题 / 模型 / MCP 配置丢失

## 现象

DSH 崩溃并自动修复后，浅色主题、模型 provider、MCP（local-rag 等）与 effort-slider 配置全部丢失。

## 原因

崩溃自修复会清空 `cordis.patch.yml`（部分版本仅保留一个空文件），而该文件正是这些配置的存放位置。
原文件通常被保留为 `cordis.patch.yml.bak-<毫秒>`。

## 修复方式

1. 找到最近一份 `cordis.patch.yml.bak-*`；
2. 先将当前（空）文件另存为 `.empty-<ts>`；
3. 备份并复制回 `cordis.patch.yml`；
4. 重启桌面端。

注意：恢复的旧配置可能仍引用已移除的插件（如 ponytail），恢复后应检查一次启动日志。

## 验证

重新读取文件，大小大于 0；启动后主题与 provider 恢复。

## 对应

- `docs/traps.md` #10
- 检测：`patch-layer-missing`（存在备份才判定为实际丢失）
- 修复：`restore-patch-layer`
