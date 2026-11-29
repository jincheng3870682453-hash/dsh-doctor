# 贡献者

本项目的修复案例来自用户提交的现场报告。

## 代码贡献入门

**[给贡献者的架构速览（docs/for-contributors.md）](./docs/for-contributors.md)**：包含架构图、一次检查/修复的执行路径、插件/EXE/Rust 三套运行时、新增检查的步骤与工程约定，约 10 分钟可了解项目结构。

## 项目作者

学生。工作日上课，**issue / PR 一般集中在周末处理**；收到的消息会记录，无需催促。

## 贡献者

### Relax

- 身份：社区用户（截图中的显示名为 "Relax"；如不希望公开该名称，可通过 issue 申请改为化名或匿名）；
- 贡献：报告**「授予 DSH 过多权限，导致误删部分文件」**；
- 影响：
  - v0.13.5 新增 [`permission-too-broad`](docs/catalog.md) 检查，扫描所有 `danger-full-access` 的会话；
  - 新增 [docs/recovery.md](docs/recovery.md)：文件被删除后的恢复顺序（Git → 卷影 / 文件历史 / 网盘 → 回收站 → 恢复软件）；
  - `bugs/unverified.md` 增加 U13 条目。

### yuki

- 身份：社区用户（名字按本人要求写作小写 **yuki**）；
- 贡献：提交了完整的启动崩溃排障报告，定位到根因是 **profile 注册的 stdio MCP server 加载失败会导致 host 直接退出**（`mcp-media.js` 作用域缺陷），并发现 **DSH 重启更换端口、外部桥接仍连接旧端口** 的静默故障；
- 影响：
  - v0.13.9 新增 [`mcp-entry-broken`](docs/catalog.md) 检查（JS + PS 双端）；
  - `docs/traps.md` 增加 #19（MCP 加载失败 / 作用域缺陷示例）；
  - 记录「端口漂移」类问题：外部桥接需自行轮询 `baseUrl`，本工具不自动修改外部配置。

## 贡献者徽章

被采纳的贡献者可将以下徽章用于个人主页、仓库或文章：

[![DSH 私人医生 · 贡献者](https://raw.githubusercontent.com/jincheng3870682453-hash/dsh-doctor/main/assets/contributor-badge.svg)](https://github.com/jincheng3870682453-hash/dsh-doctor/blob/main/CONTRIBUTORS.md)

Markdown 复制：

```markdown
[![DSH 私人医生 · 贡献者](https://raw.githubusercontent.com/jincheng3870682453-hash/dsh-doctor/main/assets/contributor-badge.svg)](https://github.com/jincheng3870682453-hash/dsh-doctor/blob/main/CONTRIBUTORS.md)
```

## 列入贡献者的方式

非代码贡献同样可以列入：

- 提交可复现的 issue（症状 + 版本 + 系统 + 完整报错 + 已脱敏报告）；
- 补充一条问题记录或一段恢复步骤；
- 编写 JSON 检查包，或通过 PR 提交一条检查/修复；
- 协助确认问题复现。

确认有效后会加入本文件，并注明贡献内容。
