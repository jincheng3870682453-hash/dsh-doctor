# 03 · 工作区无法授予权限 / 终端启动报错

## 现象

`SetNamedSecurityInfoW failed (Win32 5): grantWrite(<路径>)`；
终端无法启动、Node 无法运行、会话无法启动。其他 agent 会话可能报告 ACL 异常，而早期版本未给出提示。

## 原因

DSH 授予沙箱权限需要对该目录具有 **WRITE_DAC**：owner 为当前用户（隐式拥有），或 ACL 中为当前用户授予
`更改权限`。两者均不满足时，`SetNamedSecurityInfoW` 返回 Access Denied。

注意：用户能够写文件，不等于 DSH 能够授权。这是早期版本的检测盲区，仅执行写测试会漏报此类问题。

## 修复方式

1. 使用 `icacls /save` 备份；
2. 执行 `icacls "<目录>" /grant "*<当前用户SID>:(OI)(CI)F" /C`；
3. 重新写入探针文件，**实际写入成功后才视为修复完成**。

## 验证

重新扫描时不再出现 `workspace-not-writable` / `workspace-not-grantable`；终端可以启动。

## 对应

- 检测：`workspace-not-writable`、`workspace-not-grantable`
- 修复：`workspace-acl`
- 版本：v0.5.3（发现检测盲区）、v0.8.1（探针清理）
