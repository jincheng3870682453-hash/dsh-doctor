# 05 · 会话无法打开 / v4 格式拒绝接收

## 现象

报错 `format v4 message requires a producer-owned source kind`；
部分情况下仅打开旧会话时出错，新会话正常。

## 原因

两类原因：

1. **插件实时注入旧写法**：`source: { kind: "plugin", plugin: "xxx" }`，v4 明确拒绝；
2. **旧会话数据中包含旧写法**，且 v3→v4 迁移表仅收录 5 个插件 id，实际出现过 12 个，迁移时抛出错误。

区分方法：**新会话同样出错 = 插件在实时注入；仅旧会话出错 = 数据本身为旧格式**。

## 修复方式

- 插件侧：改为 producer-owned kind（如 `effort-policy`、`skill-catalog`），重启；
- 数据侧：逐行改写 `{"kind":"plugin","plugin":"<id>"}`，先备份并逐行执行 JSON 校验（本工具仅检测、不改写，因为改写会话出错会丢失历史）。

## 验证

打开对应会话不再报错；`session-legacy-kind` 检查不再命中。

## 对应

- `docs/traps.md` #8 / #9
- 检测：`session-legacy-kind`（只读，zstd 解帧扫描）
