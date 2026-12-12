# DSH Doctor · DSH 私人医生（插件包）

本包是 DSH 私人医生的插件发行形态，npm 包名为 `dsh-doctor-plugin`，用于在 DSH 可启动时检查并修复桌面端已知故障。覆盖现象包括桌面图标变白、桌面闪烁、白屏与启动崩溃；相关成因包括完整性标签损坏、ACL、进程失控、profile 宿主包重复与工作区注册。检查与修复在本机执行，诊断数据不上传至外部服务。

## 能力

| 能力 | 说明 |
|---|---|
| 检查 | 体检本机 DSH 状态，每条结论附路径与原始证据，默认只读。 |
| 修复 | 对可安全修复的项执行一键修复：先备份、按最小改动执行、完成后立即复检，失败时还原并报告结果。结束进程、移除工作区等不可回滚或高风险操作单独确认。 |
| 自动巡检 | 后台每 30 秒检查桌面完整性标签并在被降级时恢复，同时自动隔离 profile 中重复的宿主包。 |
| 兼容保护 | 读取 DSH 0.3.0 官方 `compatibility.json`，显示被内核版本保护的插件，可逐个允许运行或撤销放行。 |
| 升级兜底 | 自动保存 profile 配置快照并支持恢复；可启动官方 rescue profile 安全模式。 |
| 报告 | 生成求助报告与环境差异报告，已自动脱敏，可用于提交 issue 或交给 AI。 |
| 备用接管 | 桌面端无法恢复时，生成交接报告并启动使用独立端口的网页版 DSH 实例。 |

## 安装

### 应用内安装（桌面端）

侧边栏 → 插件 → 添加，在对话框中填写包名 `dsh-doctor-plugin`，安装源保持默认。安装后默认启用，侧边栏出现「私人医生」；未立即生效时重启一次 DSH。

桌面端（`desktop` profile）的插件安装由 Electron 应用管理，命令行方式不可用。

### 命令行安装（非桌面 profile）

```bash
dsh plugin --profile web add dsh-doctor-plugin
```

作为依赖安装：`npm install dsh-doctor-plugin`。该方式只写入依赖，不会在桌面端自动启用，桌面端请使用应用内安装。

`dsh-doctor` 是第三方同名包，与本项目无关，不应安装。仓库根目录不是 npm 包，离线安装需先 `git clone` 并指向 `plugin/` 目录，不能直接使用仓库的 GitHub 地址。

### 独立发行包（DSH 无法启动时）

Windows 发行包不需要 Node，也不需要 DSH 能启动。从 [Releases](https://github.com/jincheng3870682453-hash/dsh-doctor/releases) 下载，公开下载仅包含以下 3 个文件：

| 系统 | 下载 | 用法 |
|---|---|---|
| Windows | `dsh-doctor.exe` | 双击运行，菜单：`1` 一键修复、`2` 体检、`3` 修桌面图标、`8` 起网页版、`9` 生成环境差异报告 |
| Windows（未安装 Node） | `dsh-doctor-env-win-x64.zip` | 解压后双击 `start.cmd`（自带 Node） |
| Linux / macOS | `dsh-doctor-unix.tar.gz` | 解压后运行 `./dsh-doctor.sh`（需要 Node ≥18） |

`doctor-sys.exe` 与 `dsh-doctor-native.exe` 是内部组件，不作为下载项发布。

需要写文件或修改权限时应双击运行；在 DSH 沙箱终端中运行可能受到写操作限制，EXE 会打印报告并提示手动复制。

### 命令行

仓库内与 Unix 发行包提供基于同一 JS 扫描器的命令行入口：`node tools/cli.mjs scan`（仓库，需要 Node ≥18）、`./dsh-doctor.sh scan`（Unix 发行包）。常用子命令包括 `scan`、`fix <id>`、`fix-all`、`report`、`diff`、`history`、`version`；不带参数进入交互菜单。

## 安全与边界

- 检查与修复在本机执行，诊断数据与生成的报告不上传至外部服务；「检查更新」会请求 GitHub Releases API。
- 默认只读；修复遵循备份、最小改动、立即复检的流程，失败时还原并报告结果。
- 结束进程、刷新外壳等操作不可回滚，执行前会单独提示。
- 不提供 shell 通道：社区检查包只能声明检测原语与内置修复 id，不能执行任意命令。
- 不修改 DSH 安装目录，不注册系统服务或驱动；文件与 ACL 类改动可通过备份回滚。
- 报告自动脱敏：用户名、主机名、邮箱、用户主目录替换为 `user`、`<machine>`、`user@example.com`；其他路径、token、Cookie 等仍需人工检查。
- 自动巡检可通过环境变量 `DSH_DOCTOR_AUTOFIX=0` 关闭。

## 支持范围

| 平台 | 可用入口 | 说明 |
|---|---|---|
| Windows | 插件、`dsh-doctor.exe`、环境包、JS CLI | 完整能力，包含 ACL、完整性标签与 Explorer 图标刷新等 Windows 专属功能。 |
| macOS / Linux | Unix 发行包（Node ≥18）、JS CLI | 覆盖文件、配置与报告类能力，不包含 Windows 专属功能；Unix 发行包尚未在真机桌面环境完整验证，验证状态见 [bugs/unverified.md](https://github.com/jincheng3870682453-hash/dsh-doctor/blob/main/bugs/unverified.md)。 |

插件、EXE 与 Rust 引擎是三套独立实现，能力不完全等价，差异见 [docs/compatibility.md](https://github.com/jincheng3870682453-hash/dsh-doctor/blob/main/docs/compatibility.md)。

## 更多

- 仓库首页：[jincheng3870682453-hash/dsh-doctor](https://github.com/jincheng3870682453-hash/dsh-doctor)
- 更新记录：[UPDATES.md](https://github.com/jincheng3870682453-hash/dsh-doctor/blob/main/UPDATES.md)
- 问题目录：[Bug 图鉴](https://github.com/jincheng3870682453-hash/dsh-doctor/blob/main/bugs/README.md)
- 参与贡献：[CONTRIBUTING.md](https://github.com/jincheng3870682453-hash/dsh-doctor/blob/main/CONTRIBUTING.md)
- 贡献者清单：[CONTRIBUTORS.md](https://github.com/jincheng3870682453-hash/dsh-doctor/blob/main/CONTRIBUTORS.md)
- 许可证：[MIT](https://github.com/jincheng3870682453-hash/dsh-doctor/blob/main/LICENSE)

MIT · 非官方项目，与深度求索无关
