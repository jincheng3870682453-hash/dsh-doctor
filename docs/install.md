# 安装

插件为 **profile 级**：安装一次后，该 profile 下的所有会话均可使用，重启后保持有效。

## 方式一：npm 包名直接安装（推荐）

已发布至 npm：**`dsh-doctor-plugin`**。

- **应用内**：侧边栏 → 插件 → 添加，在输入框中填入 `dsh-doctor-plugin`，保持默认安装源，点击安装；
- **命令行**：`dsh plugin --profile <name> add dsh-doctor-plugin`；
- **npm 用户**：`npm install dsh-doctor-plugin`。

> 请勿安装 `dsh-doctor`：该名称为第三方同名包（astra3294/dsh-doctor 0.4.3），并非本项目。

## 方式二：本地目录 / 离线安装（npm 不可用时）

1. `git clone` 本仓库后运行 `powershell -File tools/build.ps1`，从 `dist/release/dsh-doctor-plugin.zip` 取得本地插件包；或在仓库 `Actions` 的成功构建中下载 `dsh-doctor-pluginzip` artifact。**该 artifact 不在 GitHub Release 的三个公开下载资产中**；解压至固定目录（不建议放在桌面）；
2. 侧边栏 → 插件 → 添加，填入**解压后的绝对目录**；
3. 「安装源」（中国大陆镜像源）对本地目录没有影响，保持默认；
4. 点击安装。安装后默认启用，侧边栏出现「私人医生」；若未立即生效，重启一次 DSH。

对话框中的黄色提示「插件在本机以你的权限运行」是所有插件的通用警告。本工具的全部代码位于仓库内，默认只读，修改前先备份，可自行审查。

> **请勿直接填写本仓库的 GitHub 地址**：bundle 位于 `plugin/` 子目录，仓库根目录不是 package，会被判为 `not-a-bundle`。如需通过 GitHub 地址安装，先 `git clone`，再填写 `...\dsh-doctor\plugin`。

## 方式三：命令行（web / tui 等非桌面 profile）

```bash
dsh plugin --profile web add "D:\path\to\dsh-doctor\plugin"
```

内部使用 pnpm，接受**包名、本地目录、git 地址、tarball**；安装完成后自动加入 `dsh.profile.bundles` 并启用。

> 桌面端（`desktop` profile）由 Electron 应用独占，命令行会被拒绝：`profile "desktop" is managed exclusively by the Electron application`。桌面端请使用应用内安装。

## 方式四：在会话中由 AI 安装

向 AI 说明「把这个目录装成插件：`D:\dsh-doctor-plugin`」，AI 会调用 `plugin_manager` 的 `install_bundle`。

> 插件包根目录的 `package.json` 必须声明 `dsh.bundle.patch`（本仓库已声明），否则会被判为 `not-a-bundle`。
> 开发时可将仓库的 `plugin/` 目录作为本地目录安装（`link:` 语义，修改代码后重启生效；**目录不可移动或删除**）。

## 桌面端完全无法启动时

DSH 无法启动、面板无法打开、网页版也无法进入时，插件功能均不可用。可直接使用 EXE（见 README 顶部）：

| 用途 | 操作 |
|---|---|
| 一键修复 | 菜单 `1` |
| 体检 | `dsh-doctor.exe scan`，或菜单 `2` |
| 修复桌面图标 | 菜单 `3` |
| 生成环境差异报告（可提交 issue） | `dsh-doctor.exe diff`，或菜单 `9` |

面板与 `dsh-doctor.exe diff` 均执行基线对比与脱敏，但分别由 JS 和 PowerShell 实现，检查细节可能不同。三套实现的能力边界见 [compatibility.md](compatibility.md)。

## 零环境

- Windows 自包含 `dsh-doctor.exe`：无需安装 Node，也无需命令行；
- 无 Node 环境：`dsh-doctor-env-win-x64.zip`，自带 `node.exe` + `start.cmd`；
- Linux / macOS：`dsh-doctor-unix.tar.gz`（需要 Node ≥18）。

另有 `doctor-sys.exe`：以 Rust 编写的底层原语引擎（ACL / 完整性标签 / 进程 / 端口 / 通知，JSON over stdio），适用于需要直接操作底层或构建守护进程的场景，协议见 [doctor-sys/README.md](../doctor-sys/README.md)。
