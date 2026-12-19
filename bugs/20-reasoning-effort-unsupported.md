# 20 · 推理档位不被本地 chat template 支持：每一轮都 400

- **状态**：已确认
- **类型**：部署环境
- **发现**：2026-12-19 · dsh-doctor v0.16.0 起可检出并修复

## 现象

每轮对话都返回 400，正文一个字也出不来：

```text
400 {"code":400,"message":"reasoning_effort ['max'] is not supported by the chat template,
supported levels: low,high,xhigh","type":"invalid_request_error"}
```

## 原因

本地 llama.cpp 用的 Qwen4 chat template 只认 `low` / `high` / `xhigh`，不认 `max`。
profile 里 provider 的档位映射把 UI 上的 Max 直接映射成了 `max`：

```yaml
            reasoningEfforts:
              low: low
              high: high
              xhigh: xhigh
              max: max        # ← 发出去就是 max，服务端不认
```

同一台机器上的 NVIDIA NIM 实测 `max` / `xhigh` / `high` 全部 200——所以这不是「DSH 不支持 max」，
而是「本地自建端点的模板不支持 max」。按 provider 类型一刀切会误伤云端配置。

## 检测方式

只查回环 provider：档位映射里存在 `max: max` 的模型即为命中；云端 provider 一律不看。

## 修复方式

`fix remap-reasoning-effort`：备份 → 把 `max: max` 改成 `max: xhigh`（UI 上仍然显示 Max，
实际发 xhigh）→ 逐字复检；默认模型的 `reasoningEffort: max` 也会一并改掉。
存量会话同样生效，因为档位是每次请求现读配置。

## 验证方式

`tests/profile-audit.test.mjs`：断言只报本地 provider、云端 provider 不受影响；
断言修复后映射变成 `max: xhigh`、默认模型同步改写、且复检后不再报警。
