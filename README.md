# DSH Doctor · DSH 私人医生

<div align="center">

<img src="assets/logo.svg" width="96" alt="DSH 私人医生" />

[更新记录](UPDATES.md) · [Bug 图鉴](bugs/README.md) · [贡献者清单](CONTRIBUTORS.md) · [参与贡献](CONTRIBUTING.md)

[![Version](https://img.shields.io/badge/Version-0.16.0-4D6BFE)](https://github.com/jincheng3870682453-hash/dsh-doctor/releases)
[![npm](https://img.shields.io/npm/v/dsh-doctor-plugin?label=npm&color=4D6BFE)](https://www.npmjs.com/package/dsh-doctor-plugin)
[![Release](https://img.shields.io/github/v/release/jincheng3870682453-hash/dsh-doctor?label=Download&color=4D6BFE)](https://github.com/jincheng3870682453-hash/dsh-doctor/releases)
[![CI](https://img.shields.io/github/actions/workflow/status/jincheng3870682453-hash/dsh-doctor/ci.yml?label=CI&logo=github&color=4D6BFE)](https://github.com/jincheng3870682453-hash/dsh-doctor/actions)
[![License](https://img.shields.io/badge/License-MIT-4D6BFE)](LICENSE)
[![Contributors](https://img.shields.io/badge/Contributors-Relax%20%7C%20yuki-4D6BFE)](CONTRIBUTORS.md)

</div>

---

## 概述

DSH Doctor（DSH 私人医生）是针对 DSH 桌面端已知故障的本地诊断与修复工具。它在本机检查 DSH 的运行时状态、profile、工作区与桌面权限，对可安全修复的项执行带备份的修复，并生成可提交的脱敏诊断报告。Windows 发行版不依赖 DSH 能否启动，也不需要预装 Node。

## 能力范围

| 能力 | 说明 |
|---|---|
| 检查 | 只读扫描本机 DSH 状态，每条结论附路径与原始证据；能力清单见 [docs/fixable.md](docs/fixable.md)，检查项与备份位置见 [docs/catalog.md](docs/catalog.md)。 |
| 修复 | 文件与 ACL 修复遵循备份、最小改动、立即复检的流程，失败时报告恢复结果；结束进程、刷新外壳等不可回滚操作会单独提示并确认。 |
| 自动巡检 | 插件启用后，后台每 30 秒检查桌面完整性标签，在被降级时恢复并通知外壳刷新图标（不重启资源管理器），同时隔离 profile 中重复的宿主包。 |
| 兼容保护 | DSH 0.3.0 起按官方 `compatibility.json` 显示被内核版本保护的插件；写入或撤销精确版本豁免，插件升级后自动重新判定。 |
| 升级兜底 | 自动保存 profile 配置快照并支持恢复；桌面端无法启动时可从「工具」启动官方 rescue profile 安全模式。 |
| 报告 | 生成面向 issue 或 AI 的脱敏报告，包括求助报告与环境差异报告。 |
| 备用接管 | 桌面端无法恢复时，生成交接报告并启动使用独立端口的网页版 DSH 实例。 |

## 使用入口

### 插件

DSH 可正常启动时，优先使用插件面板。

- 应用内安装：侧边栏 → 插件 → 添加，安装源保持默认，在输入框中填写包名 `dsh-doctor-plugin`。
- 命令行安装（非桌面 profile）：`dsh plugin --profile <name> add dsh-doctor-plugin`。
- 离线或本地目录安装：先 `git clone` 本仓库，在「添加插件」中填写 `...\dsh-doctor\plugin` 的绝对路径。仓库根目录不是 npm 包，不能直接填写仓库的 GitHub 地址。
- 桌面端（`desktop` profile）的插件安装由 Electron 应用管理，命令行方式不可用。
- `dsh-doctor` 是第三方同名包，与本项目无关，不应安装。

安装后默认启用，侧边栏出现「私人医生」；未立即生效时重启一次 DSH。详细说明见 [docs/install.md](docs/install.md)。

### 独立发行包

DSH 无法启动时，从 [Releases](https://github.com/jincheng3870682453-hash/dsh-doctor/releases) 下载对应发行包。公开下载仅包含以下 3 个文件：

| 系统 | 下载 | 用法 |
|---|---|---|
| Windows | `dsh-doctor.exe` | 双击运行，菜单：`1` 一键修复、`2` 体检、`3` 修桌面图标、`8` 起网页版、`9` 生成环境差异报告 |
| Windows（未安装 Node） | `dsh-doctor-env-win-x64.zip` | 解压后双击 `start.cmd`（自带 Node） |
| Linux / macOS | `dsh-doctor-unix.tar.gz` | 解压后运行 `./dsh-doctor.sh`（需要 Node ≥18） |

`doctor-sys.exe` 与 `dsh-doctor-native.exe` 是内部组件，不作为下载项发布。

体检、修复与差异报告生成在本机完成，不访问网络；起网页版实例时，若本机没有兼容版本的 `dsh`，会通过 npx 下载运行时。生成的报告已自动脱敏，可直接提交 issue 或交给 AI 分析。需要写文件或修改权限时应在桌面双击运行；在 DSH 沙箱终端中运行可能受到写操作限制，EXE 会打印报告并提示手动复制。

### 命令行

插件与命令行的 JS 扫描器共用同一套检查与修复实现。仓库内使用 `node tools/cli.mjs`（需要 Node ≥18）：

```
node tools/cli.mjs scan        # 只读体检
node tools/cli.mjs fix <id>    # 执行单项修复
node tools/cli.mjs fix-all     # 执行可安全自动修复的项
node tools/cli.mjs report      # 输出求助报告
node tools/cli.mjs diff        # 生成环境差异报告
node tools/cli.mjs history     # 查看修复记录
node tools/cli.mjs version     # 输出版本号
```

不带参数进入交互菜单。Unix 发行包解压后以 `./dsh-doctor.sh scan` 等形式调用同一 CLI；Windows EXE 支持 `dsh-doctor.exe scan`、`dsh-doctor.exe diff`，菜单中提供一键修复、体检、修桌面图标、起网页版与生成环境差异报告。

## 安全与边界

- 检查与修复在本机执行，诊断数据和生成的报告不上传至外部服务；「检查更新」会请求 GitHub Releases API，插件安装与升级由 npm / pnpm 完成。
- 默认只读。修复遵循备份、最小改动、立即复检的流程；失败时恢复并报告结果。结束进程与刷新外壳等操作不可回滚，执行前会单独提示。
- 不提供 shell 通道：社区检查包只能声明检测原语与内置修复 id，不能执行任意命令。
- 不修改 DSH 安装目录，不注册系统服务或驱动；文件与 ACL 类改动可通过备份回滚。
- 报告自动脱敏：用户名、主机名、邮箱、用户主目录替换为 `user`、`<machine>`、`user@example.com`；其他路径、token、Cookie 等仍需人工检查。
- 插件自动巡检可通过环境变量 `DSH_DOCTOR_AUTOFIX=0` 关闭。

## 支持范围

| 平台 | 可用入口 | 说明 |
|---|---|---|
| Windows | 插件、`dsh-doctor.exe`、环境包、JS CLI | 主要支持平台；ACL、完整性标签、Explorer 图标刷新等 Windows 专属能力仅在此平台提供。 |
| macOS / Linux | Unix 发行包（Node ≥18）、JS CLI | 覆盖文件、配置与报告类能力，不包含 Windows ACL 与完整性标签相关能力。Unix 发行包尚未在真机桌面环境完整验证，验证状态见 [bugs/unverified.md](bugs/unverified.md)。 |

插件、EXE 与 Rust 引擎是三套独立实现，能力不完全等价，差异见 [docs/compatibility.md](docs/compatibility.md)。

## 文档

| | |
|---|---|
| [docs/install.md](docs/install.md) | 安装方式（npm / 本地 zip / 命令行 / AI 辅助）与桌面端限制 |
| [docs/for-contributors.md](docs/for-contributors.md) | 面向贡献者的架构速览：架构图、体检/修复流水线、运行时划分、新增检查的方式 |
| [docs/recovery.md](docs/recovery.md) | 文件被 DSH 删除后的恢复顺序：Git / 卷影副本 / 回收站 / 恢复软件 / 防复发 |
| [docs/fixable.md](docs/fixable.md) | 修复清单：按现象列出可修复项与只检查项，附根因 |
| [docs/traps.md](docs/traps.md) | 已确认的故障模式（23 类），含根因与手工修法 |
| [bugs/](bugs/README.md) | 问题目录（Bug 图鉴）：已复现的问题与[疑似未验证清单](bugs/unverified.md) |
| [UPDATES.md](UPDATES.md) | 更新记录：每个版本的内容与升级方式 |
| [HANDOFF.md](HANDOFF.md) | 交接文档：专项清单、架构、发布手册与已知风险 |
| [docs/baseline.md](docs/baseline.md) | 环境差异报告：与标准 DSH 的差异及提交方式 |
| [docs/catalog.md](docs/catalog.md) | 检查目录：每项检查、备份位置与验证方式 |
| [docs/compatibility.md](docs/compatibility.md) | JS / PowerShell / Rust 三套实现的能力差异 |
| [docs/protocol.md](docs/protocol.md) | 社区检查包协议：以 JSON 声明检查 |
| [doctor-sys/README.md](doctor-sys/README.md) | Rust 原语引擎：协议、15 个原语、Windows 硬规则 |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 参与贡献：问题反馈、检查包、PR |
| [CHANGELOG.md](CHANGELOG.md) | 技术变更明细 |

## 贡献者清单

[CONTRIBUTORS.md](CONTRIBUTORS.md) 记录问题报告、处理节奏与收录方式。

项目由学生维护，工作日用于上课，issue 与 PR 通常集中在周末处理。

## 问题反馈与贡献

- 提交问题：[新建 issue](https://github.com/jincheng3870682453-hash/dsh-doctor/issues/new/choose)。模板要求提供 DSH 版本、操作系统、插件冲突、完整报错，以及 `dsh-doctor.exe diff` 生成的脱敏诊断报告。
- 提交贡献：按 [CONTRIBUTING.md](CONTRIBUTING.md) 将已定位的问题整理为 [bugs/](bugs/README.md) 条目；检查包以 JSON 声明，协议见 [docs/protocol.md](docs/protocol.md)。

## License

[MIT](LICENSE) · 非官方项目，与深度求索无关
