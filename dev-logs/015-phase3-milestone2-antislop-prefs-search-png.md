# 开发日志 015：第三阶段里程碑 3.2 —— 动静结合杀八股、信息隔离防全知、偏好画像、实时狐搜与 PNG 角色卡导出

**日期**：2026-12-14  
**阶段**：Phase 3 - Milestone 3.2（沉浸式体验增强与生态导出闭环）

---

## 一、本阶段目标

在完成 3.1 导演中枢与 SillyTavern 美化/原生 MVU 打通后，本里程碑聚焦于**长对话沉浸感的核心痛点**与**平台内容资产的沉淀与回流**：

1. **动静结合「杀八股」卫士（Anti-Slop Guard）**：解决 Gemini 等模型在长对话中逐渐刻板、高频复读“极其/不由得/一丝”等问题，同时避免动辄数千字的臃肿静态禁令。
2. **信息隔离 / 防全知视角（Fog-of-War）**：在双轨记忆中标明每个事件的「仅在场知情者」，防止不在场的角色凭空得知秘密信息。
3. **用户偏好画像（User Preferences）**：支持手动编辑 + 副手模型一键分析当前对话，总结用户的叙事口味、节奏与文风偏好，动态注入尾段。
4. **实时联网信息搜索（狐搜 / Web Search）**：提供「手动搜索注入 + 可选本轮自动触发」两种模式，支持 Tavily API 与零配置免费 DuckDuckGo / 中文维基百科兜底。
5. **对话专属 NPC 世界书沉淀**：一键将记忆中心里的新登场 NPC/地点/物品沉淀为**仅绑定当前对话的专属世界书**，绝不污染角色卡默认世界书或全局世界书。
6. **SillyTavern V2 PNG 角色卡导出**：将平台内创建或修改的角色卡重新打包为标准 ST V2 PNG（含标准 `chara` `tEXt` 块与 CRC32 校验），实现真正的双向兼容闭环。

---

## 二、核心实现清单

### 后端新增与改动
- **数据模型与数据库迁移**：
  - [models.ts](file:///d:/agy/character%20card/rp-platform/server/src/types/models.ts)：为 `CharacterCard` 新增 `antiSlopWhitelist`（角色专属高频词白名单），为 `Phase2Config` 新增 `antiSlop`、`userPreferences`、`webSearch` 配置项。
  - [database.ts](file:///d:/agy/character%20card/rp-platform/server/src/db/database.ts)：自动迁移 `characters.anti_slop_whitelist` 字段，并在 `DEFAULT_PHASE2_CONFIG` 中提供精炼且可清空的默认静态杀八股提示词与默认监控词表。
- **杀八股卫士引擎**：
  - [antiSlopEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/antiSlopEngine.ts)：静态层（可完全自定义或清空）+ 动态层（扫描当前对话最近 N 条助手回复，统计高频八股词并自动跳过角色白名单中的人设口癖，按需追加短小的动态避让提示）。
- **信息隔离防全知**：
  - [memoryEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/memoryEngine.ts)：在注入剧情事件时显式附加 `[仅在场知情者: ...]` 与信息隔离规则，约束模型不得让未在场角色知晓相关秘密。
- **实时联网狐搜引擎**：
  - [webSearchEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/webSearchEngine.ts)：支持 Tavily API（高准确度）以及免 Key 的 DuckDuckGo HTML / 中文维基百科自动降级，并提供 `maybeAutoSearchForTurn` 供本轮发送前由副手模型按需触发。
- **对话专属 NPC 沉淀与偏好分析路由**：
  - [memory.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/memory.ts)：新增 `POST /api/memory/:chatId/entities/:entityId/promote-lorebook`，自动创建/复用「【对话专属】<对话标题> 衍生设定集」并仅绑定到当前对话。
  - [director.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/director.ts)：新增 `POST /api/director/web-search`（联网搜索）与 `POST /api/director/:chatId/analyze-preferences`（副手分析用户文风与剧情偏好）。
- **SillyTavern V2 PNG 导出引擎**：
  - [pngCardExporter.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/pngCardExporter.ts)：实现原生 PNG chunk 编解码与 CRC32 校验，无头像时自动生成占位 PNG，将 `chara_card_v2` JSON Base64 编码写入 `tEXt` 块。
  - [characters.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/characters.ts)：新增 `GET /api/characters/:id/export-png`，并修复 `POST /api/characters` 对 `antiSlopWhitelist` 的持久化。
- **动态尾段装配接入**：
  - [presetEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/presetEngine.ts) & [chats.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/chats.ts)：将杀八股提醒、用户偏好画像与实时联网检索结果统一装配到动态尾段，不破坏前缀 KV Cache。

### 前端新增与改动
- [DirectorPanel.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/DirectorPanel.tsx)：新增第 4 个标签页 **「卫士/狐搜」**，集中管理动静结合杀八股（含静态提示词编辑/清空、监控词表与阈值）、用户偏好画像（支持手动编辑与一键 AI 分析）、以及实时联网狐搜（手动搜索并一键写入本轮临时指令，或开启自动检索）。
- [MemoryPanel.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/MemoryPanel.tsx)：在每个记忆实体卡片上新增 **「沉淀世界书」** 按钮，一键写入当前对话专属世界书。
- [CharacterManager.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/CharacterManager.tsx)：在角色卡编辑界面新增 **「导出 PNG 卡」** 按钮与 **「杀八股角色白名单」** 输入框（保护角色人设口癖不被误杀）。

---

## 三、构建与实测验证

1. **全量构建**：`npm run build`（前端 `tsc && vite build` + 后端 `tsc`）零报错通过。
2. **自动化端到端冒烟测试**（独立端口 `3090` 实测，测试后自动清理所有测试数据）：
   - 创建带 `antiSlopWhitelist: ['低沉']` 的测试角色卡 → 持久化验证通过（并顺手修复了 `POST /api/characters` 遗漏 `anti_slop_whitelist` 的问题）；
   - 调用 `GET /api/characters/:id/export-png` → 返回标准 PNG，经 `extractJsonFromPng` 反向解析完全还原 `chara_card_v2` 角色卡数据；
   - 写入包含重复词汇（`极其`×4、`低沉`×4）的对话与仅单一知情者的记忆事件 → 调用 `inspect-prompt` 验证：静态+动态杀八股成功捕获 `「极其」`、成功放行白名单 `「低沉」`，记忆块正确输出 `[仅在场知情者: 钟表匠]` 信息隔离标注；
   - 调用 `POST /api/memory/:chatId/entities/:entityId/promote-lorebook` → 成功创建非全局的对话专属世界书并自动绑定到当前对话；
   - 验证 `/api/director/web-search` 接口正常响应。

---

## 四、下一步计划

待用户实测确认里程碑 3.2 无误后，推进 **里程碑 3.3：独立「脚本管理」模块**（与扩展插件分离，内置一键全局禁用开关，方便在平台内编写角色卡时关闭所有额外脚本干扰，并支持自动提取与管理角色卡/预设自带的脚本）。
