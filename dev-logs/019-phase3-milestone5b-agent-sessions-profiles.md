# 开发日志 019：第三阶段里程碑 3.5.5 —— Agent 管家 2.0（多会话持久化、专精写卡预设与参考资产挂载）

**日期**：2026-12-15  
**阶段**：Phase 3 - Milestone 3.5.5（Agent 管家深度增强）

---

## 一、本阶段目标

基于用户对 Agent 管家在实际创作与维护场景中的反馈，将单次临时的管家对话升级为完整的 **多会话 + 专精工作台**：

1. **多会话（Multi-Conversation）持久化与上下文隔离**：
   - 支持新建多个独立 Agent 会话（如「写新角色卡」「整理世界书」「调正则」），全部持久化至 SQLite，切换页面或重启不丢失；
   - 支持一键 **「清理上下文」**（保留当前专精模式与挂载的参考资产），以及对任意消息点击 **「保留到此条（截断后续）」** 精准回溯上下文。
2. **Agent 专精预设（写卡器 / 世界书架构师 / 工匠）与工具分组控制**：
   - 内置 4 套开箱即用的专精模式：
     - `🛠️ 综合平台管家`（全工具开放）
     - `🎭 角色卡写卡器`（注入 SillyTavern V2/V3 角色卡立体人设、反套路行为锚点、防 OOC 与电影感开场白规范，聚焦角色卡与世界书工具）
     - `📚 世界书架构师`（注入条目原子化拆分、关键词触发密度与常驻/按需分层规范）
     - `🧩 正则与插件工匠`（注入正则语法与 `AetherSDK` 沙箱插件开发规范）
   - 支持自由编辑内置预设或新建自定义预设（可直接粘贴社区写卡器 / 世界书生成器提示词），并按 6 大工具组（角色卡 / 世界书 / 正则 / 设置 / 脚本 / 插件）精细控制权限。
3. **手动挂载参考资产（Context Pinning）**：
   - 每个 Agent 会话可手动勾选挂载任意已有角色卡或世界书，将完整设定精准注入给 Agent（方便写同世界观新卡、扩充配套世界书或对齐文风）。

---

## 二、核心实现清单

### 后端新增与改动
- **数据模型与数据库**：
  - [models.ts](file:///d:/agy/character%20card/rp-platform/server/src/types/models.ts) & [database.ts](file:///d:/agy/character%20card/rp-platform/server/src/db/database.ts)：新增 `agent_profiles` 与 `agent_sessions` 两张 SQLite 表及相关类型（`AgentProfile`、`AgentSession`、`AgentToolGroup`）。
- **引擎与路由升级**：
  - [agentEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/agentEngine.ts)：实现 4 套内置专精预设自动初始化、`enabledToolGroups` 动态工具声明过滤，以及 `pinnedCharacterIds` / `pinnedLorebookIds` 完整设定注入。
  - [agent.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/agent.ts)：新增 `/api/agent/profiles` 与 `/api/agent/sessions` 全套 CRUD 及 `/sessions/:id/clear`，并让 `/plan` 与 `/execute` 自动将对话与执行结果持久化回对应会话。

### 前端新增与改动
- [AgentPanel.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/AgentPanel.tsx)：新增左侧多会话侧边栏、顶部专精模式切换器、**「专精预设」管理弹窗**（支持编辑系统提示词与勾选工具组）、**「参考资产」挂载弹窗**、清理上下文按钮、以及消息悬停 **「保留到此条（截断后续）」** 按钮。
- [App.tsx](file:///d:/agy/character%20card/rp-platform/client/src/App.tsx)、[types.ts](file:///d:/agy/character%20card/rp-platform/client/src/types.ts)、[api.ts](file:///d:/agy/character%20card/rp-platform/client/src/api.ts)。

---

## 三、构建与实测验证

1. **全量构建**：`npm run build`（前端 `tsc && vite build` + 后端 `tsc`）零报错通过。
2. **自动化端到端冒烟测试**（端口 `3094` 实测）：
   - 验证 4 套内置专精预设自动初始化就绪；
   - 验证自定义 Agent 预设创建与工具组过滤持久化；
   - 验证多会话创建、挂载参考资产、消息持久化与「清理上下文（保留挂载资产）」全部通过；
   - 测试数据已自动清理。

---

## 四、下一步计划

待用户实测确认里程碑 3.5.5 无误后，推进第三阶段收官补强 **里程碑 3.6：全平台内置 AI 系统提示词统一自定义编辑器**。

---

## 五、补充增强：参考预设挂载与预设编排工具

- 在 `agent_sessions` 新增 `pinned_preset_ids` 字段，支持在「参考资产」弹窗中勾选任意预设，将完整预设条目结构（`identifier / name / role / enabled / zone / content`）注入 Agent 上下文；
- 新增 `presets` 工具组与 3 个安全预设编辑工具：`update_preset_meta`（修改温度/topP/maxTokens/激活状态）、`toggle_preset_block`（开关条目或切换静态缓存区/动态注入区）、`upsert_preset_block`（新增或修改预设提示词条目），并已默认开放给「综合平台管家」模式；
- 已通过全量构建与自动化实测验证。
