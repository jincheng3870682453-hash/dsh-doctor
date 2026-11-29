# 15 · `web boot: entry did not activate` / 插件 pending 等待不存在的服务

## 现象

启动失败对话框：

```
应用无法启动或已意外停止。
web boot: 1 entry did not activate
dsh-drawio: pending (waiting for service: betterSidebar)
```

- 删除 Cookies、重装 DSH 均无效；
- 需选择「禁用第三方插件、备份 profile patch 并重启」才能进入；
- 常见原因：安装了某个插件，但其依赖的提供服务的插件未安装、被禁用，或 plugin 文件夹被误删。

## 原因

Cordis 插件之间通过 service 注入协作。`dsh-drawio` 声明需要 `betterSidebar` 服务，
但提供该服务的插件（如 `dsh-better-sidebar`）不在当前 profile 中或未启用，
因此 `dsh-drawio` 始终处于 `pending`，`web boot` 报告 `entry did not activate`，宿主无法启动。

误删 profile 下的插件文件夹、卸载提供者插件，或 patch 中遗漏 provider 均会触发。

## 检测方式

**`plugin-service-pending`**（v0.14.9，插件 + EXE）：

- 扫描桌面端 `crash-*-web-boot.log`；
- 匹配 `<插件>: pending (waiting for service: <服务>)`；
- 直接报告**高危**，并说明：恢复或启用提供者插件，或先禁用依赖方。

## 修复方式

1. 恢复或启用提供 `<服务名>` 的插件（本例为 `betterSidebar` 的提供者）；
2. 或不需要该功能时：在启动失败对话框选择「禁用第三方插件、备份 profile patch 并重启」，再禁用或移除 `<插件名>`；
3. 如仅为插件文件夹被误删：从插件市场重新安装（数据位于独立位置，不会丢失会话）。

## 对应

- 检查：`plugin-service-pending`
- 版本：v0.14.9
