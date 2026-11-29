# 01 · 桌面图标显示为空白

## 现象

桌面上的快捷方式与文件夹图标全部显示为空白；「此电脑 / 回收站 / Edge」等系统项正常。
删除图标缓存、执行 `ie4uinit -show`、重建 thumbcache、重启电脑均无效。

## 原因

DSH 将桌面注册为工作区。每次为工作区授予沙箱写权限时，会在桌面上添加三项 ACL 条目：

```
S-1-4-xxx:(OI)(CI)(W,D,DC)            ← 能力 ACE，放行写入
Everyone:(CI)(DENY)(DC)               ← 拒绝删除，永不回收
Mandatory Label\Low:(OI)(CI)(NW)      ← 原因：桌面被降为低完整性
```

Explorer 在低完整性目录中无法读取图标，图标因此显示为空白。

## 修复方式

1. 使用 `icacls "<桌面>" /save <备份>` 先备份；
2. 执行 `icacls "<桌面>" /setintegritylevel '(OI)(CI)Medium'`；
3. 执行 `icacls "<桌面>" /remove:d '*S-1-1-0'`；
4. 调用 `SHChangeNotify(SHCNE_ASSOCCHANGED)`，使外壳重新读取图标；
5. **彻底处理**：将桌面从 `workspace.json` 中的工作区注册移除（优先调用 `workspaceRegistry.delete`）。

## 验证

重新读取桌面 SDDL，确认不再包含 `S:(ML;;…;;;LW)`；图标应立即恢复。

## 对应

- `docs/traps.md` #1、#2
- 修复动作：`desktop-label`、`workspace-entry`
- 提交：v0.1.0 起
