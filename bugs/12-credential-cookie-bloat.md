# 12 · 每次启动新增一条登录 cookie，约 70 次后 DSH 无法启动

> 来源：B站视频《DeepSeek Harness 打不开（Web authentication failed）…》（BV1rNxB6CE4G，牧羊人AILab，2026-10-30）及其评论区的实测确认。

## 现象

- 同一份配置正常使用约一个月后，DSH 突然启动失败：`Web authentication failed` / `应用无法启动或已意外停止`；
- 删除 DSH、重新安装、更换 profile 均无效；
- 出现问题前通常已启动过**约 70 次**。

## 原因

1. DSH 桌面端**每次启动都会更换 Web 端口**；
2. 每个端口对应一条新的 **host 登录 cookie**，写入 Electron 的 cookie 库：
   `%APPDATA%\@deepseek-ai\dsh-desktop\Network\Cookies`；
3. 旧 cookie **从不删除**，随启动次数线性累积；
4. 累计约 70 条后，请求头（Cookie header）超过上限 → HTTP **431 Request Header Fields Too Large** → 鉴权失败 → 无法启动。

视频评论区的处理方式：每次启动更换端口会新增一条 cookie，累积后触发 431；删除 `Network` 下的 `Cookies` 与 `Cookies-journal` 可恢复。

## 检测方式

- **`electron-cookie-bloat`**（v0.14.4，插件 + EXE）：
  - cookie 库 > 64 KB → 高危；
  - > 32 KB → 提醒；
  - 说明中直接给出 431 机制与清理步骤。
- 附带 `credential-record-bloat`：`~/.dsh/.credentials.yaml` 的 records 累积或重复 key 属于同类问题（另一条独立的启动失败路径）。

## 修复方式

1. **完全退出 DSH**（托盘中也退出）；
2. 备份并删除：
   ```
   %APPDATA%\@deepseek-ai\dsh-desktop\Network\Cookies
   %APPDATA%\@deepseek-ai\dsh-desktop\Network\Cookies-journal
   ```
   （下次启动会自动重建，需重新登录一次）
3. 或使用 EXE：`dsh-doctor.exe clear-cookies` / 菜单 `10`（会先检查 DSH 是否已退出，并自动备份到 `~/.dsh/dsh-doctor-backups/cookies-<时间>/`）。

## 预防

- 每 1~2 个月清理一次 cookie 库（或等待本工具报告 `electron-cookie-bloat`）；
- 在上游修复前，这是避免长期使用后无法启动的唯一方法。

## 对应

- 检查：`electron-cookie-bloat`、`credential-record-bloat`
- 修复：`clear-cookies`（EXE）、`compact-credentials`
- 版本：v0.14.4
