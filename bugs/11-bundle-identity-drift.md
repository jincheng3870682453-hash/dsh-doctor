# 11 · 修改 npm 包名后侧边栏图标与面板消失

## 现象

- 侧边栏的「私人医生」图标消失，主面板也无法打开；
- 插件列表中 bundle 仍显示为**已启用、无报错**；
- 宿主功能仍正常：`GET /dsh-doctor/status` 正常返回，CLI 检查也正常。

该现象与 DSH 更新本身无关，原因是修改包名后标识未同步。

## 原因

DSH 客户端模块系统使用**包的 manifest name** 标识浏览器模块：

> `client-modules`: The manifest package name identifies the browser module.

为发布到 npm，包名从 `dsh-doctor` 改为 `dsh-doctor-plugin`，但以下位置仍使用旧名：

- `plugin/cordis.patch.yml` 的 `name` 仍为 `dsh-doctor`；
- `plugin/lib/client.js` 中 `window.__ModuleLoader__.load({ id: 'dsh-doctor' })` 仍为旧名。

宿主侧按 loader 行 id 加载，可以正常运行；浏览器侧按包名查找模块，id 不匹配时**静默不注册**（无明显报错），因此图标与面板消失。

## 修复方式

1. `cordis.patch.yml`：`id` 与 `name` 均使用当前包名（`dsh-doctor-plugin`）；
2. `lib/client.js`：`window.__ModuleLoader__.load({ id: 'dsh-doctor-plugin' })`；
3. 移除旧 bundle，再按目录或包名重新安装；
4. 验证客户端 Slots：`sidebar.panellist` 中包含对应 id，`main` 中包含对应 key，且 `active: true`。

## 验证

```powershell
# 客户端注册
#   cordis_inspect_query client/Slots listSubTree  root=sidebar.panellist  → 出现 dsh-doctor
#   cordis_inspect_query client/Slots listSubTree  root=main               → key dsh-doctor
# 宿主接口
Invoke-RestMethod http://127.0.0.1:<port>/dsh-doctor/status
```

## 预防

本工具自 v0.13.3 起提供 `bundle-identity-drift` 检查：依赖名与包名不一致，或 client 模块 id 与包名不一致时直接报告高危。

## 对应

- `docs/traps.md` #15
- 检测：`bundle-identity-drift`
- 版本：v0.13.3
