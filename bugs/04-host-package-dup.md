# 04 · `reading 'prepare'` / `Web RPC failed` 与 `is incompatible with dsh`

## 现象

以下三种报错具有相同根因：

- `Cannot read properties of undefined (reading 'prepare')`：每轮对话均触发；
- `Plugin @deepseek-ai/dsh-tools@x is incompatible with dsh y`：桌面端无法启动；
- `Web RPC failed` + `应用无法启动或已意外停止`：安装某个插件后无法打开，删除 Cookies、重装均无效
  （B站 BV11xxn6KEaE 案例，2026-10-31）。

## 原因

插件将宿主包（`@deepseek-ai/dsh-tools`、`dsh-skill`、`schemastery`、**`dsh-settings`** 等）写入了自身的 `dependencies`。
pnpm 因此在 profile 的 `node_modules` 中安装一份**实际副本**：

- 同版本两份：出现两个 `Symbol("@deepseek-ai/dsh-tools.scheduler")`，获取结果为 `undefined`；
- **旧版本**一份：兼容性守卫禁用 `tools`/`settings`，依赖它们的 required 插件始终无法就绪，导致启动失败
  （视频案例中为 `profiles\desktop\node_modules\@deepseek-ai\dsh-settings` 这份旧副本）。

## 修复方式

1. 仅移走**副本本身**（`dsh-tools / dsh-skill / schemastery / dsh-util-values / cordis / dsh-settings / dsh-llm / dsh-credentials / dsh-session`），
   移至 `~/.dsh/dsh-doctor-backups/hostpkgs-<ts>/`；
2. **不可重命名整个目录**：同目录中还包含插件的合法依赖；早期操作曾导致桌面端无法启动，见 bugs/08；
3. 重启桌面端。

## 验证

重新扫描后不再出现 `profile-host-duplicate`；启动时不再出现 `reading 'prepare'` / `Web RPC failed`。

## 对应

- `docs/traps.md` #5 / #14
- 检测：`profile-host-duplicate`、`plugin-host-dependency`
- 修复：`profile-host-dup`
- 案例视频：[BV11xxn6KEaE](https://www.bilibili.com/video/BV11xxn6KEaE)
