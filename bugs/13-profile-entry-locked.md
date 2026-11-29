# 13 · 插件安装报 EPERM：profile 目录被 Codex 沙箱锁定

## 现象

插件市场中安装任何插件均失败：

```
EPERM: operation not permitted, open
'C:\Users\<你>\.dsh\profiles\desktop\node_modules\<插件名>\package.json'
```

- 删除 Cookies、重装 DSH、重装该插件均无效；
- 出问题的目录在资源管理器中可见，但无法打开；
- **普通用户、管理员甚至 SYSTEM 账户均返回 Access denied**；
- `takeown` / `icacls /reset` / `rd /s /q` 也均被拒绝。

## 原因

Codex（ChatGPT 桌面版的 `OpenAI.Codex` MSIX 包）会附带一个
`codex-windows-sandbox-service.exe` / `CodexSandboxService.OpenAI.Codex` 沙箱服务。
该服务使用 Windows 的 **AppContainer + bindflt（绑定过滤驱动）** 将 `~/.dsh/profiles/...` 等宿主路径映射进沙箱。

沙箱进程退出后，**bind 映射未随进程清理**，目录状态变为：

- 外部仍可见；
- 内核层面仅认可沙箱侧的 bind 目标，SYSTEM 账户也无法打开；
- pnpm 读取 `package.json` 时返回 EPERM，导致插件安装失败。

其原因是沙箱残留的内核级锁，与 pnpm、DSH 权限预设无关。只有重启（释放 bindflt 映射）或卸载沙箱后才能清除。

## 检测方式

`profile-entry-locked`（v0.14.6，插件 + EXE）：

- 扫描 `~/.dsh/profiles/*/node_modules` 顶层；
- 某个目录执行 `readdir` 时返回 `EACCES/EPERM` → **高危**；
- 提示中直接说明：Codex/AppContainer bindflt 残留、pnpm 会返回 EPERM、需重启后由管理员清理。

## 修复方式

1. 卸载 Codex / ChatGPT 桌面版（PowerShell）：
   ```powershell
   Get-AppxPackage OpenAI.Codex | Remove-AppxPackage
   ```
2. 停用沙箱服务（管理员）：
   ```powershell
   sc.exe stop CodexSandboxService.OpenAI.Codex
   sc.exe config CodexSandboxService.OpenAI.Codex start= disabled
   ```
3. **重启电脑**（bindflt 映射仅在重启后释放）；
4. 重启后由管理员执行：
   ```powershell
   $p = "$env:USERPROFILE\.dsh\profiles\desktop\node_modules\<插件名>"
   takeown /f $p /r /d y
   icacls $p /reset /t /c /q
   rmdir /s /q $p
   ```
5. 打开 DSH，重新安装插件。

如不便于手动删除，可让本工具在开机时自动清理（v0.14.6 说明中提供了任务脚本）。

## 对应

- 检查：`profile-entry-locked`
- 版本：v0.14.6
- 相关：`profile-host-duplicate`（宿主包副本）、`plugin-boot-failure`
