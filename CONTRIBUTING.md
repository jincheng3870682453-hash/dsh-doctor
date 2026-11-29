# 参与贡献

> 维护者为学生，工作日上课，**issue / PR 集中在周末处理**；确认有效的贡献会记入 [CONTRIBUTORS.md](CONTRIBUTORS.md)。

本项目欢迎各类贡献，不要求贡献者具备 DSH 内部开发经验。**实际使用中遇到的问题本身就是有价值的贡献。**

## 可贡献的内容

| 方式 | 适用对象 | 操作 |
|---|---|---|
| **Bug 图鉴条目** | 所有用户 | 在 [bugs/](bugs/) 新增一个 MD，写明现象 / 原因 / 修复方式 / 验证方式，并在 [bugs/README.md](bugs/README.md) 表格中增加一行 |
| **检查包（JSON）** | 能编写 JSON 的用户 | 按 [docs/protocol.md](docs/protocol.md) 编写检查包，放入 `examples/checks/` |
| **修复动作 / 代码** | 开发者 | 修改 `plugin/lib/index.js`，通过测试后提交 PR |
| **文档 / 翻译** | 所有用户 | 欢迎修正 README、docs、UPDATES 的表述 |
| **真机验证** | 有 macOS / Linux 设备的用户 | 运行 Unix 包并反馈报错（目前仅在 Windows 实机验证过） |

## 非代码贡献的图鉴记录方式

报告新问题时，请提供：

1. **症状**：实际看到的原文，建议附截图；
2. **复现步骤**：执行哪些操作后出现；
3. **现场证据**：可直接生成报告，报告已自动脱敏：
   - 面板可用：选择页脚「环境差异报告」，桌面会生成 `dsh-doctor-环境差异-<时间>.md`；
   - 桌面端无法启动：双击 `dsh-doctor.exe diff`（菜单选择 `8`），不依赖 DSH / Node / 网络；
   - 命令行：`node dsh-doctor.mjs diff`；
   - 仅需完整报错：`node dsh-doctor.mjs report`（给 AI 的求助报告）。
4. 已尝试的处理方式及结果。

四项信息齐全后，通常可以定位问题。

> 报告中的用户名、主机名、邮箱、用户主目录会替换为 `user`、`<machine>`、`user@example.com`，
> 但**非用户目录的路径会保留**（例如 `D:\项目名`），这是定位问题所必需的信息。提交前请自行检查。

## issue 模板选择

仓库包含三个模板（`.github/ISSUE_TEMPLATE/`）：

| 模板 | 使用场景 | 必填内容 |
|---|---|---|
| **报个 Bug** | 检查或修复出错，或 DSH 出现新问题 | DSH 版本、操作系统、**插件清单与冲突**、**报错完整原文**、**诊断报告**（`dsh-doctor.exe diff` 生成） |
| **Bug 图鉴投稿**（`.github/ISSUE_TEMPLATE/trap-contribution.yml`） | 已定位根因与修复方式，希望录入 `bugs/` 图鉴 | 标题、现象、原因、修复方式、验证方式 |
| config.yml 中的链接 | 仅需查阅文档 | —— |

报错信息应提供完整内容：将 `DesktopHostFatalError`、`grantWrite (Win32 5)`、堆栈等整段粘贴；如有截图可直接拖入输入框。
诊断报告默认已脱敏，但提交前请自行检查用户名、邮箱与路径。

## 桌面端无法启动时的贡献方式

DSH 完全无法启动时，插件、面板、网页版均不可用，但 `dsh-doctor.exe` 仍可使用：

```
dsh-doctor.exe scan     # 体检，查看报告内容
dsh-doctor.exe diff     # 生成环境差异报告（可提交）
dsh-doctor.exe          # 双击进入菜单
```

将 `diff` 生成的 MD 文件附入 issue，比仅描述无法启动更便于定位。

## 编写检查包

```json
{
  "protocolVersion": 1,
  "id": "my-pack",
  "title": "我踩过的坑",
  "checks": [
    {
      "id": "my-pack:something",
      "title": "现象描述",
      "severity": "high",
      "detect": { "type": "workspace-risky-path" },
      "fix": { "type": "workspace-entry" }
    }
  ]
}
```

