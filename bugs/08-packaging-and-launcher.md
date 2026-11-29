# 08 · 发行包与启动器（自身缺陷汇总）

## 现象 / 原因 / 修复方式

| # | 现象 | 原因 | 修复方式 |
|---|---|---|---|
| 1 | 发行包中 CLI 运行时报告 `SyntaxError: Named export ... not found` | 仅复制了 `plugin/lib/index.js`，脱离 `plugin/package.json` 的 `"type":"module"` 后被当作 CommonJS | 发行包统一使用 `index.mjs`（v0.6.2） |
| 2 | 环境包双击 `启动.cmd` 时启动失败或出现乱码 | `.cmd` 带 UTF-8 BOM，`cmd.exe` 将 BOM 作为命令的一部分；中文文件名也可能引发问题 | 改为无 BOM 的 `start.cmd`（v0.8.1） |
| 3 | 更新检查始终提示「有新版本」 | 发行包未包含 `plugin/package.json`，版本被读取为 `0.0.0` | 三个包均包含 `package.json`（v0.8.1） |
| 4 | 插件以 `link:` 安装，仓库移动后失效 | 安装指向本地目录（`D:\新建文件夹\...\plugin`） | 新增 `dsh-doctor-plugin.zip`，解压后由 `install_bundle` 指向解压目录（v0.9.0） |
| 5 | 插件加载器报 `Unexpected token '\uFEFF'` | 本项目脚本使用 `Set-Content -Encoding UTF8` 修改 `package.json`，写入了 BOM | 统一使用 .NET `WriteAllText(..., UTF8NoBOM)`（v0.4.3） |

## 经验

- 含中文或非 ASCII 字符的源码，**始终使用 `[IO.File]::ReadAllText/WriteAllText` + `UTF8Encoding($false)`**，不要使用 `Get-Content/Set-Content`；
- 打包产物必须**在 CI 中实际执行一次**，否则相关问题会先由用户遇到。
