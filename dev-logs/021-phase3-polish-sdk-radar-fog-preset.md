# 开发日志 021：蓝图细节收口补丁（AetherSDK 变量透传、脚本冲突雷达、实体防全知与 Agent 新建预设）

**日期**：2026-12-15  
**阶段**：Phase 3 收口打磨（补齐 4 项蓝图“最后一公里”细节）

---

## 一、本次补齐的 4 项细节

1. **扩展插件 `AetherSDK` 实装 `read_variables` 权限**：
   - 后端新增 `GET /api/chats/:id/variables`，前端 [ChatView.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ChatView.tsx) 自动拉取当前对话最新 MVU 变量（`statData`）并透传给 [ScriptHost.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ScriptHost.tsx) 与 [PluginFrame.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/PluginFrame.tsx)；
   - 插件在勾选 `read_variables` 权限后，可通过 `AetherSDK.getVariables()` 或 `AetherSDK.getContext().variables` 实时读取当前对话的 MVU 数值。
2. **对话顶部「重复功能雷达」接入「脚本模块」**：
   - 更新 [conflictDetector.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/conflictDetector.ts)、[config.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/config.ts) 与 [ConflictBanner.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ConflictBanner.tsx)；
   - 在全局脚本未静音时，当前对话生效且与原生能力重叠的脚本（如外部 MVU 脚本）会一并汇总进对话顶部的冲突雷达，支持一键按需禁用（不强制关闭）。
3. **记忆「防全知 / 信息隔离」补全至实体级（`knownBy`）**：
   - 为 `memory_entities` 表新增 `known_by` 字段（[database.ts](file:///d:/agy/character%20card/rp-platform/server/src/db/database.ts)），在 [memoryEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/memoryEngine.ts) 中支持提取、分支继承、回溯还原与提示词注入（自动附加 `[仅知情者: ...]`）；
   - 在 [MemoryPanel.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/MemoryPanel.tsx) 的每张实体卡片上新增 **「知情范围」** 按钮，可随时手动指定仅限哪些角色知晓某条秘密实体/设定。
4. **Agent 管家新增 `create_preset` 工具与会话重命名按钮**：
   - 在 [agentEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/agentEngine.ts) 的 `presets` 工具组新增 `create_preset`，支持让 Agent 从零构建全新预设；
   - 在 [AgentPanel.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/AgentPanel.tsx) 左侧管家会话列表中新增悬停 **「重命名会话」** 图标按钮。

---

## 二、构建与实测验证

- 全量 `npm run build`（前端 + 后端）零报错通过；
- 自动化端到端实测验证全部 4 项功能正常落库、注入与响应，测试数据已自动清理。