放入 `%USERPROFILE%\.dsh\dsh-doctor\checks\` 后立即生效，无需重启。
**不允许**在检查包中编写代码或执行任意命令；这是安全边界，相关 PR 会被拒绝。

## 代码纪律（PR 必读）

1. **默认只读**：新增检查不得写盘；`scan` / `report` 始终无副作用。
2. **可回滚**：任何写操作先备份，修改后复检，失败时自动还原。
3. **失败不抛**：单条检查或修复失败仅降级为 finding，不得影响整个面板或宿主。
4. **无 shell 通道**：检查包只能声明「检测原语 + 内置修复 id」。
5. **幂等**：同一修复执行两次结果一致，第二次应返回「不需要修」。
6. **不改 DSH 安装目录**：仅可修改 `~/.dsh`、工作区 ACL、桌面 ACL 等本机状态。

## 本地开发

```powershell
node tools/cli.mjs scan            # 只读体检
node tools/cli.mjs fix workspace-entry
node tools/cli.mjs report          # 给 AI 的求助报告
node --check plugin/lib/index.js   # 语法检查
```

构建发行包：

```powershell
powershell -File tools/build.ps1                  # Windows：EXE + Unix 包 + 插件 zip
bash tools/package-unix.sh                        # Linux/macOS 包
```

## 将开发版安装到 DSH 进行调试

插件是 **profile 级**的，安装一次后对该 profile 下所有会话生效，重启后仍然有效。

- **桌面端**：侧边栏 → 插件 → 添加，在「添加插件」对话框中填写**本地目录绝对路径**（指向 `plugin/`）。桌面端由 Electron 应用管理包，**无法通过命令行安装**，会提示 `profile "desktop" is managed exclusively by the Electron application`。
- **非桌面 profile**：`dsh plugin --profile web add "D:\path\to\dsh-doctor\plugin"`。内部使用 pnpm，接受包名、本地目录、git 与 tarball，安装后自动加入 `dsh.profile.bundles` 并启用。
- **会话内**：`plugin_manager` 的 `install_bundle`，`target` 填写**绝对目录**。

根 `package.json` 必须声明 `dsh.bundle.patch`，否则会被判定为 `not-a-bundle`。本地目录安装采用 `link:` 语义，修改 `plugin/lib/*.js` 后重启即可生效。

## 测试与 CI

- `ci.yml`：三系统冒烟、PowerShell 冒烟、基于假 DSH 目录的集成修复、30 次压力扫描；
- `build.yml`：云端构建 EXE / Unix 包 / 环境包 / 插件 zip，并对产物实际执行一次 `scan` 与 `dsh-doctor.exe diff`（校验报告结构）；
- 创建 `v*` tag 会自动创建 Release，无需手动上传。

**提交 PR 前请确认 CI 全部通过。** CI 检出的缺陷会先于用户暴露。

## 提交信息

```
fix: 一句话说清修了什么（写"为什么"更好）
feat: 新能力
docs: 文档
chore: 杂项
```

## 发布到 npm（维护者）

插件以 **`dsh-doctor-plugin`** 发布（`dsh-doctor` 为第三方同名包，不要发错）。

```powershell
cd plugin
npm pack --dry-run        # 必须含 lib/scan-worker.mjs，应显示 9 files
npm login --auth-type=web # 账号是安全密钥型 2FA，浏览器里按一下
npm publish --access public --auth-type=web
npm view dsh-doctor-plugin version
```

- 非 TTY 环境下 npm 会隐藏认证 URL，必须在**持久终端**中执行；
- 发布后注册表会先显示 `0.0.0-stage` 占位，约 1 分钟后出现正式版本，`latest` 自动指向该版本；
- 旧账号 `jinchengszj` 曾被 npm 安全自动化冻结，与代码无关，发布使用 `jinchengszj123`。

## 安全与隐私

- 报告**已自动脱敏**（用户名 / 主机名 / 邮箱 / 用户主目录 → `user` / `<machine>` / `user@example.com`），但非用户目录的路径会保留，**提交前请检查**；
- 不要在 issue / PR 中粘贴 token、密钥或凭据文件；
- 发现的漏洞请先私下联系维护者，不要公开利用细节。

## License

本项目使用 **MIT**（见 [LICENSE](LICENSE)）。提交 PR 即表示同意贡献按 MIT 授权。
DSH 私人医生为非官方项目，与深度求索无关。

## 行为准则

就事论事，对事不对人。本项目的目标是减少用户排查问题的时间，不用于比较个人能力。
