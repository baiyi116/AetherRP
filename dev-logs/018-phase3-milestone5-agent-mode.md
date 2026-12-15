# 开发日志 018：第三阶段里程碑 3.5 —— 平台内置「Agent 管家模式」

**日期**：2026-12-14  
**阶段**：Phase 3 - Milestone 3.5（自然语言操控平台资产与可控工具执行）

---

## 一、本阶段目标

实现用户在规划阶段提出的 **平台内置「Agent 模式」**——通过一个独立的管家对话窗口，用自然语言直接让 AI 帮你创建或修改角色卡、维护世界书、编写/开关正则规则、控制脚本、调整平台设置，甚至直接生成并安装基于 `AetherSDK` 的桌面浮窗/侧边栏扩展插件：

1. **跨模型高可靠协议**：采用结构化 JSON Action-Plan 协议替代易受中转站限制的原生 Function Calling，100% 兼容 Gemini、OpenAI 及各类中转代理模型，并支持在界面内自由切换 **副手模型（省费快速）** 或 **主力模型（写卡/写插件更强）**。
2. **实时平台资产感知**：每次提问自动注入当前平台所有角色卡、世界书、正则、脚本、插件与核心引擎设置摘要，且当用户提及某张角色卡名称时自动附带该角色的设定详情。
3. **可控二次确认（安全防误操作）**：默认开启 **「执行前需确认」** 模式，AI 规划好的操作会以清晰的确认卡片展示（可展开查看 JSON 参数、逐条执行、一键全部执行或忽略）；同时支持切换为 **「自动直接执行」** 模式。

---

## 二、核心实现清单

### 后端新增与改动
- **Agent 引擎与 10 大工具**：
  - [agentEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/agentEngine.ts)：
    - `buildPlatformContextSnapshot`：实时汇总当前 SQLite 资产目录与核心设置；
    - `planAgentTurn`：调用所选模型生成中文回复与结构化 `actions` 列表；
    - `executeAgentActions`：安全执行 10 个核心工具（`create_character`、`update_character`、`create_lorebook`、`add_lorebook_entry`、`create_regex_rule`、`update_regex_rule`、`update_settings`、`toggle_script`、`create_plugin`、`toggle_plugin`），支持按 ID 或按名称查找对象，并对设置变更采用深度合并。
- **Agent 路由**：
  - [agent.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/agent.ts) & [index.ts](file:///d:/agy/character%20card/rp-platform/server/src/index.ts)：挂载 `POST /api/agent/plan` 与 `POST /api/agent/execute`。

### 前端新增与改动
- **Agent 管家面板**：
  - [AgentPanel.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/AgentPanel.tsx)：提供模型切换器、安全确认开关、快捷示例指令胶囊、操作预览卡片（支持展开参数、逐条/一键确认执行与执行结果回显），并在操作成功后自动触发 `onPlatformMutated()` 实时刷新全平台状态。
- **主导航与 API 接入**：
  - [App.tsx](file:///d:/agy/character%20card/rp-platform/client/src/App.tsx)（新增左侧独立 **「Agent 管家」** 入口）、[types.ts](file:///d:/agy/character%20card/rp-platform/client/src/types.ts)、[api.ts](file:///d:/agy/character%20card/rp-platform/client/src/api.ts)。

---

## 三、构建与实测验证

1. **全量构建**：`npm run build`（前端 `tsc && vite build` + 后端 `tsc`）零报错通过。
2. **自动化端到端冒烟测试**（端口 `3093` 实测）：
   - 验证批量执行 `create_character`、`create_lorebook`、`create_regex_rule`、`create_plugin` 全部成功落库；
   - 验证按名称查找执行 `update_character`（更新杀八股白名单）、`add_lorebook_entry`（向指定世界书追加条目）与 `update_settings`（深度合并更新杀八股阈值）；
   - 所有测试数据与原始设置均已自动清理还原。

---

## 四、下一步计划

待用户实测确认里程碑 3.5 无误后，推进 **收官补强里程碑 3.6：内置 AI 系统提示词统一自定义编辑器**（允许用户自由编辑并一键恢复默认的剧情大纲、双轨记忆、独立状态分析、狐裁裁判、AI 帮答等全部内置 AI 提示词，完成第三阶段的全部规划！）。
