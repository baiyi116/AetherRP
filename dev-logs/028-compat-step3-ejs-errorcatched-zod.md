# 开发日志 028：ST 角色卡适配第 3 步（终步）—— 原生 EJS 模板求值引擎、`errorCatched` 与《深渊协奏曲》状态栏上传收口

**日期**：2026-12-15  
**阶段**：SillyTavern 富交互角色卡适配 · Step 3（A 类 42 张重型卡全栈收口）

---

## 一、本步核心突破

1. **攻克《深渊协奏曲》状态栏「上传图片 / 背景图 / 立绘」无法工作的根因**：
   - 排查《深渊协奏曲》164KB `新版状态栏` 与 84KB `新立绘手机状态栏` 源码，定位到初始化入口均写了 `$(errorCatched(init));`；
   - 由于沙箱缺少酒馆助手全局工具函数 `errorCatched`，脚本在 `init()` 运行前即抛出 `ReferenceError: errorCatched is not defined`，导致后续所有 IndexedDB 初始化、`#uploadBgBtn`、`#portrait-input` 文件上传事件监听全部未能绑定！
   - 在 [tavernBridge.ts](file:///d:/agy/character%20card/rp-platform/client/src/utils/tavernBridge.ts) 中补齐 `window.errorCatched` 容错包装器以及轻量 `window.z`（Zod 链式兜底代理，消除 `z is not defined`），瞬间打通状态栏初始化与图片上传功能。
2. **原生内置安全 EJS 提示词模板引擎（兼容 `ST-Prompt-Template`，覆盖 42 张 A 类重型卡）**：
   - 新增 [ejsEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/ejsEngine.ts)：
     - 无 `<%` 快速跳过（零额外开销）；
     - 支持标准 `<% ... %>`、`<%= ... %>`、`<%- ... %>`、`<%_ ... _%>`、`<%# 注释 %>`；
     - 在 50ms 超时的隔离 `node:vm` 沙箱中执行，原生提供 `getvar` / `setvar` / `stat_data` / `variables` / `user` / `char` / `_.get` / `_.has` / `_.isEmpty`；
     - 遇到异常或畸形语法时自动安全回退原文本，绝不阻塞主对话发送。
   - 已接入 [presetEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/presetEngine.ts)，在装配世界书与角色设定时自动结合当前对话最新 MVU 变量（`getLatestChatVariables`）动态求值。

---

## 二、构建与实测验证

- `npm run build`（前端 + 后端）零报错通过；
- 单元测试实测验证 `evaluateEjsTemplate` 的条件分支（`getvar('stat_data.好感')`）、变量插值（`<%= ... %>`）、注释剔除与畸形语法安全降级全部通过。

---

## 三、SillyTavern 兼容层 3 步路线全线完工总结

- **Step 1**：统一 `TavernHelper` 双向中间层（`getVariables / replaceVariables / insertOrAssignVariables / updateVariablesWith / Mvu / getChatMessages(swipes) / setChatMessage / triggerSlash / #send_textarea`）+ 内嵌 HTML 代码块渲染 → 打通《主播模拟器》《漫展女友》《-群聊模拟器2.0》《县城》《迷失东京》。
- **Step 2**：Tier 3 异步 RPC 世界书与 Chatbook 桥接（`getCharWorldbookNames / getOrCreateChatWorldbook / getWorldbook / updateWorldbookWith`）+ 局部生成桥接（`generate / generateRaw`）。
- **Step 3**：原生安全 EJS 模板求值（兼容 42 张 A 类 `ST-Prompt-Template` 卡）+ `errorCatched` & `window.z` 补齐（打通《深渊协奏曲》状态栏初始化与图片上传）。
