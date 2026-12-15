# 开发日志 009：Phase 2 里程碑 2.3 — 开放式独立状态中心与沙盒 iframe 渲染

- **日期**：2026-12-11
- **阶段**：Phase 2 · Milestone 2.3
- **状态**：已完成构建与自动化实测

---

## 一、已实现的核心能力

1. **楼层绑定防串档数据库设计（`server/src/db/database.ts`）**
   - `status_templates`：开放式状态栏模板库，支持「独立副手模型推演」与「正文标签自动剥离」两种模式，支持绑定任意世界书作为分析规则源（如身体状态规则书），支持自定义标签名、分析提示词与自定义 HTML/CSS 渲染代码，并默认内置 1 套开箱即用的「通用场景与角色状态」模板。
   - `status_snapshots`：按 `message_id`（外键 `ON DELETE CASCADE`）绑定到具体对话楼层，回档删除楼层自动精准回滚，开分支自动精准继承。
2. **双模式状态引擎（`server/src/services/statusEngine.ts`）**
   - **自动识别剥离模式**：自动提取 `<status>`、`<status_bar>`、`<body_record>`、`<state>`、自定义标签块以及含“时间与地点/状态/属性/追踪”标题的 `<details>` 状态栏，原样保留作者的 HTML/CSS 美化；
   - **发给主模型前自动裁剪旧状态**：在 `presetEngine.ts` 组装历史对话时，自动剔除倒数第 `keepRecentInPrompt` 楼之前旧回复里的冗长状态块，大幅节省 Token 并防止模型复读旧状态；
   - **独立副手模型推演模式**：后台异步（或点击「立即推演」）调用副手模型（优先 `statusAnalysis` 覆写槽位），结合绑定世界书规则与上一轮状态，输出结构化 JSON 状态快照。
3. **右侧独立「状态中心」面板 + 安全沙盒 iframe（`client/src/components/StatusPanel.tsx`）**
   - 聊天顶栏新增「状态中心」按钮，右侧展开独立多标签状态面板（与「记忆库」互斥切换）；
   - 开启「从正文视觉区剥离状态块」后，聊天正文区只显示纯净剧情（切「原文」模式仍可随时查看）；
   - 沙盒 iframe（`sandbox="allow-scripts"`）支持自动撑开高度、原样渲染作者美化，并通过 `window.AETHER_STATUS_DATA` 和 `window.aetherSend(text)` 安全桥接支持交互卡片发消息；未写 HTML 时自动用原生结构化卡片优雅渲染 JSON。

---

## 二、实测结果
- `npm run build`（前端 + 后端）零报错通过。
- 端到端自动化验证通过：
  1. 默认模板自动初始化；
  2. 同一条消息中同时包含 `<details>🦊时间与地点</details>` 与 `<body_record>` 时，自动准确抽取为 2 个独立标签页；
  3. 回档删除楼层后，绑定到该楼层的状态快照自动级联清除。
