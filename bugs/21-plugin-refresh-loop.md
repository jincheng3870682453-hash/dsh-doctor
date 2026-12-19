# 21 · 第三方插件的刷新循环：宿主吃满一个核，界面整体卡死

- **状态**：已确认
- **类型**：插件缺陷
- **发现**：2026-12-19 · dsh-doctor v0.16.0 起可检出（报告）

## 现象

桌面版窗口还在，但整个界面无响应。进程采样显示宿主进程稳定占满一个 CPU 核：

```text
修前：+4.06s / 4s（满核）
修后：+0.08 ~ +0.16s / 5s
```

## 原因

`dsh-our-free-model` 里有个没初始化的缓存变量：

```js
let nativeModels
let nativeModelTraeMaxContext                    // ← 永远是 undefined
const readNativeTraeMaxContext = () => readTraeMaxContextPreference(...)
if (readNativeTraeMaxContext() === nativeModelTraeMaxContext) return   // false !== undefined，不成立
await nativeModels.refresh()                      // → emitTopology → 又触发刷新 → 无限循环
```

缓存变量只在真正派发过 TRAE 请求时才会被写入；本机没有 TRAE 账号，缓存永远是 `undefined`，
早退永远不触发。每一轮 `refresh` 都会把整份 provider 描述 `structuredClone` 一遍（CPU 采样里占 35.7%）。

## 检测方式

两层：

1. **症状层**：1.5 秒采样里宿主进程吃掉超过 1.2 秒 CPU 时间，即认定占满了一个核。
2. **指纹层**：已知缺陷插件表留源码指纹（未初始化的 `let nativeModelTraeMaxContext`），
   认出来就直接点名，不用再现场剖析。

宿主开着 CDP 调试口（启动日志里会打印 devtools URL），必要时可以直接对宿主 V8 做 CPU 采样定位调用栈。

## 修复方式

doctor 不改第三方代码，只报告。修法是上游一行：

```diff
-  let nativeModelTraeMaxContext
+  let nativeModelTraeMaxContext = readNativeTraeMaxContext()
```

补丁打在 `node_modules` 里，重装插件会被覆盖，最终必须提交到上游仓库
（`Ebony-Vinyl/dsh-our-free-model`）。

## 验证方式

`tests/profile-audit.test.mjs`：写入带缺陷指纹的插件文件，断言能认出并给出 fixId 为 null（只报告）；
写入打过补丁的版本，断言不再报警。CPU 判据用采样结果单独断言：空闲不报、占满一个核必报。
