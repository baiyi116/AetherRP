# 开发日志 026：ST 角色卡适配第 1 步 —— 统一 TavernHelper 双向通信中间层与内嵌 HTML 代码块渲染

**日期**：2026-12-15  
**阶段**：SillyTavern 富交互角色卡适配 · Step 1（Tier 1 & Tier 2 协议闭环）

---

## 一、本步解决的核心问题

1. **解决《主播模拟器》等互动创角卡提示「未连接酒馆助手」的问题**：
   - 新建统一中间层 [tavernBridge.ts](file:///d:/agy/character%20card/rp-platform/client/src/utils/tavernBridge.ts)，同时服务于 [SandboxedHtmlFrame.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/SandboxedHtmlFrame.tsx)（开场白交互页、正则状态栏）与 [ScriptHost.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ScriptHost.tsx)（后台脚本）；
   - 完整暴露 `window.TavernHelper` 与全局别名：
     - **Tier 1（变量与 MVU 双向持久化）**：`getVariables`、`replaceVariables`、`insertOrAssignVariables`、**`updateVariablesWith`（支持同步/异步回调）** 以及 `Mvu.events` / `Mvu.getMvuData` / `Mvu.setMvuData`；
     - **Tier 2（消息读写与指令事件总线）**：`getChatMessages`、`getLastMessageId`、`getCurrentMessageId`、`setChatMessages`、`triggerSlash`、`eventOn / eventOnce / eventEmit`、`SillyTavern.getContext()`、`SillyTavern.getCurrentChatId()`、`toastr`。
   - 后端新增 `PUT /api/chats/:id/variables`（[chats.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/chats.ts)），前端 [ChatView.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ChatView.tsx) 接收 `aether:th-save-variables` 与 `aether:th-set-messages` 事件，真正将交互页写入的变量与消息修改持久化至 SQLite，并通过 `aether:th-sync` 广播给同页所有 iframe（无需重载表单状态）。
2. **解决《破产大小姐》等 E 类卡 `first_mes` 内嵌 ` ```text <body>...``` ` 代码块未渲染的问题**：
   - 升级 [MessageContent.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/MessageContent.tsx) 的 `splitIframeBlocks`，自动识别 ` ```html / ```text / ```xml ` 中包含完整 HTML 交互结构（`<!doctype / <html / <body / <script` 或 `<style + <div`）的代码块并交由 `SandboxedHtmlFrame` 渲染，普通代码块则保持原样 Markdown 渲染。

---

## 二、构建与实测验证

- `npm run build`（前端 + 后端）零报错通过；
- 自动化接口测试验证 `PUT /api/chats/:id/variables` 与 `GET /api/chats/:id/variables` 双向持久化闭环正常。

---

## 三、下一步计划

待用户实测确认《主播模拟器》创角保存与《破产大小姐》开场渲染正常后，推进 **适配第 2 步**：桥接世界书读写接口（`getCharWorldbookNames` / `getWorldbook` / `updateWorldbookWith`）与局部生成接口（`generate` / `generateRaw` → 副手模型），打通《漫展女友》《-群聊模拟器2.0》等卡。
