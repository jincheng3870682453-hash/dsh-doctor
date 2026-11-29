# 基线：标准 DSH 的判定标准

本工具的**环境差异报告**会将用户机器与 [`baseline/expected.json`](../baseline/expected.json) 比较，输出：

1. **环境快照**（版本、目录、profile、依赖、进程、崩溃日志数量）；
2. **差异列表**（与基线不符的地方，按严重度排序）；
3. **后端报错摘录**（崩溃日志首行、致命错误原文）；
4. **提交信息**（生成桌面 Markdown 文件，用户可直接提交 issue/PR）。

## 基线包含的内容

| 类别 | 基线判断 |
|---|---|
| 运行时 | Node 主版本、Electron 主版本（仅记录，不作硬性要求） |
| profile | 必须包含 `dsh-base` / `dsh-web-app`；`dependencies` 不得含宿主包；`node_modules` 顶层不得出现宿主包副本 |
| 工作区 | 不得注册用户目录 / 桌面 / 文档 / 下载 / 盘根 |
| 桌面完整性 | 必须为 Medium（Low 会导致图标变白） |
| patch 层 | `cordis.patch.yml` 不应为空（除非从未配置过） |
| 会话 | 不应出现 v4 拒收的 `kind:"plugin"` |
| 崩溃日志 | 记录数量与最近首行，作为"后端报错"证据 |

## 版本号不作为硬性判定项

DSH 使用 nightly 通道，版本每日变动。基线仅判断**结构性问题**（宿主包副本、越权工作区、权限降级），版本号仅作为快照记录，供维护者对照。

## 报告的使用方式

```
node dsh-doctor.mjs diff        # CLI：生成差异报告并写到桌面
dsh-doctor.exe diff             # Windows EXE：同上（无 Node 环境）
```

面板页脚同样提供「环境差异报告」按钮。

生成桌面上的 `dsh-doctor-环境差异-<时间>.md` 后：

- 寻求帮助：将内容粘贴到 issue 或浏览器中的 AI 对话；
- 参与贡献：按 [CONTRIBUTING.md](../CONTRIBUTING.md) 整理为 bug 图鉴条目或检查包；
- 报告已**自动脱敏**：用户名 / 主机名 / 邮箱 / 用户主目录替换为 `user`、`<machine>`、`user@example.com`，目录结构保留以便定位。

## 脱敏规则

| 原始 | 输出 |
|---|---|
| `C:\Users\张三\...` | `C:\Users\user\...` |
| `/home/zhangsan/...` | `/home/user/...` |
| `/Users/zhangsan/...`（macOS） | `/Users/user/...` |
| 散落在日志中的当前用户名 | `user` |
| 当前主机名 | `<machine>` |
| `name@example.com` | `user@example.com` |

非用户目录的路径（如 `D:\项目名`）会保留，这是定位问题的必要信息。
