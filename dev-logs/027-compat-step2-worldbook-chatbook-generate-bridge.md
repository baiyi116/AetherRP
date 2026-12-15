# 开发日志 027：ST 角色卡适配第 2 步 —— 世界书 / Chatbook 读写桥接与局部 AI 生成桥接

**日期**：2026-12-15  
**阶段**：SillyTavern 富交互角色卡适配 · Step 2（Tier 3 协议闭环）

---

## 一、《-群聊模拟器2.0》与《漫展女友》修改世界书机制对比

- **底层修改 API 完全相同**：两张卡修改条目时都调用同一个酒馆助手核心函数 `TavernHelper.updateWorldbookWith(worldbookName, updaterFn)`。
- **操作目标不同**：
  - **`-群聊模拟器2.0`**：按固定名称直接修改角色卡自带的主世界书（如批量调整条目的递归防触发）；
  - **`漫展女友`**：先调用 **`getOrCreateChatWorldbook('current')`** 为当前对话创建/获取一本专属 Chatbook（仅绑定当前对话、不污染角色卡默认世界书），再调用 `updateWorldbookWith` 把新生成的角色信息写入该专属世界书，同时通过 `getCharWorldbookNames('current')` + `getWorldbook` 读取角色卡主世界书设定。

---

## 二、本步核心实现

1. **后端新增 Tier 3 桥接路由**（[chats.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/chats.ts)）：
   - `GET /api/chats/:id/th-worldbooks`：返回当前对话角色卡主世界书、附加世界书与对话专属 Chatbook 名称；
   - `POST /api/chats/:id/th-worldbooks/chat-book`：实现 `getOrCreateChatWorldbook('current')`，自动创建/复用 `【对话专属】<对话标题> 衍生设定集`（`enabled_global = 0`，仅绑定当前对话 `active_lorebook_ids`）；
   - `GET/PUT /api/chats/:id/th-worldbooks/entries`：实现 AetherRP `LorebookEntry` 与 TavernHelper `WorldbookEntry`（含 `strategy.keys / strategy.type / position / recursion`）的双向无损转换与持久化；
   - `POST /api/chats/:id/th-generate`：实现 `generate` / `generateRaw` 局部 AI 生成桥接，默认走副手模型。
2. **前端异步 RPC 桥接**（[tavernBridge.ts](file:///d:/agy/character%20card/rp-platform/client/src/utils/tavernBridge.ts)、[ChatView.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ChatView.tsx)、[SandboxedHtmlFrame.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/SandboxedHtmlFrame.tsx)）：
   - 在 iframe 内新增基于 `postMessage` + `reqId` Promise 的轻量 RPC 通道，向 `window.TavernHelper` 与全局暴露 `getCharWorldbookNames`、`getChatWorldbookName`、`getOrCreateChatWorldbook`、`getWorldbook`、`replaceWorldbook`、`updateWorldbookWith`、`createWorldbookEntries`、`getPreset`、`generate`、`generateRaw`。

---

## 三、构建与实测验证

- `npm run build`（前端 + 后端）零报错通过；
- 自动化端到端实测验证 `getOrCreateChatWorldbook` 创建非全局对话专属世界书、`PUT/GET` 写入并回读 TavernHelper 格式条目、以及 `getThWorldbooks` 暴露 `chatBookName` 全部通过（测试数据已自动清理）。

---

## 四、下一步计划

待用户实测确认《漫展女友》《-群聊模拟器2.0》等卡后，推进 **适配第 3 步（终步）**：后端接入轻量 **EJS 模板求值**（兼容 `ST-Prompt-Template` 42 张 A 类重型卡），前端沙箱按需补齐本地 Vue / Zod 并攻克《深渊协奏曲》状态栏图片上传写回。
